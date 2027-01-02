import { Router, Response } from 'express';
import { z } from 'zod';
import { RowDataPacket } from 'mysql2/promise';
import { execSql, queryRows } from '../config/db.js';
import { requireAuth, requirePermission, requireTenant } from '../middleware/auth.js';
import { AuthenticatedRequest } from '../types/auth.js';
import { recordAudit } from '../utils/audit.js';

const router = Router();
router.use(requireAuth, requireTenant);

let binReady = false;
export async function ensureRecycleBinTable() {
  if (binReady) return;
  await execSql(`
    CREATE TABLE IF NOT EXISTS recycle_bin (
      id INT AUTO_INCREMENT PRIMARY KEY,
      tenant_id INT NOT NULL,
      entity_type VARCHAR(40) NOT NULL,
      entity_id INT NOT NULL,
      title VARCHAR(255) NOT NULL,
      payload JSON NOT NULL,
      deleted_by INT NULL,
      deleted_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      expires_at DATETIME NOT NULL,
      INDEX idx_recycle_lookup (tenant_id, expires_at)
    )
  `);
  binReady = true;
}

export async function purgeExpiredRecycleBin(): Promise<number> {
  await ensureRecycleBinTable();
  const res = await execSql(`DELETE FROM recycle_bin WHERE expires_at <= UTC_TIMESTAMP()`);
  return res.affectedRows || 0;
}

const TABLE_MAP: Record<
  string,
  { table: string; titleCol: string; idCol?: string }
> = {
  lead: { table: 'crm_leads', titleCol: 'company_name' },
  deal: { table: 'crm_deals', titleCol: 'deal_title' },
  proposal: { table: 'crm_proposals', titleCol: 'title' },
  invoice: { table: 'crm_invoices', titleCol: 'invoice_number' },
  project: { table: 'crm_projects', titleCol: 'project_name' },
  document: { table: 'crm_documents', titleCol: 'document_name' },
  client: { table: 'crm_clients', titleCol: 'company_name' },
  employee_document: { table: 'employee_documents', titleCol: 'document_name' },
  task: { table: 'crm_tasks', titleCol: 'title' },
  ticket: { table: 'crm_support_tickets', titleCol: 'subject' },
  employee: { table: 'employees', titleCol: 'full_name' },
};

router.get('/', async (req: AuthenticatedRequest, res: Response) => {
  await purgeExpiredRecycleBin();
  const tid = req.tenant!.tenantId;
  const rows = await queryRows<RowDataPacket[]>(
    `SELECT rb.id, rb.entity_type, rb.entity_id, rb.title, rb.deleted_at, rb.expires_at,
            GREATEST(0, TIMESTAMPDIFF(DAY, UTC_TIMESTAMP(), rb.expires_at)) AS days_left,
            u.full_name AS deleted_by_name
     FROM recycle_bin rb
     LEFT JOIN users u ON u.id = rb.deleted_by
     WHERE rb.tenant_id = ? AND rb.expires_at > UTC_TIMESTAMP()
     ORDER BY rb.id DESC`,
    [tid]
  );
  res.json(rows);
});

