import fs from 'fs/promises';
import path from 'path';
import { Router, Response } from 'express';
import { z } from 'zod';
import { RowDataPacket, ResultSetHeader } from 'mysql2/promise';
import { execSql, queryRows, withTransaction } from '../config/db.js';
import { env } from '../config/env.js';
import {
  requireAuth,
  requireModule,
  requirePermission,
  requireTenant,
} from '../middleware/auth.js';
import { upload } from '../middleware/upload.js';
import { AuthenticatedRequest } from '../types/auth.js';
import { recordAudit } from '../utils/audit.js';
import { saveFileToDb, signedFileUrl } from '../utils/files.js';
import { enforceStorageLimit } from '../utils/limits.js';
import { notify } from '../utils/notify.js';
import { toMySqlUtcDatetime } from '../utils/time.js';
import { getTenantAutomations } from '../utils/automationEngine.js';

const router = Router();

/** Public Website Form -> CRM Lead Webhook (no login required, isolated by companyCode). */
let rrCursor = 0;
router.post('/public/leads/:companyCode', async (req, res) => {
  const companyCode = String(req.params.companyCode || '').trim();
  const fullName = String(req.body?.fullName || req.body?.name || '').trim();
  const email = req.body?.email ? String(req.body.email).trim().slice(0, 255) : null;
  const phone = req.body?.phone ? String(req.body.phone).trim().slice(0, 40) : null;
  const companyName = req.body?.companyName ? String(req.body.companyName).trim().slice(0, 150) : null;
  const source = String(req.body?.source || 'WEBSITE_FORM').trim().slice(0, 80);
  const requirement = req.body?.requirement || req.body?.notes
    ? String(req.body.requirement || req.body.notes).trim().slice(0, 2000)
    : null;
  const estimatedValue = Number(req.body?.estimatedValue || 0) || 0;

  if (!companyCode || !fullName) {
    res.status(400).json({ error: 'companyCode and fullName are required' });
    return;
  }

  const [tenant] = await queryRows<RowDataPacket[]>(
    `SELECT t.id, t.status
     FROM tenants t
     JOIN tenant_modules tm ON tm.tenant_id = t.id AND tm.module_code = 'crm' AND tm.is_enabled = TRUE
     WHERE (LOWER(t.slug) = LOWER(?) OR CONCAT('PTS-', t.id) = UPPER(?))
       AND t.status IN ('TRIAL', 'ACTIVE')
     LIMIT 1`,
    [companyCode, companyCode]
  );
  if (!tenant) {
    res.status(404).json({ error: 'Company not found or CRM module not enabled' });
    return;
  }
  const tid = Number(tenant.id);

  // Round-robin assignment to checked-in sales reps if automation is enabled
  let assignedTo: number | null = null;
  const auto = await getTenantAutomations(tid);
  if (auto.lead_round_robin_checked_in) {
    const checkedInReps = await queryRows<RowDataPacket[]>(
      `SELECT DISTINCT m.user_id
       FROM attendance_sessions s
       JOIN memberships m ON m.tenant_id = s.tenant_id AND m.employee_id = s.employee_id AND m.account_status = 'ACTIVE'
       JOIN role_permissions rp ON rp.role_id = m.role_id AND rp.permission_code IN ('crm.manage', 'crm.view')
       WHERE s.tenant_id = ? AND s.session_status = 'ACTIVE'
       ORDER BY m.user_id ASC`,
      [tid]
    ).catch(() => []);
    if (checkedInReps.length > 0) {
      assignedTo = Number(checkedInReps[rrCursor % checkedInReps.length].user_id);
      rrCursor = (rrCursor + 1) % 100000;
    }
  }

  const result = await execSql(
    `INSERT INTO crm_leads
     (tenant_id, company_name, contact_person, email, phone, source, status, estimated_value, notes, assigned_to)
     VALUES (?, ?, ?, ?, ?, ?, 'NEW', ?, ?, ?)`,
    [
      tid,
      (companyName || fullName).slice(0, 150),
      fullName.slice(0, 150),
      email,
      phone,
      source,
      estimatedValue,
      requirement,
      assignedTo,
    ]
  );

  let dealId: number | null = null;
  if (req.body?.createDeal !== false && (estimatedValue > 0 || req.body?.createDeal === true)) {
    const dealRes = await execSql(
      `INSERT INTO crm_deals
       (tenant_id, deal_title, stage, deal_value, probability, notes, assigned_to)
       VALUES (?, ?, 'NEW', ?, 20, ?, ?)`,
      [
        tid,
        `${(companyName || fullName).slice(0, 120)} — Website Inquiry`,
        estimatedValue,
        requirement,
        assignedTo,
      ]
    ).catch(() => null);
    if (dealRes?.insertId) dealId = dealRes.insertId;
  }

  if (assignedTo) {
    await notify(tid, [assignedTo], {
      title: 'New Website Lead Assigned',
      message: `${fullName}${companyName ? ` (${companyName})` : ''} submitted a request via ${source}.`,
      type: 'INFO',
      about: 'lead',
      aboutId: result.insertId,
    });
  }

  res.status(201).json({ ok: true, leadId: result.insertId, dealId, assignedTo });
});

router.use(requireAuth, requireTenant, requireModule('crm'));

const ASSIGNED = {
  lead: { title: 'New lead for you', message: '{by} gave you the lead "{name}".' },
  deal: { title: 'New deal for you', message: '{by} gave you the deal "{name}".' },
  task: { title: 'New task for you', message: '{by} gave you the task "{name}".' },
  ticket: { title: 'New ticket for you', message: '{by} gave you the ticket "{name}".' },
};

/** Tells a person about new work, unless they took it themselves. */
async function tellAssigned(
  req: AuthenticatedRequest,
  userId: number | null | undefined,
  about: keyof typeof ASSIGNED,
  name: string,
  aboutId: number
) {
  if (!userId || userId === req.user!.id) return;
  await notify(req.tenant!.tenantId, [userId], {
    ...ASSIGNED[about], values: { by: req.user!.fullName, name }, about, aboutId,
  });
}

const ALL_LEAD_STAGES = [
  'NEW',
  'CONTACTED',
  'PROPOSAL_SENT',
  'DEMO_SCHEDULED',
  'NEGOTIATION',
  'CLOSED_WON',
  'NOT_CONVERTED',
];

let salesAccessReady = false;
async function ensureSalesAccessTable() {
  if (salesAccessReady) return;
  await execSql(`
    CREATE TABLE IF NOT EXISTS crm_sales_access (
      tenant_id BIGINT NOT NULL,
      user_id BIGINT NOT NULL,
      allowed_stages JSON NOT NULL,
      updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      PRIMARY KEY (tenant_id, user_id)
    )
  `);
  try {
    await execSql(`ALTER TABLE crm_leads ADD COLUMN assignment_status VARCHAR(20) NOT NULL DEFAULT 'UNASSIGNED'`);
  } catch {
    // Column already exists
  }
  salesAccessReady = true;
}

function parseStageList(raw: unknown): string[] {
  if (Array.isArray(raw)) return raw.map(String).filter(Boolean);
  if (typeof raw === 'string') {
    try {
      const p = JSON.parse(raw);
      return Array.isArray(p) ? p.map(String).filter(Boolean) : [];
    } catch {
      return [];
    }
  }
  return [];
}

