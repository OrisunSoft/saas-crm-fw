import fs from 'fs/promises';
import { NextFunction, Response } from 'express';
import { PoolConnection, RowDataPacket } from 'mysql2/promise';
import { execSql, queryRows } from '../config/db.js';
import { AuthenticatedRequest } from '../types/auth.js';

/** Thrown when a change would go over the client's plan. Sent to the user as a 400. */
export class LimitError extends Error {}

// Everyday staff permissions. A role with any other permission is a manager role.
const STAFF_PERMISSIONS = [
  'attendance.punch',
  'attendance.view',
  'leave.apply',
  'people.view',
  'employee.view',
  'crm.view',
  'crm.manage',
  'crm.billing',
  'chat.use',
];

/**
 * SQL test on memberships `m`: sees other people's data, or can approve or configure.
 * A login that can only run the kiosk is a tablet at the door, not a manager.
 */
export const IS_MANAGER = `EXISTS (
  SELECT 1 FROM role_permissions rp
  WHERE rp.role_id = m.role_id
    AND rp.permission_code <> 'attendance.kiosk'
    AND (m.data_scope <> 'SELF'
      OR rp.permission_code NOT IN (${STAFF_PERMISSIONS.map((p) => `'${p}'`).join(', ')}))
)`;

/** Kiosk-only tablet login (not a manager). */
export const IS_KIOSK = `(
  EXISTS (
    SELECT 1 FROM role_permissions rp
    WHERE rp.role_id = m.role_id AND rp.permission_code = 'attendance.kiosk'
  ) AND NOT (${IS_MANAGER})
)`;

let tenantLimitColsReady = false;
export async function ensureTenantLimitCols(): Promise<void> {
  if (tenantLimitColsReady) return;
  await execSql(`ALTER TABLE tenants ADD COLUMN IF NOT EXISTS max_employees INT NULL`).catch(() => {});
  await execSql(`ALTER TABLE tenants ADD COLUMN IF NOT EXISTS max_kiosks INT NULL`).catch(() => {});
  await execSql(`ALTER TABLE tenants ADD COLUMN IF NOT EXISTS allow_live_tracking TINYINT(1) NOT NULL DEFAULT 1`).catch(() => {});
  await execSql(`ALTER TABLE tenants ADD COLUMN IF NOT EXISTS allow_face_kiosk TINYINT(1) NOT NULL DEFAULT 1`).catch(() => {});
  await execSql(`ALTER TABLE tenants ADD COLUMN IF NOT EXISTS allow_ai_chatbot TINYINT(1) NOT NULL DEFAULT 1`).catch(() => {});
  await execSql(`ALTER TABLE tenants ADD COLUMN IF NOT EXISTS allow_crm_mail TINYINT(1) NOT NULL DEFAULT 1`).catch(() => {});
  await execSql(`ALTER TABLE tenants ADD COLUMN IF NOT EXISTS allow_automations TINYINT(1) NOT NULL DEFAULT 1`).catch(() => {});
  await execSql(`ALTER TABLE tenants ADD COLUMN IF NOT EXISTS allow_recycle_bin TINYINT(1) NOT NULL DEFAULT 1`).catch(() => {});
  await execSql(`ALTER TABLE tenants ADD COLUMN IF NOT EXISTS allow_website_lead_api TINYINT(1) NOT NULL DEFAULT 1`).catch(() => {});
  await execSql(`ALTER TABLE tenants ADD COLUMN IF NOT EXISTS allow_employee_signup TINYINT(1) NOT NULL DEFAULT 1`).catch(() => {});
  tenantLimitColsReady = true;
}

/** Login counts per client. Platform admins never use up a client's logins. */
export const LOGIN_COUNTS_SQL = `
  SELECT m.tenant_id,
         COUNT(*) AS total_logins,
         COALESCE(SUM(m.account_status = 'ACTIVE'), 0) AS active_logins,
         COALESCE(SUM(m.account_status = 'ACTIVE' AND ${IS_MANAGER}), 0) AS manager_logins,
         COALESCE(SUM(m.account_status = 'ACTIVE' AND ${IS_KIOSK}), 0) AS kiosk_logins
  FROM memberships m
  JOIN users u ON u.id = m.user_id AND u.is_platform_admin = FALSE
  GROUP BY m.tenant_id`;

/** Uploaded file bytes per client. */
export const FILE_BYTES_SQL = `
  SELECT tenant_id, SUM(file_size) AS file_bytes
  FROM (
    SELECT tenant_id, file_size FROM employee_documents
    UNION ALL
    SELECT tenant_id, file_size FROM crm_documents
    UNION ALL
    SELECT tenant_id, profile_photo_size FROM employee_profiles
    UNION ALL
    SELECT tenant_id, logo_size FROM business_settings
  ) files
  GROUP BY tenant_id`;