router.post(
  '/soft-delete',
  requirePermission('people.manage', 'employee.manage', 'crm.manage', 'crm.billing', 'core.manage'),
  async (req: AuthenticatedRequest, res: Response) => {
    await ensureRecycleBinTable();
    const schema = z.object({
      entityType: z.enum([
        'employee',
        'employee_document',
        'lead',
        'deal',
        'proposal',
        'invoice',
        'project',
        'document',
        'client',
        'task',
        'ticket',
      ]),
      entityId: z.number().int().positive(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }

    const { entityType, entityId } = parsed.data;
    const tid = req.tenant!.tenantId;
    const cfg = TABLE_MAP[entityType];

    const [row] = await queryRows<RowDataPacket[]>(
      `SELECT * FROM ${cfg.table} WHERE tenant_id = ? AND id = ? LIMIT 1`,
      [tid, entityId]
    );
    if (!row) {
      res.status(404).json({ error: `${entityType} not found` });
      return;
    }

    const title = String(row[cfg.titleCol] || `${entityType} #${entityId}`).slice(0, 255);

    if (entityType === 'employee') {
      // Soft-delete employee cleanly without breaking historical attendance/payroll FK references
      const [prevMem] = row.user_id
        ? await queryRows<RowDataPacket[]>(
            `SELECT user_id, account_status FROM memberships WHERE tenant_id = ? AND user_id = ? LIMIT 1`,
            [tid, row.user_id]
          )
        : [];
      await execSql(
        `INSERT INTO recycle_bin (tenant_id, entity_type, entity_id, title, payload, deleted_by, expires_at)
         VALUES (?, ?, ?, ?, ?, ?, DATE_ADD(UTC_TIMESTAMP(), INTERVAL 7 DAY))`,
        [
          tid,
          entityType,
          entityId,
          title,
          JSON.stringify({
            previousStatus: row.employment_status,
            previousAccountStatus: prevMem?.account_status || null,
            userId: prevMem?.user_id || row.user_id || null,
          }),
          req.user!.id,
        ]
      );
      await execSql(
        `UPDATE employees SET employment_status = 'TERMINATED' WHERE tenant_id = ? AND id = ?`,
        [tid, entityId]
      );
      if (prevMem?.user_id) {
        await execSql(
          `UPDATE memberships SET account_status = 'INACTIVE' WHERE tenant_id = ? AND user_id = ?`,
          [tid, prevMem.user_id]
        );
      }
    } else {
      await execSql(
        `INSERT INTO recycle_bin (tenant_id, entity_type, entity_id, title, payload, deleted_by, expires_at)
         VALUES (?, ?, ?, ?, ?, ?, DATE_ADD(UTC_TIMESTAMP(), INTERVAL 7 DAY))`,
        [tid, entityType, entityId, title, JSON.stringify(row), req.user!.id]
      );
      await execSql(`DELETE FROM ${cfg.table} WHERE tenant_id = ? AND id = ?`, [tid, entityId]);
    }

    await recordAudit({
      tenantId: tid,
      userId: req.user!.id,
      moduleCode: 'core',
      action: 'soft_delete',
      entityType,
      entityId,
      newValues: { title, retentionDays: 7 },
      req,
    });

    res.json({ ok: true, retentionDays: 7 });
  }
);

router.post(
  '/:id/restore',
  requirePermission('people.manage', 'crm.manage', 'core.manage'),
  async (req: AuthenticatedRequest, res: Response) => {
    await ensureRecycleBinTable();
    const tid = req.tenant!.tenantId;
    const id = Number(req.params.id);

    const [item] = await queryRows<RowDataPacket[]>(
      `SELECT * FROM recycle_bin WHERE tenant_id = ? AND id = ? AND expires_at > UTC_TIMESTAMP() LIMIT 1`,
      [tid, id]
    );
    if (!item) {
      res.status(404).json({ error: 'Deleted item not found or expired' });
      return;
    }

    const payload = typeof item.payload === 'string' ? JSON.parse(item.payload) : item.payload;
    const entityType = String(item.entity_type);

    if (entityType === 'employee') {
      const prevStatus = payload?.previousStatus && payload.previousStatus !== 'TERMINATED'
        ? payload.previousStatus
        : 'ACTIVE';
      await execSql(
        `UPDATE employees SET employment_status = ? WHERE tenant_id = ? AND id = ?`,
        [prevStatus, tid, item.entity_id]
      );
      const uid = payload?.userId || payload?.membershipId;
      if (uid) {
        await execSql(
          `UPDATE memberships SET account_status = ? WHERE tenant_id = ? AND user_id = ?`,
          [payload.previousAccountStatus || 'ACTIVE', tid, uid]
        );
      }
    } else {
      const cfg = TABLE_MAP[entityType];
      if (!cfg) {
        res.status(400).json({ error: 'Unsupported entity type' });
        return;
      }
      const cols = Object.keys(payload).filter((k) => k !== 'created_at' && k !== 'updated_at');
      const placeholders = cols.map(() => '?').join(', ');
      const values = cols.map((k) => payload[k]);
      await execSql(
        `INSERT INTO ${cfg.table} (${cols.join(', ')}) VALUES (${placeholders})`,
        values
      );
    }

    await execSql(`DELETE FROM recycle_bin WHERE tenant_id = ? AND id = ?`, [tid, id]);
    await recordAudit({
      tenantId: tid,
      userId: req.user!.id,
      moduleCode: 'core',
      action: 'recycle_restore',
      entityType,
      entityId: Number(item.entity_id),
      req,
    });

    res.json({ ok: true });
  }
);

router.delete(
  '/:id',
  requirePermission('people.manage', 'crm.manage', 'core.manage'),
  async (req: AuthenticatedRequest, res: Response) => {
    await ensureRecycleBinTable();
    const tid = req.tenant!.tenantId;
    const id = Number(req.params.id);
    const result = await execSql(`DELETE FROM recycle_bin WHERE tenant_id = ? AND id = ?`, [tid, id]);
    if (!result.affectedRows) {
      res.status(404).json({ error: 'Item not found' });
      return;
    }
    res.json({ ok: true });
  }
);

export default router;