// ===================== LEADS =====================
router.get(
  '/leads',
  requirePermission('crm.view'),
  async (req: AuthenticatedRequest, res: Response) => {
    await ensureSalesAccessTable();
    const tid = req.tenant!.tenantId;
    const uid = req.user!.id;
    const isAllScope = req.tenant!.dataScope === 'ALL';

    let allowedStages: string[] | null = null;
    let hasManualAccessRow = false;
    if (!isAllScope) {
      const [acc] = await queryRows<RowDataPacket[]>(
        `SELECT allowed_stages FROM crm_sales_access WHERE tenant_id = ? AND user_id = ?`,
        [tid, uid]
      );
      if (acc) {
        hasManualAccessRow = true;
        allowedStages = parseStageList(acc.allowed_stages);
      }
    }

    // Non-admin reps only see leads explicitly assigned to them, or unassigned pool leads in their manually granted stages.
    const params: unknown[] = [tid];
    let accessClause = '';
    if (!isAllScope) {
      if (hasManualAccessRow && allowedStages && allowedStages.length > 0) {
        accessClause = ` AND (l.assigned_to = ? OR (l.assigned_to IS NULL AND l.status IN (?)))`;
        params.push(uid, allowedStages);
      } else {
        accessClause = ` AND l.assigned_to = ?`;
        params.push(uid);
      }
    }

    const rows = await queryRows<RowDataPacket[]>(
      `SELECT l.*, u.full_name AS assigned_to_name,
              (SELECT COUNT(*) FROM crm_clients c WHERE c.tenant_id = l.tenant_id AND c.lead_id = l.id) AS is_converted
       FROM crm_leads l
       LEFT JOIN users u ON u.id = l.assigned_to
       WHERE l.tenant_id = ?${accessClause}
       ORDER BY l.created_at DESC`,
      params
    );
    res.json(rows);
  }
);