async function countLogins(conn: PoolConnection, tenantId: number) {
  const [rows] = await conn.query<RowDataPacket[]>(
    `SELECT * FROM (${LOGIN_COUNTS_SQL}) c WHERE c.tenant_id = ?`,
    [tenantId]
  );
  const logins = Number(rows[0]?.active_logins ?? 0);
  const managers = Number(rows[0]?.manager_logins ?? 0);
  const kiosks = Number(rows[0]?.kiosk_logins ?? 0);
  return {
    logins,
    managers,
    kiosks,
    employees: Math.max(0, logins - managers - kiosks),
  };
}

/**
 * Runs a login or role change, then checks the plan limits. Call it inside a transaction,
 * so the thrown error undoes the change. Changes that free up logins are always allowed.
 */
export async function withLoginLimits<T>(
  conn: PoolConnection,
  tenantId: number,
  change: () => Promise<T>
): Promise<T> {
  await ensureTenantLimitCols();
  // The row lock stops two changes at once from both taking the last login.
  const [tenants] = await conn.query<RowDataPacket[]>(
    `SELECT max_users, max_managers, max_employees, max_kiosks FROM tenants WHERE id = ? FOR UPDATE`,
    [tenantId]
  );
  const {
    max_users: maxUsers,
    max_managers: maxManagers,
    max_employees: maxEmployees,
    max_kiosks: maxKiosks,
  } = tenants[0];

  const before = await countLogins(conn, tenantId);
  const result = await change();
  const after = await countLogins(conn, tenantId);

  if (after.logins > before.logins && after.logins > maxUsers) {
    throw new LimitError(`Your plan allows ${maxUsers} active logins`);
  }
  if (after.managers > before.managers && after.managers > maxManagers) {
    throw new LimitError(`Your plan allows ${maxManagers} manager logins`);
  }
  if (maxEmployees !== null && maxEmployees !== undefined && after.employees > before.employees && after.employees > Number(maxEmployees)) {
    throw new LimitError(`Your plan allows ${maxEmployees} employee logins`);
  }
  if (maxKiosks !== null && maxKiosks !== undefined && after.kiosks > before.kiosks && after.kiosks > Number(maxKiosks)) {
    throw new LimitError(`Your plan allows ${maxKiosks} kiosk logins`);
  }
  return result;
}

/** Use after multer. Deletes the new file if it would go over the client's storage. */
export async function enforceStorageLimit(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  if (!req.file) return next();

  // shortcut: uploads at the same moment can slightly pass the limit, lock the tenant if it matters
  const [row] = await queryRows<RowDataPacket[]>(
    `SELECT t.storage_limit_mb, COALESCE(f.file_bytes, 0) AS file_bytes
     FROM tenants t
     LEFT JOIN (${FILE_BYTES_SQL}) f ON f.tenant_id = t.id
     WHERE t.id = ?`,
    [req.tenant!.tenantId]
  );
  const limitBytes = Number(row.storage_limit_mb) * 1024 * 1024;
  if (Number(row.file_bytes) + req.file.size <= limitBytes) return next();

  await fs.unlink(req.file.path);
  res.status(413).json({ error: `Your plan's ${row.storage_limit_mb} MB storage is full` });
}

type TableGroup = 'attendance' | 'employee' | 'crm' | 'workspace';

function tableGroup(name: string): TableGroup {
  if (/attendance|leave|holiday|geofence|device|face|shift/.test(name)) return 'attendance';
  if (/employee|salar|payslip|payroll/.test(name)) return 'employee';
  if (name.startsWith('crm_')) return 'crm';
  return 'workspace';
}

/**
 * Each client's records, and its share of the database size on disk.
 * All clients share one database, so the size is an estimate based on row counts.
 */
export async function getDatabaseUsage() {
  // shortcut: counts every table on each call, save a daily total once clients have millions of rows
  const tables = await queryRows<RowDataPacket[]>(
    `SELECT t.TABLE_NAME AS name, t.DATA_LENGTH + t.INDEX_LENGTH AS bytes
     FROM information_schema.TABLES t
     JOIN information_schema.COLUMNS c
       ON c.TABLE_SCHEMA = t.TABLE_SCHEMA AND c.TABLE_NAME = t.TABLE_NAME
     WHERE t.TABLE_SCHEMA = DATABASE() AND c.COLUMN_NAME = 'tenant_id'`
  );
  const usage = new Map<
    number,
    { records: number; bytes: number; groups: Record<TableGroup, number> }
  >();

  for (const table of tables) {
    const counts = await queryRows<RowDataPacket[]>(
      `SELECT tenant_id, COUNT(*) AS records FROM ?? WHERE tenant_id IS NOT NULL GROUP BY tenant_id`,
      [table.name]
    );
    const tableRecords = counts.reduce((sum, c) => sum + Number(c.records), 0);
    for (const c of counts) {
      const total = usage.get(Number(c.tenant_id)) ?? {
        records: 0,
        bytes: 0,
        groups: { attendance: 0, employee: 0, crm: 0, workspace: 0 },
      };
      const bytes = (Number(table.bytes) * Number(c.records)) / tableRecords;
      total.records += Number(c.records);
      total.bytes += bytes;
      total.groups[tableGroup(table.name)] += bytes;
      usage.set(Number(c.tenant_id), total);
    }
  }
  return usage;
}
