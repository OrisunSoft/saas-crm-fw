import { Router, Response } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { RowDataPacket, ResultSetHeader } from 'mysql2/promise';
import { execSql, queryRows, withTransaction } from '../config/db.js';
import {
  requireAuth,
  requirePermission,
  requireTenant,
} from '../middleware/auth.js';
import { AuthenticatedRequest, TenantContext } from '../types/auth.js';
import { notify } from '../utils/notify.js';
import { setPassword } from '../utils/password.js';
import { changedFields, recordAudit } from '../utils/audit.js';
import { FILE_BYTES_SQL, IS_MANAGER, LOGIN_COUNTS_SQL, withLoginLimits } from '../utils/limits.js';
import { signedFileUrl } from '../utils/files.js';
import { ensureUserTenantIsolation } from '../utils/tenantUsers.js';
import { pushAccess } from '../utils/live.js';
import { setOwnRole } from '../utils/tenants.js';

const router = Router();
router.use(requireAuth, requireTenant);

// ===================== BRANCHES =====================
router.get('/branches', async (req: AuthenticatedRequest, res: Response) => {
  const rows = await queryRows<RowDataPacket[]>(
    `SELECT * FROM branches WHERE tenant_id = ? ORDER BY branch_name ASC`,
    [req.tenant!.tenantId]
  );
  res.json(rows);
});