router.post(
  '/leads',
  requirePermission('crm.manage'),
  async (req: AuthenticatedRequest, res: Response) => {
    const schema = z.object({
      companyName: z.string().min(1).max(200),
      contactPerson: z.string().max(150).optional(),
      email: z.string().email().optional().or(z.literal('')),
      phone: z.string().max(20).optional(),
      website: z.string().max(255).optional(),
      industry: z.string().max(100).optional(),
      source: z.string().max(100).optional(),
      serviceInterested: z.string().max(200).optional(),
      estimatedValue: z.number().min(0).default(0),
      status: z
        .enum([
          'NEW',
          'CONTACTED',
          'PROPOSAL_SENT',
          'DEMO_SCHEDULED',
          'NEGOTIATION',
          'CLOSED_WON',
          'NOT_CONVERTED',
        ])
        .default('NEW'),
      priority: z.enum(['LOW', 'MEDIUM', 'HIGH']).default('MEDIUM'),
      assignedTo: z.number().int().positive().nullable().optional(),
      nextFollowup: z.string().nullable().optional(),
      notes: z.string().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    const d = parsed.data;
    const result = await execSql(
      `INSERT INTO crm_leads
       (tenant_id, company_name, contact_person, email, phone, website, industry, source,
        service_interested, estimated_value, status, priority, assigned_to, next_followup, notes)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        req.tenant!.tenantId,
        d.companyName,
        d.contactPerson ?? null,
        d.email || null,
        d.phone ?? null,
        d.website ?? null,
        d.industry ?? null,
        d.source ?? null,
        d.serviceInterested ?? null,
        d.estimatedValue,
        d.status,
        d.priority,
        d.assignedTo ?? null,
        d.nextFollowup ? toMySqlUtcDatetime(new Date(d.nextFollowup)) : null,
        d.notes ?? null,
      ]
    );
    await ensureSalesAccessTable();
    if (d.assignedTo) {
      await execSql(
        `UPDATE crm_leads SET assignment_status = 'PENDING' WHERE tenant_id = ? AND id = ?`,
        [req.tenant!.tenantId, result.insertId]
      );
    }
    await recordAudit({
      tenantId: req.tenant!.tenantId,
      userId: req.user!.id,
      moduleCode: 'crm',
      action: 'LEAD_CREATE',
      entityType: 'crm_leads',
      entityId: result.insertId,
      newValues: d,
      req,
    });
    await tellAssigned(req, d.assignedTo, 'lead', d.companyName, result.insertId);
    const fileBuf = req.file ? await fs.readFile(req.file.path).catch(() => null) : null;
    if (fileBuf && req.file) {
      await saveFileToDb(req.file.filename, req.file.mimetype, fileBuf);
    }
    res.status(201).json({ id: result.insertId });
  }
);

router.patch(
  '/leads/:id',
  requirePermission('crm.manage'),
  async (req: AuthenticatedRequest, res: Response) => {
    await ensureSalesAccessTable();
    const id = Number(req.params.id);
    const tid = req.tenant!.tenantId;
    const d = req.body || {};
    const hasAssignedTo = Object.prototype.hasOwnProperty.call(d, 'assignedTo');
    const newAssignedTo = hasAssignedTo ? (d.assignedTo === null || d.assignedTo === '' ? null : Number(d.assignedTo)) : undefined;

    await execSql(
      `UPDATE crm_leads
       SET company_name = COALESCE(?, company_name),
           contact_person = COALESCE(?, contact_person),
           email = COALESCE(?, email),
           phone = COALESCE(?, phone),
           estimated_value = COALESCE(?, estimated_value),
           status = COALESCE(?, status),
           priority = COALESCE(?, priority),
           next_followup = COALESCE(?, next_followup),
           not_converted_reason = COALESCE(?, not_converted_reason),
           notes = COALESCE(?, notes)
       WHERE tenant_id = ? AND id = ?`,
      [
        d.companyName ?? null,
        d.contactPerson ?? null,
        d.email ?? null,
        d.phone ?? null,
        d.estimatedValue ?? null,
        d.status ?? null,
        d.priority ?? null,
        d.nextFollowup ? toMySqlUtcDatetime(new Date(d.nextFollowup)) : null,
        d.notConvertedReason ?? null,
        d.notes ?? null,
        tid,
        id,
      ]
    );

    if (hasAssignedTo) {
      if (newAssignedTo === null) {
        await execSql(
          `UPDATE crm_leads SET assigned_to = NULL, assignment_status = 'UNASSIGNED' WHERE tenant_id = ? AND id = ?`,
          [tid, id]
        );
      } else if (newAssignedTo) {
        const nextStatus = newAssignedTo === req.user!.id ? 'ACCEPTED' : 'PENDING';
        await execSql(
          `UPDATE crm_leads SET assigned_to = ?, assignment_status = ? WHERE tenant_id = ? AND id = ?`,
          [newAssignedTo, nextStatus, tid, id]
        );
        const [lead] = await queryRows<RowDataPacket[]>(
          `SELECT company_name FROM crm_leads WHERE tenant_id = ? AND id = ?`,
          [tid, id]
        );
        if (lead && newAssignedTo !== req.user!.id) {
          try {
            await tellAssigned(req, newAssignedTo, 'lead', lead.company_name, id);
          } catch {
            // Non-blocking notification failure should not fail lead assignment
          }
        }
      }
    }
    res.json({ ok: true });
  }
);

router.get('/sales-reps', requirePermission('crm.view'), async (req: AuthenticatedRequest, res: Response) => {
  const rows = await queryRows<RowDataPacket[]>(
    `SELECT DISTINCT u.id AS user_id, u.full_name, u.email, r.role_name
     FROM memberships m
     JOIN users u ON u.id = m.user_id
     JOIN roles r ON r.id = m.role_id
     LEFT JOIN role_permissions rp ON rp.role_id = r.id
     WHERE m.tenant_id = ? AND m.account_status = 'ACTIVE' AND u.is_platform_admin = FALSE
       AND (r.is_system = TRUE OR rp.permission_code IN ('crm.manage', 'crm.view'))
     ORDER BY u.full_name ASC`,
    [req.tenant!.tenantId]
  );
  res.json(rows);
});

router.get('/sales-access/me', requirePermission('crm.view'), async (req: AuthenticatedRequest, res: Response) => {
  await ensureSalesAccessTable();
  if (req.tenant!.dataScope === 'ALL') {
    res.json({ allowedStages: ALL_LEAD_STAGES });
    return;
  }
  const [acc] = await queryRows<RowDataPacket[]>(
    `SELECT allowed_stages FROM crm_sales_access WHERE tenant_id = ? AND user_id = ?`,
    [req.tenant!.tenantId, req.user!.id]
  );
  res.json({ allowedStages: acc ? parseStageList(acc.allowed_stages) : [] });
});

router.get('/sales-access', requirePermission('crm.view'), async (req: AuthenticatedRequest, res: Response) => {
  await ensureSalesAccessTable();
  const tid = req.tenant!.tenantId;
  const rows = await queryRows<RowDataPacket[]>(
    `SELECT u.id AS user_id, u.full_name, u.email, r.role_name, m.data_scope,
            sa.allowed_stages,
            EXISTS(
              SELECT 1 FROM role_permissions rp
              WHERE rp.role_id = r.id AND rp.permission_code IN ('crm.manage', 'crm.view')
            ) OR r.is_system = TRUE AS has_crm
     FROM memberships m
     JOIN users u ON u.id = m.user_id AND u.is_platform_admin = FALSE
     JOIN roles r ON r.id = m.role_id
     LEFT JOIN crm_sales_access sa ON sa.tenant_id = m.tenant_id AND sa.user_id = m.user_id
     WHERE m.tenant_id = ? AND m.account_status = 'ACTIVE'
     ORDER BY has_crm DESC, u.full_name ASC`,
    [tid]
  );
  res.json(
    rows.map((r) => ({
      ...r,
      has_crm: Boolean(r.has_crm),
      allowed_stages: r.allowed_stages ? parseStageList(r.allowed_stages) : [],
    }))
  );
});

router.put('/sales-access/:userId', requirePermission('crm.manage'), async (req: AuthenticatedRequest, res: Response) => {
  await ensureSalesAccessTable();
  const tid = req.tenant!.tenantId;
  const targetUserId = Number(req.params.userId);
  const schema = z.object({
    allowedStages: z.array(z.string()),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.flatten() });
    return;
  }
  const clean = parsed.data.allowedStages.filter((s) => ALL_LEAD_STAGES.includes(s));
  await execSql(
    `INSERT INTO crm_sales_access (tenant_id, user_id, allowed_stages)
     VALUES (?, ?, ?)
     ON DUPLICATE KEY UPDATE allowed_stages = VALUES(allowed_stages)`,
    [tid, targetUserId, JSON.stringify(clean)]
  );
  res.json({ allowedStages: clean });
});

router.post('/leads/:id/claim', requirePermission('crm.manage'), async (req: AuthenticatedRequest, res: Response) => {
  await ensureSalesAccessTable();
  const tid = req.tenant!.tenantId;
  const uid = req.user!.id;
  const id = Number(req.params.id);

  const result = await execSql(
    `UPDATE crm_leads SET assigned_to = ?, assignment_status = 'ACCEPTED' WHERE tenant_id = ? AND id = ? AND assigned_to IS NULL`,
    [uid, tid, id]
  );

  if (result.affectedRows === 0) {
    const [lead] = await queryRows<RowDataPacket[]>(
      `SELECT l.assigned_to, u.full_name AS assigned_to_name
       FROM crm_leads l
       LEFT JOIN users u ON u.id = l.assigned_to
       WHERE l.tenant_id = ? AND l.id = ?`,
      [tid, id]
    );
    if (!lead) {
      res.status(404).json({ error: 'Lead not found' });
      return;
    }
    if (Number(lead.assigned_to) === uid) {
      await execSql(`UPDATE crm_leads SET assignment_status = 'ACCEPTED' WHERE tenant_id = ? AND id = ?`, [tid, id]);
      res.json({ ok: true, assignedTo: uid, assignedToName: req.user!.fullName, assignmentStatus: 'ACCEPTED' });
      return;
    }
    res.status(409).json({
      error: `This lead is already taken by ${lead.assigned_to_name || 'another sales rep'}.`,
    });
    return;
  }

  res.json({ ok: true, assignedTo: uid, assignedToName: req.user!.fullName, assignmentStatus: 'ACCEPTED' });
});

router.post('/leads/:id/accept', requirePermission('crm.view'), async (req: AuthenticatedRequest, res: Response) => {
  await ensureSalesAccessTable();
  const tid = req.tenant!.tenantId;
  const uid = req.user!.id;
  const id = Number(req.params.id);
  const result = await execSql(
    `UPDATE crm_leads SET assignment_status = 'ACCEPTED' WHERE tenant_id = ? AND id = ? AND assigned_to = ?`,
    [tid, id, uid]
  );
  if (result.affectedRows === 0) {
    res.status(404).json({ error: 'Assigned lead not found for your account' });
    return;
  }
  res.json({ ok: true, assignmentStatus: 'ACCEPTED' });
});

router.post('/leads/:id/decline', requirePermission('crm.view'), async (req: AuthenticatedRequest, res: Response) => {
  await ensureSalesAccessTable();
  const tid = req.tenant!.tenantId;
  const uid = req.user!.id;
  const id = Number(req.params.id);
  const result = await execSql(
    `UPDATE crm_leads SET assigned_to = NULL, assignment_status = 'UNASSIGNED' WHERE tenant_id = ? AND id = ? AND assigned_to = ?`,
    [tid, id, uid]
  );
  if (result.affectedRows === 0) {
    res.status(404).json({ error: 'Assigned lead not found for your account' });
    return;
  }
  res.json({ ok: true, assignmentStatus: 'UNASSIGNED' });
});

router.post('/leads/assign-funnel', requirePermission('crm.manage'), async (req: AuthenticatedRequest, res: Response) => {
  const schema = z.object({
    assignedTo: z.number().int().positive(),
    status: z
      .enum(['NEW', 'CONTACTED', 'PROPOSAL_SENT', 'DEMO_SCHEDULED', 'NEGOTIATION', 'CLOSED_WON', 'NOT_CONVERTED'])
      .optional(),
    onlyUnassigned: z.boolean().default(true),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.flatten() });
    return;
  }
  const tid = req.tenant!.tenantId;
  const { assignedTo, status, onlyUnassigned } = parsed.data;
  const conditions = ['tenant_id = ?'];
  const params: (string | number)[] = [assignedTo, tid];

  if (status) {
    conditions.push('status = ?');
    params.push(status);
  }
  if (onlyUnassigned) {
    conditions.push('assigned_to IS NULL');
  }

  const result = await execSql(
    `UPDATE crm_leads SET assigned_to = ? WHERE ${conditions.join(' AND ')}`,
    params
  );

  if (result.affectedRows > 0 && assignedTo !== req.user!.id) {
    await notify(tid, [assignedTo], {
      title: 'Sales funnel leads assigned',
      message: `${req.user!.fullName} sent you ${result.affectedRows} lead(s)${status ? ` in stage ${status}` : ''}.`,
      about: 'lead',
      aboutId: 0,
    });
  }
  res.json({ updated: result.affectedRows });
});

router.get(
  '/leads/:id/activities',
  requirePermission('crm.view'),
  async (req: AuthenticatedRequest, res: Response) => {
    const rows = await queryRows<RowDataPacket[]>(
      `SELECT a.*, u.full_name AS user_name
       FROM crm_lead_activities a
       LEFT JOIN users u ON u.id = a.user_id
       WHERE a.tenant_id = ? AND a.lead_id = ?
       ORDER BY a.activity_date DESC`,
      [req.tenant!.tenantId, Number(req.params.id)]
    );
    res.json(rows);
  }
);

router.post(
  '/leads/:id/activities',
  requirePermission('crm.manage'),
  async (req: AuthenticatedRequest, res: Response) => {
    const leadId = Number(req.params.id);
    const schema = z.object({
      activityType: z.enum(['CALL', 'EMAIL', 'WHATSAPP', 'MEETING', 'FOLLOW_UP', 'NOTE', 'OTHER']),
      description: z.string().min(1),
      nextFollowup: z.string().nullable().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    const d = parsed.data;
    const nextFollowupUtc = d.nextFollowup ? toMySqlUtcDatetime(new Date(d.nextFollowup)) : null;
    await withTransaction(async (conn) => {
      await conn.execute(
        `INSERT INTO crm_lead_activities
         (tenant_id, lead_id, user_id, activity_type, description, activity_date, next_followup)
         VALUES (?, ?, ?, ?, ?, UTC_TIMESTAMP(), ?)`,
        [req.tenant!.tenantId, leadId, req.user!.id, d.activityType, d.description, nextFollowupUtc]
      );
      if (nextFollowupUtc) {
        await conn.execute(
          `UPDATE crm_leads SET next_followup = ? WHERE tenant_id = ? AND id = ?`,
          [nextFollowupUtc, req.tenant!.tenantId, leadId]
        );
      }
    });
    res.status(201).json({ ok: true });
  }
);

router.post(
  '/leads/:id/convert',
  requirePermission('crm.manage'),
  async (req: AuthenticatedRequest, res: Response) => {
    const tid = req.tenant!.tenantId;
    const leadId = Number(req.params.id);

    const [lead] = await queryRows<RowDataPacket[]>(
      `SELECT * FROM crm_leads WHERE tenant_id = ? AND id = ?`,
      [tid, leadId]
    );
    if (!lead) {
      res.status(404).json({ error: 'Lead not found' });
      return;
    }

    const existingClient = await queryRows<RowDataPacket[]>(
      `SELECT id FROM crm_clients WHERE tenant_id = ? AND lead_id = ?`,
      [tid, leadId]
    );
    if (existingClient.length > 0) {
      res.json({ clientId: Number(existingClient[0].id), alreadyConverted: true });
      return;
    }

    const clientId = await withTransaction(async (conn) => {
      const [cRes] = await conn.execute<ResultSetHeader>(
        `INSERT INTO crm_clients
         (tenant_id, lead_id, company_name, contact_person, email, phone, website, industry, account_manager, status, notes)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'ACTIVE', ?)`,
        [
          tid,
          leadId,
          lead.company_name,
          lead.contact_person,
          lead.email,
          lead.phone,
          lead.website,
          lead.industry,
          lead.assigned_to || req.user!.id,
          lead.notes,
        ]
      );
      await conn.execute(
        `UPDATE crm_leads SET status = 'CLOSED_WON' WHERE tenant_id = ? AND id = ?`,
        [tid, leadId]
      );
      return cRes.insertId;
    });

    await recordAudit({
      tenantId: tid,
      userId: req.user!.id,
      moduleCode: 'crm',
      action: 'LEAD_CONVERT_TO_CLIENT',
      entityType: 'crm_clients',
      entityId: clientId,
      newValues: { leadId },
      req,
    });

    res.status(201).json({ clientId });
  }
);

// ===================== CLIENTS =====================
router.get(
  '/clients',
  requirePermission('crm.view'),
  async (req: AuthenticatedRequest, res: Response) => {
    const rows = await queryRows<RowDataPacket[]>(
      `SELECT c.*, u.full_name AS account_manager_name
       FROM crm_clients c
       LEFT JOIN users u ON u.id = c.account_manager
       WHERE c.tenant_id = ?
       ORDER BY c.company_name ASC`,
      [req.tenant!.tenantId]
    );
    res.json(rows);
  }
);

router.post(
  '/clients',
  requirePermission('crm.manage'),
  async (req: AuthenticatedRequest, res: Response) => {
    const schema = z.object({
      companyName: z.string().min(1).max(200),
      contactPerson: z.string().optional(),
      email: z.string().optional(),
      phone: z.string().optional(),
      gstNumber: z.string().optional(),
      billingAddress: z.string().optional(),
      city: z.string().optional(),
      state: z.string().optional(),
      country: z.string().default('India'),
      postalCode: z.string().optional(),
      industry: z.string().optional(),
      accountManager: z.number().int().positive().nullable().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    const d = parsed.data;
    const result = await execSql(
      `INSERT INTO crm_clients
       (tenant_id, company_name, contact_person, email, phone, gst_number, billing_address, city, state, country, postal_code, industry, account_manager)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        req.tenant!.tenantId,
        d.companyName,
        d.contactPerson ?? null,
        d.email ?? null,
        d.phone ?? null,
        d.gstNumber ?? null,
        d.billingAddress ?? null,
        d.city ?? null,
        d.state ?? null,
        d.country,
        d.postalCode ?? null,
        d.industry ?? null,
        d.accountManager ?? req.user!.id,
      ]
    );
    const fileBuf = req.file ? await fs.readFile(req.file.path).catch(() => null) : null;
    if (fileBuf && req.file) {
      await saveFileToDb(req.file.filename, req.file.mimetype, fileBuf);
    }
    res.status(201).json({ id: result.insertId });
  }
);

// ===================== DEALS =====================
router.get('/deals', requirePermission('crm.view'), async (req: AuthenticatedRequest, res: Response) => {
  const rows = await queryRows<RowDataPacket[]>(
    `SELECT d.*, c.company_name AS client_name, u.full_name AS assigned_to_name
     FROM crm_deals d
     LEFT JOIN crm_clients c ON c.tenant_id = d.tenant_id AND c.id = d.client_id
     LEFT JOIN users u ON u.id = d.assigned_to
     WHERE d.tenant_id = ?
     ORDER BY d.created_at DESC`,
    [req.tenant!.tenantId]
  );
  res.json(rows);
});


router.post('/deals', requirePermission('crm.manage'), async (req: AuthenticatedRequest, res: Response) => {
  const schema = z.object({
    clientId: z.number().int().positive().nullable().optional(),
    leadId: z.number().int().positive().nullable().optional(),
    dealTitle: z.string().min(1).max(200),
    dealDescription: z.string().optional(),
    dealValue: z.number().min(0).default(0),
    stage: z.enum(['NEW', 'QUALIFICATION', 'PROPOSAL', 'NEGOTIATION', 'WON', 'LOST']).default('NEW'),
    probability: z.number().int().min(0).max(100).default(20),
    expectedCloseDate: z.string().nullable().optional(),
    assignedTo: z.number().int().positive().nullable().optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.flatten() });
    return;
  }
  const d = parsed.data;
  const result = await execSql(
    `INSERT INTO crm_deals
     (tenant_id, client_id, lead_id, deal_title, deal_description, deal_value, stage, probability, expected_close_date, assigned_to)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      req.tenant!.tenantId,
      d.clientId ?? null,
      d.leadId ?? null,
      d.dealTitle,
      d.dealDescription ?? null,
      d.dealValue,
      d.stage,
      d.probability,
      d.expectedCloseDate || null,
      d.assignedTo ?? req.user!.id,
    ]
  );
  await tellAssigned(req, d.assignedTo, 'deal', d.dealTitle, result.insertId);
  res.status(201).json({ id: result.insertId });
});

router.patch('/deals/:id', requirePermission('crm.manage'), async (req: AuthenticatedRequest, res: Response) => {
  const d = req.body || {};
  await execSql(
    `UPDATE crm_deals
     SET stage = COALESCE(?, stage),
         probability = COALESCE(?, probability),
         deal_value = COALESCE(?, deal_value),
         lost_reason = COALESCE(?, lost_reason)
     WHERE tenant_id = ? AND id = ?`,
    [d.stage ?? null, d.probability ?? null, d.dealValue ?? null, d.lostReason ?? null, req.tenant!.tenantId, Number(req.params.id)]
  );
  res.json({ ok: true });
});

// ===================== SERVICES =====================
router.get('/services', requirePermission('crm.view'), async (req: AuthenticatedRequest, res: Response) => {
  const rows = await queryRows<RowDataPacket[]>(
    `SELECT * FROM crm_services WHERE tenant_id = ? ORDER BY service_name`,
    [req.tenant!.tenantId]
  );
  res.json(rows);
});


router.post('/services', requirePermission('crm.manage'), async (req: AuthenticatedRequest, res: Response) => {
  const schema = z.object({
    serviceName: z.string().min(1).max(200),
    category: z.string().optional(),
    description: z.string().optional(),
    basePrice: z.number().min(0).default(0),
    billingType: z.enum(['ONE_TIME', 'MONTHLY', 'YEARLY', 'CUSTOM']).default('ONE_TIME'),
    estimatedDuration: z.string().optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.flatten() });
    return;
  }
  const d = parsed.data;
  const result = await execSql(
    `INSERT INTO crm_services (tenant_id, service_name, category, description, base_price, billing_type, estimated_duration)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [req.tenant!.tenantId, d.serviceName, d.category ?? null, d.description ?? null, d.basePrice, d.billingType, d.estimatedDuration ?? null]
  );
  res.status(201).json({ id: result.insertId });
});