router.post(
  '/branches',
  requirePermission('people.manage'),
  async (req: AuthenticatedRequest, res: Response) => {
    const schema = z.object({
      branchName: z.string().min(1).max(150),
      address: z.string().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }

    const result = await execSql(
      `INSERT INTO branches (tenant_id, branch_name, address) VALUES (?, ?, ?)`,
      [req.tenant!.tenantId, parsed.data.branchName, parsed.data.address ?? null]
    );
    await recordAudit({
      tenantId: req.tenant!.tenantId,
      userId: req.user!.id,
      moduleCode: 'core',
      action: 'BRANCH_CREATE',
      entityType: 'branches',
      entityId: result.insertId,
      newValues: parsed.data,
      req,
    });
    res.status(201).json({ id: result.insertId });
  }
);

router.patch(
  '/branches/:id',
  requirePermission('people.manage'),
  async (req: AuthenticatedRequest, res: Response) => {
    const id = Number(req.params.id);
    const schema = z.object({
      branchName: z.string().min(1).max(150).optional(),
      address: z.string().nullable().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    await execSql(
      `UPDATE branches
       SET branch_name = COALESCE(?, branch_name),
           address = COALESCE(?, address)
       WHERE tenant_id = ? AND id = ?`,
      [parsed.data.branchName ?? null, parsed.data.address ?? null, req.tenant!.tenantId, id]
    );
    res.json({ ok: true });
  }
);


// ===================== DEPARTMENTS =====================
router.get('/departments', async (req: AuthenticatedRequest, res: Response) => {
  const rows = await queryRows<RowDataPacket[]>(
    `SELECT d.*, e.full_name AS head_employee_name
     FROM departments d
     LEFT JOIN employees e ON e.tenant_id = d.tenant_id AND e.id = d.head_employee_id
     WHERE d.tenant_id = ?
     ORDER BY d.department_name ASC`,
    [req.tenant!.tenantId]
  );
  res.json(rows);
});

router.post(
  '/departments',
  requirePermission('people.manage'),
  async (req: AuthenticatedRequest, res: Response) => {
    const schema = z.object({
      departmentName: z.string().min(1).max(150),
      departmentCode: z.string().min(1).max(30),
      description: z.string().optional(),
      headEmployeeId: z.number().int().positive().nullable().optional(),
      status: z.enum(['ACTIVE', 'INACTIVE']).default('ACTIVE'),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    const d = parsed.data;
    const result = await execSql(
      `INSERT INTO departments (tenant_id, department_name, department_code, description, head_employee_id, status)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [
        req.tenant!.tenantId,
        d.departmentName,
        d.departmentCode,
        d.description ?? null,
        d.headEmployeeId ?? null,
        d.status,
      ]
    );
    res.status(201).json({ id: result.insertId });
  }
);

router.patch(
  '/departments/:id',
  requirePermission('people.manage'),
  async (req: AuthenticatedRequest, res: Response) => {
    const id = Number(req.params.id);
    const schema = z.object({
      departmentName: z.string().min(1).max(150).optional(),
      departmentCode: z.string().min(1).max(30).optional(),
      description: z.string().nullable().optional(),
      headEmployeeId: z.number().int().positive().nullable().optional(),
      status: z.enum(['ACTIVE', 'INACTIVE']).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    const d = parsed.data;
    await execSql(
      `UPDATE departments
       SET department_name = COALESCE(?, department_name),
           department_code = COALESCE(?, department_code),
           description = COALESCE(?, description),
           head_employee_id = ?,
           status = COALESCE(?, status)
       WHERE tenant_id = ? AND id = ?`,
      [
        d.departmentName ?? null,
        d.departmentCode ?? null,
        d.description ?? null,
        d.headEmployeeId !== undefined ? d.headEmployeeId : null,
        d.status ?? null,
        req.tenant!.tenantId,
        id,
      ]
    );
    res.json({ ok: true });
  }
);


// ===================== DESIGNATIONS =====================
router.get('/designations', async (req: AuthenticatedRequest, res: Response) => {
  const rows = await queryRows<RowDataPacket[]>(
    `SELECT des.*, dep.department_name
     FROM designations des
     JOIN departments dep ON dep.tenant_id = des.tenant_id AND dep.id = des.department_id
     WHERE des.tenant_id = ?
     ORDER BY dep.department_name, des.designation_name`,
    [req.tenant!.tenantId]
  );
  res.json(rows);
});

router.post(
  '/designations',
  requirePermission('people.manage'),
  async (req: AuthenticatedRequest, res: Response) => {
    const schema = z.object({
      departmentId: z.number().int().positive(),
      designationName: z.string().min(1).max(100),
      description: z.string().optional(),
      status: z.enum(['ACTIVE', 'INACTIVE']).default('ACTIVE'),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    const d = parsed.data;
    const result = await execSql(
      `INSERT INTO designations (tenant_id, department_id, designation_name, description, status)
       VALUES (?, ?, ?, ?, ?)`,
      [req.tenant!.tenantId, d.departmentId, d.designationName, d.description ?? null, d.status]
    );
    res.status(201).json({ id: result.insertId });
  }
);

router.patch(
  '/designations/:id',
  requirePermission('people.manage'),
  async (req: AuthenticatedRequest, res: Response) => {
    const id = Number(req.params.id);
    const schema = z.object({
      departmentId: z.number().int().positive().optional(),
      designationName: z.string().min(1).max(100).optional(),
      description: z.string().nullable().optional(),
      status: z.enum(['ACTIVE', 'INACTIVE']).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    const d = parsed.data;
    await execSql(
      `UPDATE designations
       SET department_id = COALESCE(?, department_id),
           designation_name = COALESCE(?, designation_name),
           description = COALESCE(?, description),
           status = COALESCE(?, status)
       WHERE tenant_id = ? AND id = ?`,
      [
        d.departmentId ?? null,
        d.designationName ?? null,
        d.description !== undefined ? d.description : null,
        d.status ?? null,
        req.tenant!.tenantId,
        id,
      ]
    );
    res.json({ ok: true });
  }
);


// ===================== SHIFTS =====================
const shiftSchema = z.object({
  shiftName: z.string().min(1).max(100),
  startTime: z.string().regex(/^\d{2}:\d{2}(:\d{2})?$/),
  endTime: z.string().regex(/^\d{2}:\d{2}(:\d{2})?$/),
  graceMinutes: z.number().int().min(0).max(180).default(10),
  halfDayMinutes: z.number().int().min(30).max(720).default(240),
  fullDayMinutes: z.number().int().min(60).max(1440).default(480),
  weeklyOffs: z.array(z.enum(['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT', 'SUN'])).default(['SUN']),
  lateCountThreshold: z.number().int().min(0).max(31).default(0),
  lateCutAmount: z.number().min(0).max(100000).default(0),
});

router.get('/shifts', async (req: AuthenticatedRequest, res: Response) => {
  const rows = await queryRows<RowDataPacket[]>(
    `SELECT * FROM shifts WHERE tenant_id = ? ORDER BY shift_name ASC`,
    [req.tenant!.tenantId]
  );
  res.json(rows);
});

router.post(
  '/shifts',
  requirePermission('people.manage', 'attendance.configure'),
  async (req: AuthenticatedRequest, res: Response) => {
    const parsed = shiftSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    const d = parsed.data;
    const result = await execSql(
      `INSERT INTO shifts (tenant_id, shift_name, start_time, end_time, grace_minutes, half_day_minutes, full_day_minutes, weekly_offs, late_count_threshold, late_cut_amount)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        req.tenant!.tenantId,
        d.shiftName,
        d.startTime,
        d.endTime,
        d.graceMinutes,
        d.halfDayMinutes,
        d.fullDayMinutes,
        d.weeklyOffs.join(','),
        d.lateCountThreshold,
        d.lateCutAmount,
      ]
    );
    res.status(201).json({ id: result.insertId });
  }
);

router.put(
  '/shifts/:id',
  requirePermission('people.manage', 'attendance.configure'),
  async (req: AuthenticatedRequest, res: Response) => {
    const parsed = shiftSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    const d = parsed.data;
    const key = [req.tenant!.tenantId, Number(req.params.id)];
    const read = `SELECT shift_name, start_time, end_time, grace_minutes, half_day_minutes,
                         full_day_minutes, weekly_offs, late_count_threshold, late_cut_amount
                  FROM shifts WHERE tenant_id = ? AND id = ?`;
    const [before] = await queryRows<RowDataPacket[]>(read, key);
    if (!before) {
      res.status(404).json({ error: 'Shift not found' });
      return;
    }
    await execSql(
      `UPDATE shifts
       SET shift_name = ?, start_time = ?, end_time = ?, grace_minutes = ?,
           half_day_minutes = ?, full_day_minutes = ?, weekly_offs = ?,
           late_count_threshold = ?, late_cut_amount = ?
       WHERE tenant_id = ? AND id = ?`,
      [
        d.shiftName, d.startTime, d.endTime, d.graceMinutes,
        d.halfDayMinutes, d.fullDayMinutes, d.weeklyOffs.join(','),
        d.lateCountThreshold, d.lateCutAmount, ...key,
      ]
    );
    const [after] = await queryRows<RowDataPacket[]>(read, key);
    await recordAudit({
      tenantId: req.tenant!.tenantId,
      userId: req.user!.id,
      moduleCode: 'core',
      action: 'SHIFT_UPDATE',
      entityType: 'shifts',
      entityId: key[1],
      ...changedFields(before, after),
      req,
    });
    res.json({ ok: true });
  }
);


// ===================== ROLES & PERMISSIONS =====================
const NOT_YOURS = 'You can only give or change access that you have yourself';
const SCOPES = ['SELF', 'TEAM', 'BRANCH', 'ALL'];

const holdsAll = (tenant: TenantContext, permissions: string[]) =>
  permissions.every((code) => tenant.permissions.includes(code));

const scopeFits = (tenant: TenantContext, scope: string) =>
  SCOPES.indexOf(scope) <= SCOPES.indexOf(tenant.dataScope);

/** Ticked features need the right to choose permissions, and nobody can tick more than they have. */
const mayTick = (tenant: TenantContext, permissions: string[], scope: string) =>
  tenant.permissions.includes('roles.manage') && holdsAll(tenant, permissions) && scopeFits(tenant, scope);

/** True if this login holds everything the role allows, so nobody can hand out more than they have. */
async function mayGive(tenant: TenantContext, roleId: number, scope = 'SELF'): Promise<boolean> {
  const rows = await queryRows<RowDataPacket[]>(
    `SELECT p.permission_code AS code FROM roles r
     LEFT JOIN role_permissions p ON p.role_id = r.id
     WHERE r.tenant_id = ? AND r.id = ?`,
    [tenant.tenantId, roleId]
  );
  const codes = rows.map((row) => row.code).filter(Boolean);
  return rows.length > 0 && holdsAll(tenant, codes) && scopeFits(tenant, scope);
}

const permissionsOf = async (roleId: number) =>
  (
    await queryRows<RowDataPacket[]>(
      `SELECT permission_code AS code FROM role_permissions WHERE role_id = ?`,
      [roleId]
    )
  ).map((row) => String(row.code));

const whatChanged = (before: string[], after: string[]) => ({
  added: after.filter((code) => !before.includes(code)),
  removed: before.filter((code) => !after.includes(code)),
});

router.get(
  '/permissions',
  requirePermission('roles.manage'),
  async (req: AuthenticatedRequest, res: Response) => {
    const rows = await queryRows<RowDataPacket[]>(
      `SELECT code, module_code FROM permissions WHERE module_code IN (?) ORDER BY module_code, code`,
      [['core', ...req.tenant!.enabledModules]]
    );
    res.json(rows);
  }
);

router.get(
  '/roles',
  requirePermission('roles.manage', 'users.manage'),
  async (req: AuthenticatedRequest, res: Response) => {
    const roles = await queryRows<RowDataPacket[]>(
      `SELECT * FROM roles WHERE tenant_id = ? ORDER BY is_system DESC, role_name ASC`,
      [req.tenant!.tenantId]
    );
    const rpRows = await queryRows<RowDataPacket[]>(
      `SELECT rp.role_id, rp.permission_code
       FROM role_permissions rp
       JOIN roles r ON r.id = rp.role_id
       WHERE r.tenant_id = ?`,
      [req.tenant!.tenantId]
    );
    const map = new Map<number, string[]>();
    for (const rp of rpRows) {
      const rid = Number(rp.role_id);
      if (!map.has(rid)) map.set(rid, []);
      map.get(rid)!.push(String(rp.permission_code));
    }
    res.json(
      roles.map((r) => ({
        ...r,
        permissions: map.get(Number(r.id)) || [],
      }))
    );
  }
);

router.post(
  '/roles',
  requirePermission('roles.manage'),
  async (req: AuthenticatedRequest, res: Response) => {
    const schema = z.object({
      roleName: z.string().min(1).max(100),
      description: z.string().optional(),
      permissions: z.array(z.string()).default([]),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }

    if (!holdsAll(req.tenant!, parsed.data.permissions)) {
      res.status(403).json({ error: NOT_YOURS });
      return;
    }

    const roleId = await withTransaction(async (conn) => {
      const [rRes] = await conn.execute<ResultSetHeader>(
        `INSERT INTO roles (tenant_id, role_name, description, is_system) VALUES (?, ?, ?, FALSE)`,
        [req.tenant!.tenantId, parsed.data.roleName, parsed.data.description ?? null]
      );
      const rid = rRes.insertId;
      for (const perm of parsed.data.permissions) {
        await conn.execute(
          `INSERT IGNORE INTO role_permissions (role_id, permission_code) VALUES (?, ?)`,
          [rid, perm]
        );
      }
      return rid;
    });

    await recordAudit({
      tenantId: req.tenant!.tenantId,
      userId: req.user!.id,
      moduleCode: 'core',
      action: 'ROLE_CREATE',
      entityType: 'roles',
      entityId: roleId,
      newValues: parsed.data,
      req,
    });
    res.status(201).json({ id: roleId });
  }
);

router.put(
  '/roles/:id/permissions',
  requirePermission('roles.manage'),
  async (req: AuthenticatedRequest, res: Response) => {
    const roleId = Number(req.params.id);
    const schema = z.object({
      permissions: z.array(z.string()),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }

    const roleRows = await queryRows<RowDataPacket[]>(
      `SELECT id, role_name, is_system FROM roles WHERE tenant_id = ? AND id = ?`,
      [req.tenant!.tenantId, roleId]
    );
    if (roleRows.length === 0) {
      res.status(404).json({ error: 'Role not found' });
      return;
    }

    if (roleRows[0].is_system) {
      res.status(400).json({ error: 'The owner role always has every permission' });
      return;
    }
    const mayChange =
      (await mayGive(req.tenant!, roleId)) && holdsAll(req.tenant!, parsed.data.permissions);
    if (!mayChange) {
      res.status(403).json({ error: NOT_YOURS });
      return;
    }

    const before = await permissionsOf(roleId);

    await withTransaction((conn) =>
      withLoginLimits(conn, req.tenant!.tenantId, async () => {
        await conn.execute(`DELETE FROM role_permissions WHERE role_id = ?`, [roleId]);
        for (const perm of parsed.data.permissions) {
          await conn.execute(
            `INSERT IGNORE INTO role_permissions (role_id, permission_code) VALUES (?, ?)`,
            [roleId, perm]
          );
        }
      })
    );

    await recordAudit({
      tenantId: req.tenant!.tenantId,
      userId: req.user!.id,
      moduleCode: 'core',
      action: 'ROLE_PERMISSIONS_UPDATE',
      entityType: 'roles',
      entityId: roleId,
      newValues: {
        role: roleRows[0].role_name,
        ...whatChanged(before, parsed.data.permissions),
      },
      req,
    });

    res.json({ ok: true });
  }
);

let credTableReady = false;
async function ensureCredentialsTable() {
  if (credTableReady) return;
  await execSql(`
    CREATE TABLE IF NOT EXISTS employee_login_credentials (
      tenant_id BIGINT NOT NULL,
      user_id BIGINT NOT NULL,
      username_contact VARCHAR(150) NULL,
      plain_password VARCHAR(255) NULL,
      updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      PRIMARY KEY (tenant_id, user_id)
    )
  `);
  credTableReady = true;
}

router.get(
  '/credentials',
  requirePermission('users.manage'),
  async (req: AuthenticatedRequest, res: Response) => {
    await ensureCredentialsTable();
    const rows = await queryRows<RowDataPacket[]>(
      `SELECT u.id AS user_id, u.full_name, u.email, u.phone, r.role_name, m.account_status, m.data_scope,
              e.id AS employee_id, e.phone AS employee_phone,
              c.username_contact, c.plain_password, c.updated_at
       FROM memberships m
       JOIN users u ON u.id = m.user_id AND u.is_platform_admin = FALSE
       JOIN roles r ON r.id = m.role_id
       LEFT JOIN employees e ON e.tenant_id = m.tenant_id AND e.user_id = m.user_id
       LEFT JOIN employee_login_credentials c ON c.tenant_id = m.tenant_id AND c.user_id = m.user_id
       WHERE m.tenant_id = ?
       ORDER BY u.full_name ASC`,
      [req.tenant!.tenantId]
    );
    res.json(rows);
  }
);

router.patch(
  '/credentials/:userId',
  requirePermission('users.manage'),
  async (req: AuthenticatedRequest, res: Response) => {
    await ensureCredentialsTable();
    const tid = req.tenant!.tenantId;
    const targetUserId = Number(req.params.userId);
    const schema = z.object({
      email: z.string().email().optional(),
      phone: z.string().max(20).optional().nullable(),
      password: z.string().min(6).max(72).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }

    const [login] = await queryRows<RowDataPacket[]>(
      `SELECT u.id, u.email, u.phone, m.role_id, m.data_scope
       FROM memberships m JOIN users u ON u.id = m.user_id
       WHERE m.tenant_id = ? AND m.user_id = ? AND u.is_platform_admin = FALSE`,
      [tid, targetUserId]
    );
    if (!login) {
      res.status(404).json({ error: 'User not found' });
      return;
    }
    if (!(await mayGive(req.tenant!, login.role_id, login.data_scope))) {
      res.status(403).json({ error: NOT_YOURS });
      return;
    }

    const d = parsed.data;
    if (d.email || d.phone !== undefined) {
      await execSql(
        `UPDATE users SET email = COALESCE(?, email), phone = COALESCE(?, phone) WHERE id = ?`,
        [d.email?.toLowerCase().trim() ?? null, d.phone === undefined ? null : d.phone?.trim() || null, targetUserId]
      );
      if (d.phone) {
        await execSql(`UPDATE employees SET phone = ? WHERE tenant_id = ? AND user_id = ?`, [
          d.phone.trim(),
          tid,
          targetUserId,
        ]);
      }
    }
    if (d.password) {
      await setPassword(targetUserId, d.password);
    }

    const contactVal = d.phone?.trim() || d.email?.toLowerCase().trim() || login.phone || login.email;
    await execSql(
      `INSERT INTO employee_login_credentials (tenant_id, user_id, username_contact, plain_password)
       VALUES (?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE
         username_contact = COALESCE(?, username_contact),
         plain_password = COALESCE(?, plain_password)`,
      [tid, targetUserId, contactVal, d.password ?? null, contactVal, d.password ?? null]
    );

    res.json({ ok: true });
  }
);

// ===================== MEMBERSHIPS / USERS =====================
router.get(
  '/memberships',
  requirePermission(
    'users.manage', 'roles.manage', 'audit.view',
    'people.view', 'people.manage', 'employee.manage', 'crm.view'
  ),
  async (req: AuthenticatedRequest, res: Response) => {
    const rows = await queryRows<RowDataPacket[]>(
      `SELECT m.tenant_id, m.user_id, m.role_id, m.data_scope, m.account_status, m.created_at,
              u.full_name, u.email, u.phone, u.last_login_at,
              r.role_name,
              (NOT r.is_system AND (r.user_id IS NOT NULL OR ${IS_MANAGER})) AS is_manager
       FROM memberships m
       JOIN users u ON u.id = m.user_id
       JOIN roles r ON r.tenant_id = m.tenant_id AND r.id = m.role_id
       WHERE m.tenant_id = ? AND u.is_platform_admin = FALSE
       ORDER BY u.full_name ASC`,
      [req.tenant!.tenantId]
    );
    res.json(rows);
  }
);

router.post(
  '/memberships',
  requirePermission('users.manage'),
  async (req: AuthenticatedRequest, res: Response) => {
    const schema = z.object({
      fullName: z.string().min(2).max(150),
      email: z.string().email(),
      phone: z.string().max(20).optional(),
      password: z.string().min(8).max(72).optional(),
      roleId: z.number().int().positive().optional(),
      // Instead of a role: the features of one manager.
      permissions: z.array(z.string()).min(1).optional(),
      dataScope: z.enum(['ALL', 'BRANCH', 'TEAM', 'SELF']).default('SELF'),
      accountStatus: z.enum(['PENDING', 'ACTIVE', 'REJECTED', 'INACTIVE']).default('ACTIVE'),
    }).refine((d) => d.roleId || d.permissions, 'Choose at least one feature');
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }

    await ensureUserTenantIsolation();
    const d = parsed.data;
    const tid = req.tenant!.tenantId;

    const email = d.email.toLowerCase().trim();
    const [platformAdminConflict] = await queryRows<RowDataPacket[]>(
      `SELECT id FROM users WHERE email = ? AND is_platform_admin = TRUE LIMIT 1`,
      [email]
    );
    if (platformAdminConflict) {
      res.status(400).json({ error: 'This email cannot be added to a workspace' });
      return;
    }
    const [existing] = await queryRows<RowDataPacket[]>(
      `SELECT id, is_platform_admin FROM users WHERE tenant_id = ? AND email = ? LIMIT 1`,
      [tid, email]
    );
    const current = existing && (await getMembership(tid, existing.id));
    if (current?.isOwner && d.permissions) {
      res.status(400).json({ error: 'The owner role always has every permission' });
      return;
    }
    const mayAdd =
      (d.permissions
        ? mayTick(req.tenant!, d.permissions, d.dataScope)
        : await mayGive(req.tenant!, d.roleId!, d.dataScope)) &&
      (!current || (await mayGive(req.tenant!, current.roleId, current.dataScope)));
    if (!mayAdd) {
      res.status(403).json({ error: NOT_YOURS });
      return;
    }
    if (!existing && !d.password) {
      res.status(400).json({ error: 'Set a password for the new login' });
      return;
    }
    const passwordHash = existing ? null : await bcrypt.hash(d.password!, 10);

    const userId = await withTransaction((conn) =>
      withLoginLimits(conn, tid, async () => {
        let uid = Number(existing?.id);
        if (!existing) {
          const [uRes] = await conn.execute<ResultSetHeader>(
            `INSERT INTO users (tenant_id, full_name, email, password_hash, phone) VALUES (?, ?, ?, ?, ?)`,
            [tid, d.fullName, email, passwordHash, d.phone ?? null]
          );
          uid = uRes.insertId;
        }
        const roleId = d.permissions ? await setOwnRole(conn, tid, uid, d.permissions) : d.roleId!;

        await conn.execute(
          `INSERT INTO memberships (tenant_id, user_id, role_id, data_scope, account_status)
           VALUES (?, ?, ?, ?, ?)
           ON DUPLICATE KEY UPDATE
             role_id = VALUES(role_id),
             data_scope = VALUES(data_scope),
             account_status = VALUES(account_status)`,
          [tid, uid, roleId, d.dataScope, d.accountStatus]
        );
        return uid;
      })
    );

    if (d.password) {
      await ensureCredentialsTable();
      await execSql(
        `INSERT INTO employee_login_credentials (tenant_id, user_id, username_contact, plain_password)
         VALUES (?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE username_contact = VALUES(username_contact), plain_password = VALUES(plain_password)`,
        [tid, userId, d.phone?.trim() || email, d.password]
      );
    }

    await recordAudit({
      tenantId: tid,
      userId: req.user!.id,
      moduleCode: 'core',
      action: 'MEMBERSHIP_UPSERT',
      entityType: 'memberships',
      entityId: userId,
      newValues: {
        email: d.email,
        ...(d.permissions ? { permissions: d.permissions } : { roleId: d.roleId }),
        dataScope: d.dataScope,
        accountStatus: d.accountStatus,
      },
      req,
    });

    res.status(201).json({ userId, existingUser: Boolean(existing) });
  }
);

async function getMembership(tenantId: number, userId: number) {
  const [row] = await queryRows<RowDataPacket[]>(
    `SELECT u.email AS login, r.role_name AS role, m.role_id AS roleId, r.is_system AS isOwner,
            m.data_scope AS dataScope, m.account_status AS accountStatus
     FROM memberships m
     JOIN users u ON u.id = m.user_id
     JOIN roles r ON r.id = m.role_id
     WHERE m.tenant_id = ? AND m.user_id = ?`,
    [tenantId, userId]
  );
  return row;
}

router.patch(
  '/memberships/:userId',
  requirePermission('users.manage'),
  async (req: AuthenticatedRequest, res: Response) => {
    const targetUserId = Number(req.params.userId);
    const schema = z.object({
      roleId: z.number().int().positive().optional(),
      permissions: z.array(z.string()).min(1).optional(),
      dataScope: z.enum(['ALL', 'BRANCH', 'TEAM', 'SELF']).optional(),
      accountStatus: z.enum(['PENDING', 'ACTIVE', 'REJECTED', 'INACTIVE']).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }

    const d = parsed.data;
    const tid = req.tenant!.tenantId;
    if (targetUserId === req.user!.id && d.accountStatus && d.accountStatus !== 'ACTIVE') {
      res.status(400).json({ error: 'You cannot deactivate your own login' });
      return;
    }

    const found = await getMembership(tid, targetUserId);
    if (!found) {
      res.status(404).json({ error: 'User not found' });
      return;
    }

    const { roleId, isOwner, ...before } = found;
    if (isOwner && d.permissions) {
      res.status(400).json({ error: 'The owner role always has every permission' });
      return;
    }
    const mayChange =
      (await mayGive(req.tenant!, roleId, before.dataScope)) &&
      (d.permissions
        ? mayTick(req.tenant!, d.permissions, d.dataScope ?? before.dataScope)
        : await mayGive(req.tenant!, d.roleId ?? roleId, d.dataScope));
    if (!mayChange) {
      res.status(403).json({ error: NOT_YOURS });
      return;
    }

    const oldPermissions = d.permissions && (await permissionsOf(roleId));
    await withTransaction((conn) =>
      withLoginLimits(conn, tid, async () => {
        const newRoleId = d.permissions
          ? await setOwnRole(conn, tid, targetUserId, d.permissions)
          : d.roleId;
        await conn.execute(
          `UPDATE memberships
           SET role_id = COALESCE(?, role_id),
               data_scope = COALESCE(?, data_scope),
               account_status = COALESCE(?, account_status)
           WHERE tenant_id = ? AND user_id = ?`,
          [newRoleId ?? null, d.dataScope ?? null, d.accountStatus ?? null, tid, targetUserId]
        );
      })
    );
    pushAccess(tid, targetUserId);

    const { roleId: _newId, isOwner: _isOwner, ...after } = await getMembership(tid, targetUserId);
    const changes = changedFields(before, after);
    await recordAudit({
      tenantId: req.tenant!.tenantId,
      userId: req.user!.id,
      moduleCode: 'core',
      action: 'MEMBERSHIP_UPDATE',
      entityType: 'memberships',
      entityId: targetUserId,
      oldValues: changes.oldValues,
      newValues: {
        login: before.login,
        ...changes.newValues,
        ...(d.permissions && oldPermissions && whatChanged(oldPermissions, d.permissions)),
      },
      req,
    });

    res.json({ ok: true });
  }
);


/** A new password for someone who forgot theirs. Signs them out everywhere. */
router.post(
  '/memberships/:userId/password',
  requirePermission('users.manage'),
  async (req: AuthenticatedRequest, res: Response) => {
    const userId = Number(req.params.userId);
    const parsed = z.object({ password: z.string().min(8).max(72) }).safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    const tid = req.tenant!.tenantId;
    const [login] = await queryRows<RowDataPacket[]>(
      `SELECT u.email, u.is_platform_admin, m.role_id, m.data_scope,
              (SELECT COUNT(*) FROM memberships x WHERE x.user_id = u.id) AS client_count
       FROM memberships m JOIN users u ON u.id = m.user_id
       WHERE m.tenant_id = ? AND m.user_id = ?`,
      [tid, userId]
    );
    if (!login || login.is_platform_admin) {
      res.status(404).json({ error: 'User not found' });
      return;
    }
    if (!(await mayGive(req.tenant!, login.role_id, login.data_scope))) {
      res.status(403).json({ error: NOT_YOURS });
      return;
    }
    // One password opens every client this person works for, so one client may not change it.
    if (login.client_count > 1) {
      res.status(400).json({ error: 'This person also works for another client and must reset it' });
      return;
    }
    await setPassword(userId, parsed.data.password);
    await ensureCredentialsTable();
    await execSql(
      `INSERT INTO employee_login_credentials (tenant_id, user_id, username_contact, plain_password)
       VALUES (?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE plain_password = VALUES(plain_password)`,
      [tid, userId, login.email, parsed.data.password]
    );
    await recordAudit({
      tenantId: tid,
      userId: req.user!.id,
      moduleCode: 'core',
      action: 'PASSWORD_CHANGED_BY_ADMIN',
      entityType: 'users',
      entityId: userId,
      newValues: { login: login.email, password: 'changed' },
      req,
    });
    await notify(tid, [userId], {
      title: 'Password changed',
      message: '{name} changed your password.',
      values: { name: req.user!.fullName },
      type: 'WARNING',
      about: 'login',
    });
    res.json({ ok: true });
  }
);


// ===================== PLAN USAGE =====================
router.get('/plan', requirePermission('users.manage'), async (req: AuthenticatedRequest, res: Response) => {
  const [plan] = await queryRows<RowDataPacket[]>(
    `SELECT t.max_users, t.max_managers, t.storage_limit_mb,
            COALESCE(c.active_logins, 0) AS active_logins,
            COALESCE(c.manager_logins, 0) AS manager_logins,
            COALESCE(f.file_bytes, 0) AS file_bytes
     FROM tenants t
     LEFT JOIN (${LOGIN_COUNTS_SQL}) c ON c.tenant_id = t.id
     LEFT JOIN (${FILE_BYTES_SQL}) f ON f.tenant_id = t.id
     WHERE t.id = ?`,
    [req.tenant!.tenantId]
  );
  res.json(plan);
});

// ===================== NOTIFICATIONS =====================
router.get('/notifications', async (req: AuthenticatedRequest, res: Response) => {
  const rows = await queryRows<RowDataPacket[]>(
    `SELECT * FROM notifications
     WHERE tenant_id = ? AND user_id = ?
     ORDER BY created_at DESC
     LIMIT 50`,
    [req.tenant!.tenantId, req.user!.id]
  );
  res.json(rows);
});

router.patch('/notifications/:id/read', async (req: AuthenticatedRequest, res: Response) => {
  await execSql(
    `UPDATE notifications SET read_at = UTC_TIMESTAMP()
     WHERE tenant_id = ? AND user_id = ? AND id = ?`,
    [req.tenant!.tenantId, req.user!.id, Number(req.params.id)]
  );
  res.json({ ok: true });
});

router.post('/notifications/read-all', async (req: AuthenticatedRequest, res: Response) => {
  await execSql(
    `UPDATE notifications SET read_at = UTC_TIMESTAMP()
     WHERE tenant_id = ? AND user_id = ? AND read_at IS NULL`,
    [req.tenant!.tenantId, req.user!.id]
  );
  res.json({ ok: true });
});

// ===================== TENANT AUDIT LOGS =====================
router.get(
  '/audit-logs',
  requirePermission('audit.view'),
  async (req: AuthenticatedRequest, res: Response) => {
    const conditions = ['a.tenant_id = ?'];
    const params: unknown[] = [req.tenant!.tenantId];
    if (req.query.userId) {
      conditions.push('a.user_id = ? AND u.is_platform_admin = FALSE');
      params.push(Number(req.query.userId));
    }
    // Salaries are in these entries, so they need the payroll permission too.
    if (!req.tenant!.permissions.includes('payroll.manage')) {
      conditions.push(`COALESCE(a.module_code, '') <> 'payroll'`);
    }
    const rows = await queryRows<RowDataPacket[]>(
      `SELECT a.*, r.role_name,
              IF(u.is_platform_admin, 'Platform', u.full_name) AS full_name,
              IF(u.is_platform_admin, NULL, u.email) AS email
       FROM audit_logs a
       LEFT JOIN users u ON u.id = a.user_id
       LEFT JOIN memberships m ON m.tenant_id = a.tenant_id AND m.user_id = a.user_id
       LEFT JOIN roles r ON r.id = m.role_id
       WHERE ${conditions.join(' AND ')}
       ORDER BY a.id DESC
       LIMIT 200`,
      params
    );
    res.json(rows);
  }
);

// ===================== GLOBAL SEARCH =====================
router.get('/search', async (req: AuthenticatedRequest, res: Response) => {
  const q = String(req.query.q || '').trim();
  if (!q || q.length < 2) {
    res.json({ employees: [], leads: [], clients: [] });
    return;
  }

  const tid = req.tenant!.tenantId;
  const mods = req.tenant!.enabledModules;
  const like = `%${q}%`;

  const employees =
    (mods.includes('employee') || mods.includes('attendance')) &&
    req.tenant!.permissions.some((code) => ['people.view', 'employee.view'].includes(code))
      ? await queryRows<RowDataPacket[]>(
          `SELECT id, employee_code, full_name, phone FROM employees
           WHERE tenant_id = ? AND (full_name LIKE ? OR employee_code LIKE ?) LIMIT 5`,
          [tid, like, like]
        )
      : [];

  const leads = mods.includes('crm') && req.tenant!.permissions.includes('crm.view')
    ? await queryRows<RowDataPacket[]>(
        `SELECT id, company_name, contact_person, status FROM crm_leads
         WHERE tenant_id = ? AND (company_name LIKE ? OR contact_person LIKE ?) LIMIT 5`,
        [tid, like, like]
      )
    : [];

  const clients = mods.includes('crm') && req.tenant!.permissions.includes('crm.view')
    ? await queryRows<RowDataPacket[]>(
        `SELECT id, company_name, contact_person, gst_number FROM crm_clients
         WHERE tenant_id = ? AND (company_name LIKE ? OR contact_person LIKE ?) LIMIT 5`,
        [tid, like, like]
      )
    : [];

  res.json({ employees, leads, clients });
});

let meetingsTableReady = false;
async function ensureEmployeeMeetingsTable() {
  if (meetingsTableReady) return;
  await execSql(`
    CREATE TABLE IF NOT EXISTS employee_meetings (
      id BIGINT AUTO_INCREMENT PRIMARY KEY,
      tenant_id BIGINT NOT NULL,
      title VARCHAR(200) NOT NULL,
      meeting_date DATE NOT NULL,
      start_time VARCHAR(10) NOT NULL,
      end_time VARCHAR(10) NULL,
      meeting_link VARCHAR(500) NULL,
      description TEXT NULL,
      target_all BOOLEAN NOT NULL DEFAULT FALSE,
      attendee_user_ids JSON NULL,
      created_by BIGINT NOT NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      INDEX idx_emp_meetings (tenant_id, meeting_date)
    )
  `);
  meetingsTableReady = true;
}

router.get('/meetings', async (req: AuthenticatedRequest, res: Response) => {
  await ensureEmployeeMeetingsTable();
  const tid = req.tenant!.tenantId;
  const uid = req.user!.id;
  const rows = await queryRows<RowDataPacket[]>(
    `SELECT m.*, DATE_FORMAT(m.meeting_date, '%Y-%m-%d') AS meeting_date, u.full_name AS created_by_name
     FROM employee_meetings m
     LEFT JOIN users u ON u.id = m.created_by
     WHERE m.tenant_id = ?
     ORDER BY m.meeting_date ASC, m.start_time ASC`,
    [tid]
  );

  const visible = rows.filter((r) => {
    if (req.tenant!.dataScope === 'ALL' || Number(r.created_by) === uid || Boolean(r.target_all)) return true;
    try {
      const ids = Array.isArray(r.attendee_user_ids)
        ? r.attendee_user_ids.map(Number)
        : JSON.parse(String(r.attendee_user_ids || '[]')).map(Number);
      return ids.includes(uid);
    } catch {
      return false;
    }
  });
  res.json(visible);
});

router.post(
  '/meetings',
  requirePermission('people.manage', 'users.manage', 'attendance.approve'),
  async (req: AuthenticatedRequest, res: Response) => {
    await ensureEmployeeMeetingsTable();
    const tid = req.tenant!.tenantId;
    const schema = z.object({
      title: z.string().min(1).max(200),
      meetingDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      startTime: z.string().min(1).max(10),
      endTime: z.string().max(10).optional().nullable(),
      meetingLink: z.string().max(500).optional().nullable(),
      description: z.string().max(1000).optional().nullable(),
      targetAll: z.boolean().default(false),
      attendeeUserIds: z.array(z.number().int().positive()).default([]),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    const d = parsed.data;
    const result = await execSql(
      `INSERT INTO employee_meetings
       (tenant_id, title, meeting_date, start_time, end_time, meeting_link, description, target_all, attendee_user_ids, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        tid,
        d.title.trim(),
        d.meetingDate,
        d.startTime,
        d.endTime || null,
        d.meetingLink?.trim() || null,
        d.description?.trim() || null,
        d.targetAll,
        JSON.stringify(d.attendeeUserIds),
        req.user!.id,
      ]
    );

    let recipients = d.attendeeUserIds;
    if (d.targetAll) {
      const members = await queryRows<RowDataPacket[]>(
        `SELECT m.user_id FROM memberships m JOIN users u ON u.id = m.user_id
         WHERE m.tenant_id = ? AND m.account_status = 'ACTIVE' AND u.is_platform_admin = FALSE`,
        [tid]
      );
      recipients = members.map((m) => Number(m.user_id));
    }

    const timing = d.endTime ? `${d.startTime} - ${d.endTime}` : d.startTime;
    const linkPart = d.meetingLink?.trim() ? ` | Join: ${d.meetingLink.trim()}` : '';
    if (recipients.length > 0) {
      await notify(tid, recipients, {
        title: `Important Meeting: ${d.title.trim()}`,
        message: `${d.meetingDate} (${timing})${linkPart}`,
        type: 'INFO',
        about: 'employee_meeting',
        aboutId: result.insertId,
      });
    }

    res.status(201).json({ id: result.insertId });
  }
);

// ===================== LOGIN LIMITS & PENDING EMPLOYEE SIGNUPS =====================
router.get('/login-limits', async (req: AuthenticatedRequest, res: Response) => {
  const tid = req.tenant!.tenantId;
  const [tenantRow] = await queryRows<RowDataPacket[]>(
    `SELECT t.slug, t.max_users, t.max_managers, t.max_employees, t.max_kiosks,
            COALESCE(c.active_logins, 0) AS active_logins,
            COALESCE(c.manager_logins, 0) AS manager_logins,
            (SELECT COUNT(*) FROM employees e WHERE e.tenant_id = t.id AND e.employment_status NOT IN ('RESIGNED', 'TERMINATED')) AS active_employees
     FROM tenants t
     LEFT JOIN (${LOGIN_COUNTS_SQL}) c ON c.tenant_id = t.id
     WHERE t.id = ? LIMIT 1`,
    [tid]
  );
  res.json({
    companyCode: tenantRow?.slug || `PTS-${tid}`,
    maxLogins: tenantRow?.max_users ?? null,
    activeLogins: Number(tenantRow?.active_logins || 0),
    maxManagers: tenantRow?.max_managers ?? null,
    activeManagers: Number(tenantRow?.manager_logins || 0),
    maxEmployees: tenantRow?.max_employees ?? null,
    activeEmployees: Number(tenantRow?.active_employees || 0),
  });
});

let pendingProfileColsReady = false;
async function ensurePendingProfileCols() {
  if (pendingProfileColsReady) return;
  await execSql(`ALTER TABLE memberships MODIFY COLUMN account_status VARCHAR(30) NOT NULL DEFAULT 'ACTIVE'`).catch(() => {});
  await execSql(`ALTER TABLE employee_profiles ADD COLUMN IF NOT EXISTS current_address TEXT NULL`).catch(() => {});
  await execSql(`ALTER TABLE employee_profiles ADD COLUMN IF NOT EXISTS emergency_contact_name VARCHAR(150) NULL`).catch(() => {});
  await execSql(`ALTER TABLE employee_profiles ADD COLUMN IF NOT EXISTS emergency_contact_phone VARCHAR(40) NULL`).catch(() => {});
  await execSql(`ALTER TABLE employee_profiles ADD COLUMN IF NOT EXISTS id_proof_type VARCHAR(60) NULL`).catch(() => {});
  await execSql(`ALTER TABLE employee_profiles ADD COLUMN IF NOT EXISTS id_proof_number VARCHAR(120) NULL`).catch(() => {});
  await execSql(`ALTER TABLE employee_profiles ADD COLUMN IF NOT EXISTS kyc_document_url TEXT NULL`).catch(() => {});
  pendingProfileColsReady = true;
}

router.get(
  '/pending-signups',
  requirePermission('core.manage', 'people.manage'),
  async (req: AuthenticatedRequest, res: Response) => {
    await ensurePendingProfileCols();
    const tid = req.tenant!.tenantId;
    const rows = await queryRows<RowDataPacket[]>(
      `SELECT m.user_id AS membership_id, m.user_id, e.id AS employee_id, m.account_status,
              u.created_at,
              u.full_name, u.email, u.phone,
              e.employee_code, e.joining_date,
              p.profile_photo, p.current_address, p.emergency_contact_name, p.emergency_contact_phone,
              p.id_proof_type, p.id_proof_number
       FROM memberships m
       JOIN users u ON u.id = m.user_id
       LEFT JOIN employees e ON e.tenant_id = m.tenant_id AND e.user_id = m.user_id
       LEFT JOIN employee_profiles p ON p.employee_id = e.id
       WHERE m.tenant_id = ? AND m.account_status IN ('PENDING', 'HOLD')
       ORDER BY u.id DESC`,
      [tid]
    );
    res.json(
      rows.map((r) => ({
        ...r,
        profile_photo: signedFileUrl(r.profile_photo),
      }))
    );
  }
);

router.post(
  '/pending-signups/:membershipId/approve',
  requirePermission('core.manage', 'people.manage'),
  async (req: AuthenticatedRequest, res: Response) => {
    await ensurePendingProfileCols();
    const tid = req.tenant!.tenantId;
    const membershipId = Number(req.params.membershipId);
    const [mem] = await queryRows<RowDataPacket[]>(
      `SELECT m.user_id, e.id AS employee_id, m.role_id
       FROM memberships m
       LEFT JOIN employees e ON e.tenant_id = m.tenant_id AND e.user_id = m.user_id
       WHERE m.tenant_id = ? AND m.user_id = ? AND m.account_status IN ('PENDING', 'HOLD')
       LIMIT 1`,
      [tid, membershipId]
    );
    if (!mem) {
      res.status(404).json({ error: 'Pending signup not found' });
      return;
    }

    await withTransaction((conn) =>
      withLoginLimits(conn, tid, async () => {
        await conn.execute(`UPDATE memberships SET account_status = 'ACTIVE' WHERE tenant_id = ? AND user_id = ?`, [
          tid,
          membershipId,
        ]);
        if (mem.employee_id) {
          await conn.execute(
            `UPDATE employees SET employment_status = 'ACTIVE' WHERE tenant_id = ? AND id = ?`,
            [tid, mem.employee_id]
          );
        }
      })
    );

    await notify(tid, [Number(mem.user_id)], {
      title: 'Account Approved',
      message: 'Your employee account has been approved by your company Admin. You can now sign in.',
      type: 'SUCCESS',
      about: 'login',
      aboutId: membershipId,
    });

    res.json({ ok: true });
  }
);

router.post(
  '/pending-signups/:membershipId/hold',
  requirePermission('core.manage', 'people.manage'),
  async (req: AuthenticatedRequest, res: Response) => {
    await ensurePendingProfileCols();
    const tid = req.tenant!.tenantId;
    const membershipId = Number(req.params.membershipId);
    const [mem] = await queryRows<RowDataPacket[]>(
      `SELECT user_id FROM memberships WHERE tenant_id = ? AND user_id = ? AND account_status IN ('PENDING', 'HOLD') LIMIT 1`,
      [tid, membershipId]
    );
    if (!mem) {
      res.status(404).json({ error: 'Pending signup not found' });
      return;
    }
    await execSql(`UPDATE memberships SET account_status = 'HOLD' WHERE tenant_id = ? AND user_id = ?`, [
      tid,
      membershipId,
    ]);
    res.json({ ok: true });
  }
);

router.post(
  '/pending-signups/:membershipId/reject',
  requirePermission('core.manage', 'people.manage'),
  async (req: AuthenticatedRequest, res: Response) => {
    await ensurePendingProfileCols();
    const tid = req.tenant!.tenantId;
    const membershipId = Number(req.params.membershipId);
    const [mem] = await queryRows<RowDataPacket[]>(
      `SELECT m.user_id, e.id AS employee_id
       FROM memberships m
       LEFT JOIN employees e ON e.tenant_id = m.tenant_id AND e.user_id = m.user_id
       WHERE m.tenant_id = ? AND m.user_id = ? AND m.account_status IN ('PENDING', 'HOLD')
       LIMIT 1`,
      [tid, membershipId]
    );
    if (!mem) {
      res.status(404).json({ error: 'Pending signup not found' });
      return;
    }
    await execSql(`UPDATE memberships SET account_status = 'REJECTED' WHERE tenant_id = ? AND user_id = ?`, [
      tid,
      membershipId,
    ]);
    if (mem.employee_id) {
      await execSql(`UPDATE employees SET employment_status = 'TERMINATED' WHERE tenant_id = ? AND id = ?`, [
        tid,
        mem.employee_id,
      ]);
    }
    res.json({ ok: true });
  }
);

export default router;