// ===================== PROPOSALS =====================
router.get('/proposals', requirePermission('crm.view'), async (req: AuthenticatedRequest, res: Response) => {
  const proposals = await queryRows<RowDataPacket[]>(
    `SELECT p.*, c.company_name AS client_name, d.deal_title
     FROM crm_proposals p
     JOIN crm_clients c ON c.tenant_id = p.tenant_id AND c.id = p.client_id
     JOIN crm_deals d ON d.tenant_id = p.tenant_id AND d.id = p.deal_id
     WHERE p.tenant_id = ?
     ORDER BY p.created_at DESC`,
    [req.tenant!.tenantId]
  );
  const items = await queryRows<RowDataPacket[]>(
    `SELECT * FROM crm_proposal_items WHERE tenant_id = ?`,
    [req.tenant!.tenantId]
  );
  const itemMap = new Map<number, RowDataPacket[]>();
  for (const it of items) {
    const pid = Number(it.proposal_id);
    if (!itemMap.has(pid)) itemMap.set(pid, []);
    itemMap.get(pid)!.push(it);
  }
  res.json(proposals.map((p) => ({ ...p, items: itemMap.get(Number(p.id)) || [] })));
});

router.post('/proposals', requirePermission('crm.manage'), async (req: AuthenticatedRequest, res: Response) => {
  const schema = z.object({
    dealId: z.number().int().positive(),
    clientId: z.number().int().positive(),
    proposalNumber: z.string().min(1).max(50),
    title: z.string().min(1).max(200),
    description: z.string().optional(),
    taxAmount: z.number().min(0).default(0),
    discountAmount: z.number().min(0).default(0),
    validUntil: z.string().nullable().optional(),
    termsConditions: z.string().optional(),
    items: z
      .array(
        z.object({
          serviceName: z.string().min(1),
          description: z.string().optional(),
          quantity: z.number().positive(),
          unitPrice: z.number().min(0),
        })
      )
      .min(1),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.flatten() });
    return;
  }
  const d = parsed.data;
  const tid = req.tenant!.tenantId;
  const subtotal = d.items.reduce((acc, it) => acc + it.quantity * it.unitPrice, 0);
  const finalAmount = Math.max(0, subtotal + d.taxAmount - d.discountAmount);

  const proposalId = await withTransaction(async (conn) => {
    const [pRes] = await conn.execute<ResultSetHeader>(
      `INSERT INTO crm_proposals
       (tenant_id, deal_id, client_id, proposal_number, title, description, total_amount, tax_amount, discount_amount, final_amount, valid_until, terms_conditions, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        tid,
        d.dealId,
        d.clientId,
        d.proposalNumber,
        d.title,
        d.description ?? null,
        subtotal,
        d.taxAmount,
        d.discountAmount,
        finalAmount,
        d.validUntil || null,
        d.termsConditions ?? null,
        req.user!.id,
      ]
    );
    const pid = pRes.insertId;
    for (const it of d.items) {
      await conn.execute(
        `INSERT INTO crm_proposal_items (tenant_id, proposal_id, service_name, description, quantity, unit_price)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [tid, pid, it.serviceName, it.description ?? null, it.quantity, it.unitPrice]
      );
    }
    return pid;
  });

  res.status(201).json({ id: proposalId });
});

router.patch('/proposals/:id', requirePermission('crm.manage'), async (req: AuthenticatedRequest, res: Response) => {
  const tid = req.tenant!.tenantId;
  const pid = Number(req.params.id);
  const schema = z.object({
    dealId: z.number().int().positive().optional(),
    clientId: z.number().int().positive().optional(),
    proposalNumber: z.string().min(1).max(50).optional(),
    title: z.string().min(1).max(200).optional(),
    description: z.string().nullable().optional(),
    taxAmount: z.number().min(0).optional(),
    discountAmount: z.number().min(0).optional(),
    validUntil: z.string().nullable().optional(),
    termsConditions: z.string().nullable().optional(),
    status: z.enum(['DRAFT', 'SENT', 'ACCEPTED', 'REJECTED']).optional(),
    items: z
      .array(
        z.object({
          serviceName: z.string().min(1),
          description: z.string().optional(),
          quantity: z.number().positive(),
          unitPrice: z.number().min(0),
        })
      )
      .min(1)
      .optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.flatten() });
    return;
  }
  const d = parsed.data;
  const [existing] = await queryRows<RowDataPacket[]>(
    `SELECT * FROM crm_proposals WHERE tenant_id = ? AND id = ? LIMIT 1`,
    [tid, pid]
  );
  if (!existing) {
    res.status(404).json({ error: 'Proposal not found' });
    return;
  }

  await withTransaction(async (conn) => {
    const subtotal = d.items
      ? d.items.reduce((acc, it) => acc + it.quantity * it.unitPrice, 0)
      : Number(existing.total_amount);
    const tax = d.taxAmount !== undefined ? d.taxAmount : Number(existing.tax_amount);
    const discount = d.discountAmount !== undefined ? d.discountAmount : Number(existing.discount_amount);
    const finalAmount = Math.max(0, subtotal + tax - discount);

    await conn.execute(
      `UPDATE crm_proposals
       SET deal_id = COALESCE(?, deal_id),
           client_id = COALESCE(?, client_id),
           proposal_number = COALESCE(?, proposal_number),
           title = COALESCE(?, title),
           description = COALESCE(?, description),
           total_amount = ?,
           tax_amount = ?,
           discount_amount = ?,
           final_amount = ?,
           valid_until = COALESCE(?, valid_until),
           terms_conditions = COALESCE(?, terms_conditions),
           status = COALESCE(?, status)
       WHERE tenant_id = ? AND id = ?`,
      [
        d.dealId ?? null,
        d.clientId ?? null,
        d.proposalNumber ?? null,
        d.title ?? null,
        d.description === undefined ? null : d.description,
        subtotal,
        tax,
        discount,
        finalAmount,
        d.validUntil === undefined ? null : d.validUntil,
        d.termsConditions === undefined ? null : d.termsConditions,
        d.status ?? null,
        tid,
        pid,
      ]
    );

    if (d.items) {
      await conn.execute(`DELETE FROM crm_proposal_items WHERE tenant_id = ? AND proposal_id = ?`, [tid, pid]);
      for (const it of d.items) {
        await conn.execute(
          `INSERT INTO crm_proposal_items (tenant_id, proposal_id, service_name, description, quantity, unit_price)
           VALUES (?, ?, ?, ?, ?, ?)`,
          [tid, pid, it.serviceName, it.description ?? null, it.quantity, it.unitPrice]
        );
      }
    }
  });

  res.json({ ok: true });
});

router.post('/proposals/:id/convert-to-invoice', requirePermission('crm.billing', 'crm.manage'), async (req: AuthenticatedRequest, res: Response) => {
  const tid = req.tenant!.tenantId;
  const pid = Number(req.params.id);
  const [prop] = await queryRows<RowDataPacket[]>(
    `SELECT * FROM crm_proposals WHERE tenant_id = ? AND id = ? LIMIT 1`,
    [tid, pid]
  );
  if (!prop) {
    res.status(404).json({ error: 'Proposal not found' });
    return;
  }
  const propItems = await queryRows<RowDataPacket[]>(
    `SELECT * FROM crm_proposal_items WHERE tenant_id = ? AND proposal_id = ?`,
    [tid, pid]
  );
  if (!propItems.length) {
    res.status(400).json({ error: 'Proposal has no line items to convert' });
    return;
  }

  const invNumber = `INV-${Date.now().toString().slice(-6)}`;
  const issueDate = new Date().toISOString().slice(0, 10);
  const subtotal = propItems.reduce((acc, it) => acc + Number(it.quantity) * Number(it.unit_price), 0);
  const tax = Number(prop.tax_amount || 0);
  const discount = Number(prop.discount_amount || 0);
  const total = Math.max(0, subtotal + tax - discount);

  const invoiceId = await withTransaction(async (conn) => {
    const [iRes] = await conn.execute<ResultSetHeader>(
      `INSERT INTO crm_invoices
       (tenant_id, client_id, invoice_number, issue_date, subtotal, tax_amount, discount_amount, total_amount, status, notes, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'SENT', ?, ?)`,
      [
        tid,
        prop.client_id,
        invNumber,
        issueDate,
        subtotal,
        tax,
        discount,
        total,
        prop.description || `Converted from Quotation #${prop.proposal_number} (${prop.title}).`,
        req.user!.id,
      ]
    );
    const iid = iRes.insertId;
    for (const it of propItems) {
      const desc = it.description ? `${it.service_name} — ${it.description}` : String(it.service_name);
      await conn.execute(
        `INSERT INTO crm_invoice_items (tenant_id, invoice_id, item_description, quantity, unit_price)
         VALUES (?, ?, ?, ?, ?)`,
        [tid, iid, desc, Number(it.quantity), Number(it.unit_price)]
      );
    }
    await conn.execute(`UPDATE crm_proposals SET status = 'ACCEPTED' WHERE tenant_id = ? AND id = ?`, [tid, pid]);
    return iid;
  });

  res.status(201).json({ id: invoiceId, invoiceNumber: invNumber });
});

// ===================== PROJECTS & TASKS =====================
router.get('/projects', requirePermission('crm.view'), async (req: AuthenticatedRequest, res: Response) => {
  const rows = await queryRows<RowDataPacket[]>(
    `SELECT p.*, c.company_name AS client_name, u.full_name AS project_manager_name
     FROM crm_projects p
     JOIN crm_clients c ON c.tenant_id = p.tenant_id AND c.id = p.client_id
     LEFT JOIN users u ON u.id = p.project_manager
     WHERE p.tenant_id = ?
     ORDER BY p.created_at DESC`,
    [req.tenant!.tenantId]
  );
  res.json(rows);
});


router.post('/projects', requirePermission('crm.manage'), async (req: AuthenticatedRequest, res: Response) => {
  const schema = z.object({
    clientId: z.number().int().positive(),
    dealId: z.number().int().positive().nullable().optional(),
    projectName: z.string().min(1).max(200),
    projectCode: z.string().max(50).optional(),
    description: z.string().optional(),
    startDate: z.string().nullable().optional(),
    deadline: z.string().nullable().optional(),
    budget: z.number().min(0).default(0),
    priority: z.enum(['LOW', 'MEDIUM', 'HIGH', 'URGENT']).default('MEDIUM'),
    projectManager: z.number().int().positive().nullable().optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.flatten() });
    return;
  }
  const d = parsed.data;
  const result = await execSql(
    `INSERT INTO crm_projects
     (tenant_id, client_id, deal_id, project_name, project_code, description, start_date, deadline, budget, priority, project_manager)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      req.tenant!.tenantId,
      d.clientId,
      d.dealId ?? null,
      d.projectName,
      d.projectCode ?? null,
      d.description ?? null,
      d.startDate || null,
      d.deadline || null,
      d.budget,
      d.priority,
      d.projectManager ?? req.user!.id,
    ]
  );
  res.status(201).json({ id: result.insertId });
});

router.get('/tasks', requirePermission('crm.view'), async (req: AuthenticatedRequest, res: Response) => {
  const projectId = req.query.projectId ? Number(req.query.projectId) : null;
  const rows = await queryRows<RowDataPacket[]>(
    `SELECT t.*, p.project_name, u.full_name AS assigned_to_name
     FROM crm_project_tasks t
     JOIN crm_projects p ON p.tenant_id = t.tenant_id AND p.id = t.project_id
     LEFT JOIN users u ON u.id = t.assigned_to
     WHERE t.tenant_id = ? ${projectId ? 'AND t.project_id = ?' : ''}
     ORDER BY t.due_date ASC`,
    projectId ? [req.tenant!.tenantId, projectId] : [req.tenant!.tenantId]
  );
  res.json(rows);
});


router.post('/tasks', requirePermission('crm.manage'), async (req: AuthenticatedRequest, res: Response) => {
  const schema = z.object({
    projectId: z.number().int().positive(),
    taskTitle: z.string().min(1).max(200),
    description: z.string().optional(),
    assignedTo: z.number().int().positive().nullable().optional(),
    priority: z.enum(['LOW', 'MEDIUM', 'HIGH', 'URGENT']).default('MEDIUM'),
    dueDate: z.string().nullable().optional(),
    estimatedHours: z.number().min(0).default(0),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.flatten() });
    return;
  }
  const d = parsed.data;
  const result = await execSql(
    `INSERT INTO crm_project_tasks
     (tenant_id, project_id, task_title, description, assigned_to, priority, due_date, estimated_hours)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [req.tenant!.tenantId, d.projectId, d.taskTitle, d.description ?? null, d.assignedTo ?? null, d.priority, d.dueDate || null, d.estimatedHours]
  );
  await tellAssigned(req, d.assignedTo, 'task', d.taskTitle, result.insertId);
  res.status(201).json({ id: result.insertId });
});

router.patch('/tasks/:id', requirePermission('crm.manage'), async (req: AuthenticatedRequest, res: Response) => {
  const d = req.body || {};
  await execSql(
    `UPDATE crm_project_tasks
     SET status = COALESCE(?, status),
         actual_hours = COALESCE(?, actual_hours),
         completed_at = CASE WHEN ? = 'COMPLETED' THEN UTC_TIMESTAMP() ELSE completed_at END
     WHERE tenant_id = ? AND id = ?`,
    [d.status ?? null, d.actualHours ?? null, d.status ?? null, req.tenant!.tenantId, Number(req.params.id)]
  );
  res.json({ ok: true });
});

// ===================== MEETINGS =====================
router.get('/meetings', requirePermission('crm.view'), async (req: AuthenticatedRequest, res: Response) => {
  const rows = await queryRows<RowDataPacket[]>(
    `SELECT m.*, c.company_name AS client_name, u.full_name AS organizer_name
     FROM crm_meetings m
     LEFT JOIN crm_clients c ON c.tenant_id = m.tenant_id AND c.id = m.client_id
     LEFT JOIN users u ON u.id = m.organizer_id
     WHERE m.tenant_id = ?
     ORDER BY m.meeting_date DESC, m.start_time ASC`,
    [req.tenant!.tenantId]
  );
  res.json(rows);
});


router.post('/meetings', requirePermission('crm.manage'), async (req: AuthenticatedRequest, res: Response) => {
  const schema = z.object({
    meetingTitle: z.string().min(1).max(200),
    meetingType: z.enum(['CLIENT', 'INTERNAL', 'PROJECT', 'OTHER']).default('CLIENT'),
    clientId: z.number().int().positive().nullable().optional(),
    projectId: z.number().int().positive().nullable().optional(),
    meetingDate: z.string(),
    startTime: z.string(),
    endTime: z.string().optional(),
    location: z.string().optional(),
    meetingLink: z.string().optional(),
    agenda: z.string().optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.flatten() });
    return;
  }
  const d = parsed.data;
  const result = await execSql(
    `INSERT INTO crm_meetings
     (tenant_id, meeting_title, meeting_type, client_id, project_id, organizer_id, meeting_date, start_time, end_time, location, meeting_link, agenda)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [req.tenant!.tenantId, d.meetingTitle, d.meetingType, d.clientId ?? null, d.projectId ?? null, req.user!.id, d.meetingDate, d.startTime, d.endTime ?? null, d.location ?? null, d.meetingLink ?? null, d.agenda ?? null]
  );
  res.status(201).json({ id: result.insertId });
});

// ===================== SUPPORT TICKETS =====================
router.get('/tickets', requirePermission('crm.view'), async (req: AuthenticatedRequest, res: Response) => {
  const rows = await queryRows<RowDataPacket[]>(
    `SELECT t.*, c.company_name AS client_name, u.full_name AS assigned_to_name
     FROM crm_support_tickets t
     JOIN crm_clients c ON c.tenant_id = t.tenant_id AND c.id = t.client_id
     LEFT JOIN users u ON u.id = t.assigned_to
     WHERE t.tenant_id = ?
     ORDER BY t.created_at DESC`,
    [req.tenant!.tenantId]
  );
  res.json(rows);
});


router.post('/tickets', requirePermission('crm.manage'), async (req: AuthenticatedRequest, res: Response) => {
  const schema = z.object({
    ticketNumber: z.string().min(1).max(50),
    clientId: z.number().int().positive(),
    projectId: z.number().int().positive().nullable().optional(),
    subject: z.string().min(1).max(200),
    description: z.string().optional(),
    category: z.string().optional(),
    priority: z.enum(['LOW', 'MEDIUM', 'HIGH', 'URGENT']).default('MEDIUM'),
    assignedTo: z.number().int().positive().nullable().optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.flatten() });
    return;
  }
  const d = parsed.data;
  const result = await execSql(
    `INSERT INTO crm_support_tickets
     (tenant_id, ticket_number, client_id, project_id, subject, description, category, priority, assigned_to, created_by)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [req.tenant!.tenantId, d.ticketNumber, d.clientId, d.projectId ?? null, d.subject, d.description ?? null, d.category ?? null, d.priority, d.assignedTo ?? null, req.user!.id]
  );
  await tellAssigned(req, d.assignedTo, 'ticket', d.subject, result.insertId);
  res.status(201).json({ id: result.insertId });
});

router.patch('/tickets/:id', requirePermission('crm.manage'), async (req: AuthenticatedRequest, res: Response) => {
  const d = req.body || {};
  await execSql(
    `UPDATE crm_support_tickets
     SET status = COALESCE(?, status),
         resolution = COALESCE(?, resolution),
         resolved_at = CASE WHEN ? IN ('RESOLVED','CLOSED') THEN UTC_TIMESTAMP() ELSE resolved_at END
     WHERE tenant_id = ? AND id = ?`,
    [d.status ?? null, d.resolution ?? null, d.status ?? null, req.tenant!.tenantId, Number(req.params.id)]
  );
  res.json({ ok: true });
});

// ===================== GST INVOICES & PAYMENTS =====================
router.get('/invoices', requirePermission('crm.view', 'crm.billing'), async (req: AuthenticatedRequest, res: Response) => {
  const invoices = await queryRows<RowDataPacket[]>(
    `SELECT i.*, c.company_name AS client_name, c.gst_number AS client_gst, c.billing_address, c.city, c.state
     FROM crm_invoices i
     JOIN crm_clients c ON c.tenant_id = i.tenant_id AND c.id = i.client_id
     WHERE i.tenant_id = ?
     ORDER BY i.issue_date DESC, i.id DESC`,
    [req.tenant!.tenantId]
  );
  const items = await queryRows<RowDataPacket[]>(
    `SELECT * FROM crm_invoice_items WHERE tenant_id = ?`,
    [req.tenant!.tenantId]
  );
  const payments = await queryRows<RowDataPacket[]>(
    `SELECT * FROM crm_payments WHERE tenant_id = ? ORDER BY payment_date DESC`,
    [req.tenant!.tenantId]
  );

  const itemMap = new Map<number, RowDataPacket[]>();
  for (const it of items) {
    const iid = Number(it.invoice_id);
    if (!itemMap.has(iid)) itemMap.set(iid, []);
    itemMap.get(iid)!.push(it);
  }
  const payMap = new Map<number, RowDataPacket[]>();
  for (const p of payments) {
    const iid = Number(p.invoice_id);
    if (!payMap.has(iid)) payMap.set(iid, []);
    payMap.get(iid)!.push(p);
  }

  res.json(
    invoices.map((inv) => ({
      ...inv,
      items: itemMap.get(Number(inv.id)) || [],
      payments: payMap.get(Number(inv.id)) || [],
    }))
  );
});

router.post('/invoices', requirePermission('crm.billing'), async (req: AuthenticatedRequest, res: Response) => {
  const schema = z.object({
    clientId: z.number().int().positive(),
    projectId: z.number().int().positive().nullable().optional(),
    invoiceNumber: z.string().min(1).max(50),
    issueDate: z.string(),
    dueDate: z.string().nullable().optional(),
    taxAmount: z.number().min(0).default(0),
    discountAmount: z.number().min(0).default(0),
    status: z.enum(['DRAFT', 'SENT']).default('SENT'),
    notes: z.string().optional(),
    items: z
      .array(
        z.object({
          itemDescription: z.string().min(1),
          quantity: z.number().positive(),
          unitPrice: z.number().min(0),
        })
      )
      .min(1),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.flatten() });
    return;
  }
  const d = parsed.data;
  const tid = req.tenant!.tenantId;
  const subtotal = d.items.reduce((acc, it) => acc + it.quantity * it.unitPrice, 0);
  const totalAmount = Math.max(0, subtotal + d.taxAmount - d.discountAmount);

  const invoiceId = await withTransaction(async (conn) => {
    const [iRes] = await conn.execute<ResultSetHeader>(
      `INSERT INTO crm_invoices
       (tenant_id, client_id, project_id, invoice_number, issue_date, due_date, subtotal, tax_amount, discount_amount, total_amount, status, notes, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        tid,
        d.clientId,
        d.projectId ?? null,
        d.invoiceNumber,
        d.issueDate,
        d.dueDate || null,
        subtotal,
        d.taxAmount,
        d.discountAmount,
        totalAmount,
        d.status,
        d.notes ?? null,
        req.user!.id,
      ]
    );
    const iid = iRes.insertId;
    for (const it of d.items) {
      await conn.execute(
        `INSERT INTO crm_invoice_items (tenant_id, invoice_id, item_description, quantity, unit_price)
         VALUES (?, ?, ?, ?, ?)`,
        [tid, iid, it.itemDescription, it.quantity, it.unitPrice]
      );
    }
    return iid;
  });

  res.status(201).json({ id: invoiceId });
});

router.post('/payments', requirePermission('crm.billing'), async (req: AuthenticatedRequest, res: Response) => {
  const schema = z.object({
    invoiceId: z.number().int().positive(),
    clientId: z.number().int().positive(),
    paymentReference: z.string().max(100).optional(),
    amount: z.number().positive(),
    paymentMethod: z.enum(['CASH', 'BANK_TRANSFER', 'UPI', 'CARD', 'CHEQUE', 'OTHER']).default('UPI'),
    transactionId: z.string().max(150).optional(),
    notes: z.string().optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.flatten() });
    return;
  }
  const d = parsed.data;
  const tid = req.tenant!.tenantId;

  const [inv] = await queryRows<RowDataPacket[]>(
    `SELECT id, client_id, invoice_number, created_by, total_amount, amount_paid, balance_due
     FROM crm_invoices WHERE tenant_id = ? AND id = ?`,
    [tid, d.invoiceId]
  );
  if (!inv) {
    res.status(404).json({ error: 'Invoice not found' });
    return;
  }
  if (Number(inv.client_id) !== d.clientId) {
    res.status(400).json({ error: 'Payment clientId does not match the invoice client' });
    return;
  }

  await withTransaction(async (conn) => {
    await conn.execute(
      `INSERT INTO crm_payments
       (tenant_id, invoice_id, client_id, payment_reference, amount, payment_date, payment_method, status, transaction_id, received_by, notes)
       VALUES (?, ?, ?, ?, ?, UTC_TIMESTAMP(), ?, 'SUCCESS', ?, ?, ?)`,
      [
        tid,
        d.invoiceId,
        d.clientId,
        d.paymentReference || `PAY-${Date.now()}`,
        d.amount,
        d.paymentMethod,
        d.transactionId ?? null,
        req.user!.id,
        d.notes ?? null,
      ]
    );
    const newPaid = Number(inv.amount_paid) + d.amount;
    const newStatus = newPaid >= Number(inv.total_amount) ? 'PAID' : 'PARTIALLY_PAID';
    await conn.execute(
      `UPDATE crm_invoices SET amount_paid = ?, status = ? WHERE tenant_id = ? AND id = ?`,
      [newPaid, newStatus, tid, d.invoiceId]
    );
  });

  if (inv.created_by && inv.created_by !== req.user!.id) {
    await notify(tid, [inv.created_by], {
      title: 'Payment received',
      message: '₹{amount} was paid for invoice {name}.',
      values: { amount: d.amount, name: inv.invoice_number },
      type: 'SUCCESS',
      about: 'invoice',
      aboutId: d.invoiceId,
    });
  }
  res.status(201).json({ ok: true });
});

// ===================== DOCUMENTS =====================
router.get('/documents', requirePermission('crm.view'), async (req: AuthenticatedRequest, res: Response) => {
  const rows = await queryRows<RowDataPacket[]>(
    `SELECT d.*, u.full_name AS uploaded_by_name, c.company_name AS client_name
     FROM crm_documents d
     LEFT JOIN users u ON u.id = d.uploaded_by
     LEFT JOIN crm_clients c ON c.tenant_id = d.tenant_id AND c.id = d.client_id
     WHERE d.tenant_id = ?
     ORDER BY d.uploaded_at DESC`,
    [req.tenant!.tenantId]
  );
  res.json(rows.map((d) => ({ ...d, file_path: signedFileUrl(d.file_path) })));
});

router.post(
  '/documents',
  requirePermission('crm.manage'),
  upload.single('file'),
  enforceStorageLimit,
  async (req: AuthenticatedRequest, res: Response) => {
    if (!req.file) {
      res.status(400).json({ error: 'File is required' });
      return;
    }
    const visibility = req.body.visibility === 'CLIENT' ? 'CLIENT' : 'INTERNAL';
    const result = await execSql(
      `INSERT INTO crm_documents
       (tenant_id, document_name, file_path, file_type, file_size, uploaded_by, client_id, project_id, visibility)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        req.tenant!.tenantId,
        String(req.body.documentName || req.file.originalname),
        `/uploads/${req.file.filename}`,
        req.file.mimetype,
        req.file.size,
        req.user!.id,
        req.body.clientId ? Number(req.body.clientId) : null,
        req.body.projectId ? Number(req.body.projectId) : null,
        visibility,
      ]
    );
    const fileBuf = req.file ? await fs.readFile(req.file.path).catch(() => null) : null;
    if (fileBuf && req.file) {
      await saveFileToDb(req.file.filename, req.file.mimetype, fileBuf);
    }
    res.status(201).json({ id: result.insertId });
  }
);

router.delete(
  '/documents/:docId',
  requirePermission('crm.manage'),
  async (req: AuthenticatedRequest, res: Response) => {
    const tid = req.tenant!.tenantId;
    const docId = Number(req.params.docId);
    const [doc] = await queryRows<RowDataPacket[]>(
      `SELECT id, file_path FROM crm_documents WHERE tenant_id = ? AND id = ?`,
      [tid, docId]
    );
    if (!doc) {
      res.status(404).json({ error: 'Document not found' });
      return;
    }
    await execSql(`DELETE FROM crm_documents WHERE tenant_id = ? AND id = ?`, [tid, docId]);
    if (doc.file_path) {
      await fs.rm(path.join(env.uploadDir, path.basename(String(doc.file_path))), { force: true }).catch(() => {});
    }
    res.json({ ok: true });
  }
);

export default router;
