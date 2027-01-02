import { Router, Response } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { PoolConnection, RowDataPacket, ResultSetHeader } from 'mysql2/promise';
import { execSql, queryRows, withTransaction } from '../config/db.js';
import { env } from '../config/env.js';
import { requireAuth, requirePlatformAdmin } from '../middleware/auth.js';
import { AuthenticatedRequest } from '../types/auth.js';
import { changedFields, recordAudit } from '../utils/audit.js';
import { decryptValue, encryptValue } from '../utils/crypto.js';
import { FILE_BYTES_SQL, LOGIN_COUNTS_SQL, ensureTenantLimitCols, getDatabaseUsage } from '../utils/limits.js';
import { notify, ownersOf } from '../utils/notify.js';
import { setPassword } from '../utils/password.js';
import { clearTries, tooManyTries } from '../utils/rateLimit.js';
import { createTenant } from '../utils/tenants.js';
import { ensureUserTenantIsolation } from '../utils/tenantUsers.js';
import { endOfLocalDay, getLocalBusinessDate, toMySqlUtcDatetime } from '../utils/time.js';

const router = Router();
router.use(requireAuth, requirePlatformAdmin);

const moduleSchema = z.object({
  moduleCode: z.enum(['attendance', 'employee', 'crm']),
  isEnabled: z.boolean(),
  /** Last paid day in the client's timezone. Null means no end date. */
  expiresOn: z.string().date().nullable(),
});

const limitsSchema = z.object({
  maxUsers: z.number().int().min(1).max(100000),
  maxManagers: z.number().int().min(1).max(100000),
  maxEmployees: z.number().int().min(0).max(100000).nullable().optional(),
  maxKiosks: z.number().int().min(0).max(100000).nullable().optional(),
  storageLimitMb: z.number().int().min(1).max(10_000_000),
  allowLiveTracking: z.boolean().optional().default(true),
  allowFaceKiosk: z.boolean().optional().default(true),
  allowAiChatbot: z.boolean().optional().default(true),
  allowCrmMail: z.boolean().optional().default(true),
  allowAutomations: z.boolean().optional().default(true),
  allowRecycleBin: z.boolean().optional().default(true),
  allowWebsiteLeadApi: z.boolean().optional().default(true),
  allowEmployeeSignup: z.boolean().optional().default(true),
});

const timezoneSchema = z.string().refine(
  (tz) => {
    try {
      return Boolean(new Intl.DateTimeFormat('en', { timeZone: tz }));
    } catch {
      return false;
    }
  },
  { message: 'Unknown timezone' }
);

/** Asks for the Super Admin's own password again. Answers the request itself when it is wrong. */
async function confirmOwnPassword(req: AuthenticatedRequest, res: Response, password: string) {
  const userId = req.user!.id;
  const key = `confirm:${userId}`;
  if (tooManyTries(key, 10)) {
    res.status(429).json({ error: 'Too many tries. Please wait 15 minutes and try again.' });
    return false;
  }
  const [me] = await queryRows<RowDataPacket[]>(`SELECT password_hash FROM users WHERE id = ?`, [
    userId,
  ]);
  if (await bcrypt.compare(password, me.password_hash)) {
    clearTries(key);
    return true;
  }
  await recordAudit({
    tenantId: null,
    userId,
    moduleCode: 'core',
    action: 'PASSWORD_CHECK_FAILED',
    entityType: 'users',
    entityId: userId,
    req,
  });
  // Not a 401: the web app would take that for an ended session and send the request again.
  res.status(403).json({ error: 'Your Super Admin password is not right' });
  return false;
}

async function saveModules(
  conn: PoolConnection,
  tenantId: number,
  timezone: string,
  modules: z.infer<typeof moduleSchema>[],
  adminId: number
) {
  for (const m of modules) {
    const expiresAt = m.expiresOn ? toMySqlUtcDatetime(endOfLocalDay(m.expiresOn, timezone)) : null;
    await conn.execute(
      `INSERT INTO tenant_modules (tenant_id, module_code, is_enabled, expires_at, assigned_by)
       VALUES (?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE
         is_enabled = VALUES(is_enabled),
         expires_at = VALUES(expires_at),
         assigned_by = VALUES(assigned_by)`,
      [tenantId, m.moduleCode, m.isEnabled, expiresAt, adminId]
    );
  }
}

router.get('/tenants', async (_req: AuthenticatedRequest, res: Response) => {
  await ensureTenantLimitCols();
  const [tenants, modules, databaseUsage] = await Promise.all([
    queryRows<RowDataPacket[]>(
      `SELECT t.*,
              COALESCE(c.total_logins, 0) AS total_logins,
              COALESCE(c.active_logins, 0) AS active_logins,
              COALESCE(c.manager_logins, 0) AS manager_logins,
              COALESCE(c.kiosk_logins, 0) AS kiosk_logins,
              GREATEST(0, COALESCE(c.active_logins, 0) - COALESCE(c.manager_logins, 0) - COALESCE(c.kiosk_logins, 0)) AS employee_logins,
              COALESCE(f.file_bytes, 0) AS file_bytes
       FROM tenants t
       LEFT JOIN (${LOGIN_COUNTS_SQL}) c ON c.tenant_id = t.id
       LEFT JOIN (${FILE_BYTES_SQL}) f ON f.tenant_id = t.id
       ORDER BY t.created_at DESC, t.id DESC`
    ),
    queryRows<RowDataPacket[]>(
      `SELECT tenant_id, module_code, is_enabled, expires_at
       FROM tenant_modules WHERE module_code <> 'core'`
    ),
    getDatabaseUsage(),
  ]);

  res.json(
    tenants.map((t) => ({
      ...t,
      database: databaseUsage.get(Number(t.id)) ?? {
        records: 0,
        bytes: 0,
        groups: { attendance: 0, employee: 0, crm: 0, workspace: 0 },
      },
      modules: modules
        .filter((m) => m.tenant_id === t.id)
        .map((m) => ({
          module_code: m.module_code,
          is_enabled: Boolean(m.is_enabled),
          expires_on: m.expires_at ? getLocalBusinessDate(m.expires_at, t.timezone) : null,
          is_expired: Boolean(m.expires_at) && m.expires_at.getTime() <= Date.now(),
        })),
    }))
  );
});

router.post('/tenants', async (req: AuthenticatedRequest, res: Response) => {
  const schema = limitsSchema.extend({
    businessName: z.string().min(2).max(200),
    slug: z.string().min(2).max(80).regex(/^[a-z0-9-]+$/),
    status: z.enum(['TRIAL', 'ACTIVE']),
    timezone: timezoneSchema.default('Asia/Kolkata'),
    modules: z.array(moduleSchema).refine((list) => list.some((m) => m.isEnabled), {
      message: 'Choose at least one module',
    }),
    owner: z.object({
      fullName: z.string().min(2).max(150),
      email: z.string().email(),
      password: z.string().min(8),
    }),
  });

  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.flatten() });
    return;
  }

  await ensureUserTenantIsolation();
  const { owner, ...data } = parsed.data;
  const ownerEmail = owner.email.toLowerCase().trim();

  const [slugTaken] = await queryRows<RowDataPacket[]>(`SELECT id FROM tenants WHERE slug = ?`, [
    data.slug,
  ]);
  if (slugTaken) {
    res.status(409).json({ error: 'This short name is already used' });
    return;
  }
  const [platformAdminConflict] = await queryRows<RowDataPacket[]>(
    `SELECT id FROM users WHERE email = ? AND is_platform_admin = TRUE LIMIT 1`,
    [ownerEmail]
  );
  if (platformAdminConflict) {
    res.status(400).json({ error: 'A Super Admin email cannot be used as a client owner' });
    return;
  }
  const passwordHash = await bcrypt.hash(owner.password, 10);

  const tenantId = await withTransaction(async (conn) => {
    const { tenantId: tid, roles } = await createTenant(conn, data, req.user!.id);
    await saveModules(conn, tid, data.timezone, data.modules, req.user!.id);

    const [uRes] = await conn.execute<ResultSetHeader>(
      `INSERT INTO users (tenant_id, full_name, email, password_hash) VALUES (?, ?, ?, ?)`,
      [tid, owner.fullName, ownerEmail, passwordHash]
    );
    const ownerId = uRes.insertId;
    await conn.execute(
      `INSERT INTO memberships (tenant_id, user_id, role_id, data_scope, account_status)
       VALUES (?, ?, ?, 'ALL', 'ACTIVE')`,
      [tid, ownerId, roles.Admin]
    );

    return tid;
  });

  await recordAudit({
    tenantId,
    userId: req.user!.id,
    moduleCode: 'core',
    action: 'TENANT_CREATE',
    entityType: 'tenants',
    entityId: tenantId,
    newValues: { ...data, ownerEmail },
    req,
  });

  res.status(201).json({ id: tenantId, ownerExisted: false });
});

/** A client's plan in plain words, for the log. */
async function getPlan(tenantId: number): Promise<Record<string, string> | null> {
  const [tenant] = await queryRows<RowDataPacket[]>(
    `SELECT status, timezone, max_users AS maxLogins, max_managers AS maxManagers,
            storage_limit_mb AS storageMb
     FROM tenants WHERE id = ?`,
    [tenantId]
  );
  if (!tenant) return null;
  const modules = await queryRows<RowDataPacket[]>(
    `SELECT module_code, is_enabled, expires_at FROM tenant_modules
     WHERE tenant_id = ? AND module_code <> 'core'`,
    [tenantId]
  );
  for (const m of modules) {
    const until = m.expires_at && getLocalBusinessDate(m.expires_at, tenant.timezone);
    tenant[m.module_code] = !m.is_enabled ? 'Off' : until ? `On until ${until}` : 'On';
  }
  return tenant as Record<string, string>;
}

async function auditPlan(
  req: AuthenticatedRequest,
  tenantId: number,
  before: Record<string, string>
) {
  const changes = changedFields(before, (await getPlan(tenantId))!);
  const isStopped = (status?: unknown) => status === 'SUSPENDED' || status === 'CLOSED';
  const { status } = changes.newValues;
  const action = !status || isStopped(status) === isStopped(before.status)
    ? 'TENANT_PLAN_UPDATE'
    : isStopped(status)
      ? 'SERVICE_STOPPED'
      : 'SERVICE_STARTED';

  await recordAudit({
    tenantId,
    userId: req.user!.id,
    moduleCode: 'core',
    action,
    entityType: 'tenants',
    entityId: tenantId,
    ...changes,
    req,
  });
}

/** Saves the whole plan of a client: status, limits and modules. */
router.put('/tenants/:id/plan', async (req: AuthenticatedRequest, res: Response) => {
  const tenantId = Number(req.params.id);
  const schema = limitsSchema.extend({
    status: z.enum(['TRIAL', 'ACTIVE', 'SUSPENDED', 'CLOSED']),
    modules: z.array(moduleSchema),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.flatten() });
    return;
  }

  const before = await getPlan(tenantId);
  if (!before) {
    res.status(404).json({ error: 'Client not found' });
    return;
  }

  const d = parsed.data;
  await ensureTenantLimitCols();
  await withTransaction(async (conn) => {
    await conn.execute(
      `UPDATE tenants
       SET status = ?, max_users = ?, max_managers = ?, max_employees = ?, max_kiosks = ?, storage_limit_mb = ?,
           allow_live_tracking = ?, allow_face_kiosk = ?, allow_ai_chatbot = ?, allow_crm_mail = ?,
           allow_automations = ?, allow_recycle_bin = ?, allow_website_lead_api = ?, allow_employee_signup = ?
       WHERE id = ?`,
      [
        d.status,
        d.maxUsers,
        d.maxManagers,
        d.maxEmployees ?? null,
        d.maxKiosks ?? null,
        d.storageLimitMb,
        d.allowLiveTracking,
        d.allowFaceKiosk,
        d.allowAiChatbot,
        d.allowCrmMail,
        d.allowAutomations,
        d.allowRecycleBin,
        d.allowWebsiteLeadApi,
        d.allowEmployeeSignup,
        tenantId,
      ]
    );
    await saveModules(conn, tenantId, before.timezone, d.modules, req.user!.id);
  });

  await auditPlan(req, tenantId, before);
  await notify(tenantId, ownersOf(tenantId), {
    title: 'Plan changed',
    message: 'The platform administrator changed your plan. Sign in again to see new modules.',
    about: 'plan',
  });
  res.json({ ok: true });
});

/** Quickly expands or sets a client's file storage limit (in MB). */
router.patch('/tenants/:id/storage', async (req: AuthenticatedRequest, res: Response) => {
  const tenantId = Number(req.params.id);
  const parsed = z
    .object({
      addMb: z.number().int().min(1).max(1_000_000).optional(),
      storageLimitMb: z.number().int().min(1).max(10_000_000).optional(),
    })
    .refine((d) => d.addMb !== undefined || d.storageLimitMb !== undefined, {
      message: 'Provide addMb or storageLimitMb',
    })
    .safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.flatten() });
    return;
  }

  const before = await getPlan(tenantId);
  if (!before) {
    res.status(404).json({ error: 'Client not found' });
    return;
  }

  const nextLimitMb =
    parsed.data.storageLimitMb !== undefined
      ? parsed.data.storageLimitMb
      : Number(before.storage_limit_mb || 0) + Number(parsed.data.addMb || 0);

  await execSql(`UPDATE tenants SET storage_limit_mb = ? WHERE id = ?`, [nextLimitMb, tenantId]);
  await auditPlan(req, tenantId, before);
  await notify(tenantId, ownersOf(tenantId), {
    title: 'Storage updated',
    message: 'Your workspace file storage limit was updated by the platform administrator.',
    about: 'plan',
  });
  res.json({ ok: true, storageLimitMb: nextLimitMb });
});
/** Stops or starts all services of a client. Their data stays as it is. */
router.post('/tenants/:id/service', async (req: AuthenticatedRequest, res: Response) => {
  const tenantId = Number(req.params.id);
  const parsed = z.object({ running: z.boolean() }).safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.flatten() });
    return;
  }
  const before = await getPlan(tenantId);
  if (!before) {
    res.status(404).json({ error: 'Client not found' });
    return;
  }

  let status = 'SUSPENDED';
  if (parsed.data.running) {
    // A client that was on trial goes back to trial.
    const [stop] = await queryRows<RowDataPacket[]>(
      `SELECT old_values FROM audit_logs
       WHERE tenant_id = ? AND action = 'SERVICE_STOPPED' ORDER BY id DESC LIMIT 1`,
      [tenantId]
    );
    status = stop?.old_values?.status === 'TRIAL' ? 'TRIAL' : 'ACTIVE';
  }
  await execSql(`UPDATE tenants SET status = ? WHERE id = ?`, [status, tenantId]);
  await auditPlan(req, tenantId, before);
  res.json({ status });
});

router.get('/tenants/:id/logins', async (req: AuthenticatedRequest, res: Response) => {
  const rows = await queryRows<RowDataPacket[]>(
    `SELECT u.id, u.full_name, u.email, u.last_login_at, r.role_name, m.account_status,
            (SELECT COUNT(*) FROM memberships x WHERE x.user_id = u.id) AS client_count
     FROM memberships m
     JOIN users u ON u.id = m.user_id AND u.is_platform_admin = FALSE
     JOIN roles r ON r.id = m.role_id
     WHERE m.tenant_id = ?
     ORDER BY r.is_system DESC, u.full_name`,
    [Number(req.params.id)]
  );
  res.json(rows);
});

router.post('/tenants/:id/logins/:userId/password', async (req: AuthenticatedRequest, res: Response) => {
  const tenantId = Number(req.params.id);
  const userId = Number(req.params.userId);
  const parsed = z
    .object({ password: z.string().min(8).max(72), adminPassword: z.string().min(1) })
    .safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.flatten() });
    return;
  }
  if (!(await confirmOwnPassword(req, res, parsed.data.adminPassword))) return;

  const [login] = await queryRows<RowDataPacket[]>(
    `SELECT u.email FROM memberships m
     JOIN users u ON u.id = m.user_id AND u.is_platform_admin = FALSE
     WHERE m.tenant_id = ? AND m.user_id = ?`,
    [tenantId, userId]
  );
  if (!login) {
    res.status(404).json({ error: 'This client has no such login' });
    return;
  }

  await setPassword(userId, parsed.data.password);
  await recordAudit({
    tenantId,
    userId: req.user!.id,
    moduleCode: 'core',
    action: 'PASSWORD_CHANGED_BY_ADMIN',
    entityType: 'users',
    entityId: userId,
    newValues: { login: login.email, password: 'changed' },
    req,
  });
  await notify(tenantId, [userId], {
    title: 'Password changed',
    message: 'The platform administrator changed your password.',
    type: 'WARNING',
    about: 'login',
  });
  res.json({ ok: true });
});

/** The Super Admin's own password. Signs them out on every device, this one too. */
router.post('/password', async (req: AuthenticatedRequest, res: Response) => {
  const parsed = z
    .object({ currentPassword: z.string().min(1), newPassword: z.string().min(12).max(72) })
    .safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'The new password must have 12 to 72 characters' });
    return;
  }
  const { currentPassword, newPassword } = parsed.data;
  if (!(await confirmOwnPassword(req, res, currentPassword))) return;
  if (newPassword === currentPassword) {
    res.status(400).json({ error: 'Choose a password that is different from the old one' });
    return;
  }

  await setPassword(req.user!.id, newPassword);
  await recordAudit({
    tenantId: null,
    userId: req.user!.id,
    moduleCode: 'core',
    action: 'OWN_PASSWORD_CHANGED',
    entityType: 'users',
    entityId: req.user!.id,
    newValues: { password: 'changed' },
    req,
  });
  res.json({ ok: true });
});

/** Read and write requests per client for each of the last 14 days. */
router.get('/usage', async (_req: AuthenticatedRequest, res: Response) => {
  const rows = await queryRows<RowDataPacket[]>(
    `SELECT tenant_id, DATE_FORMAT(usage_date, '%Y-%m-%d') AS date,
            read_count AS \`reads\`, write_count AS writes, last_used_at
     FROM tenant_usage
     WHERE usage_date > UTC_DATE() - INTERVAL 14 DAY
     ORDER BY usage_date`
  );
  res.json(rows);
});

/** Real-time MariaDB read/write query counters, active threads, and live client signal events. */
router.get('/telemetry', async (_req: AuthenticatedRequest, res: Response) => {
  const [statusRows, todayUsage, recentEvents] = await Promise.all([
    queryRows<RowDataPacket[]>(
      `SHOW GLOBAL STATUS WHERE Variable_name IN (
        'Questions', 'Com_select', 'Com_insert', 'Com_update', 'Com_delete',
        'Threads_connected', 'Threads_running', 'Uptime', 'Bytes_received', 'Bytes_sent'
      )`
    ),
    queryRows<RowDataPacket[]>(
      `SELECT tenant_id, read_count AS \`reads\`, write_count AS writes, last_used_at
       FROM tenant_usage
       WHERE usage_date = UTC_DATE()`
    ),
    queryRows<RowDataPacket[]>(
      `SELECT a.id, a.tenant_id, t.business_name, a.module_code, a.action, a.entity_type, a.created_at
       FROM audit_logs a
       LEFT JOIN tenants t ON t.id = a.tenant_id
       ORDER BY a.id DESC
       LIMIT 10`
    ),
  ]);

  const dbStatus: Record<string, number> = {};
  for (const r of statusRows) {
    dbStatus[String(r.Variable_name)] = Number(r.Value || 0);
  }

  const readQueries = dbStatus.Com_select || 0;
  const writeQueries =
    (dbStatus.Com_insert || 0) + (dbStatus.Com_update || 0) + (dbStatus.Com_delete || 0);

  res.json({
    timestamp: new Date().toISOString(),
    database: {
      questions: dbStatus.Questions || 0,
      readQueries,
      writeQueries,
      threadsConnected: dbStatus.Threads_connected || 0,
      threadsRunning: dbStatus.Threads_running || 0,
      uptimeSeconds: dbStatus.Uptime || 0,
      bytesReceived: dbStatus.Bytes_received || 0,
      bytesSent: dbStatus.Bytes_sent || 0,
    },
    todayUsage: todayUsage.map((u) => ({
      tenant_id: Number(u.tenant_id),
      reads: Number(u.reads || 0),
      writes: Number(u.writes || 0),
      last_used_at: u.last_used_at,
    })),
    recentEvents,
  });
});
/**
 * Logs of the Super Admins or of the clients, for a query that joins users as `u`.
 * An unknown email has no user. It belongs with the clients.
 */
const whoFilter = (who: unknown) =>
  who === 'admin'
    ? 'u.is_platform_admin = TRUE'
    : who === 'client'
      ? 'COALESCE(u.is_platform_admin, FALSE) = FALSE'
      : 'TRUE';

router.get('/audit-logs', async (req: AuthenticatedRequest, res: Response) => {
  const q = String(req.query.q || '').trim();
  const tenantId = req.query.tenantId ? Number(req.query.tenantId) : null;
  const limit = Math.min(Number(req.query.limit || 100), 500);

  const conditions: string[] = [whoFilter(req.query.who)];
  const params: unknown[] = [];

  if (tenantId) {
    conditions.push('a.tenant_id = ?');
    params.push(tenantId);
  }
  if (q) {
    conditions.push('(a.action LIKE ? OR a.entity_type LIKE ? OR u.email LIKE ?)');
    params.push(`%${q}%`, `%${q}%`, `%${q}%`);
  }
  params.push(limit);

  const rows = await queryRows<RowDataPacket[]>(
    `SELECT a.*, u.full_name, u.email, t.business_name
     FROM audit_logs a
     LEFT JOIN users u ON u.id = a.user_id
     LEFT JOIN tenants t ON t.id = a.tenant_id
     WHERE ${conditions.join(' AND ')}
     ORDER BY a.id DESC
     LIMIT ?`,
    params
  );

  res.json(rows);
});

router.get('/login-logs', async (req: AuthenticatedRequest, res: Response) => {
  const q = String(req.query.q || '').trim();
  const status = String(req.query.status || '').trim();
  const limit = Math.min(Number(req.query.limit || 100), 500);

  const conditions: string[] = [whoFilter(req.query.who)];
  const params: unknown[] = [];

  if (q) {
    conditions.push('(l.email_attempted LIKE ? OR l.ip_address LIKE ?)');
    params.push(`%${q}%`, `%${q}%`);
  }
  if (status === 'SUCCESS' || status === 'FAILED') {
    conditions.push('l.login_status = ?');
    params.push(status);
  }
  if (req.query.tenantId) {
    conditions.push('l.user_id IN (SELECT user_id FROM memberships WHERE tenant_id = ?)');
    params.push(Number(req.query.tenantId));
  }
  params.push(limit);

  const rows = await queryRows<RowDataPacket[]>(
    `SELECT l.*, u.full_name,
            (SELECT GROUP_CONCAT(t.business_name SEPARATOR ', ')
             FROM memberships m JOIN tenants t ON t.id = m.tenant_id
             WHERE m.user_id = l.user_id AND u.is_platform_admin = FALSE) AS clients
     FROM login_logs l
     LEFT JOIN users u ON u.id = l.user_id
     WHERE ${conditions.join(' AND ')}
     ORDER BY l.id DESC
     LIMIT ?`,
    params
  );

  res.json(rows);
});

const DEFAULT_NVIDIA_MODEL = 'meta/llama-3.1-70b-instruct';

export async function ensurePlatformSettingsTable(): Promise<void> {
  await execSql(`
    CREATE TABLE IF NOT EXISTS platform_settings (
      setting_key VARCHAR(100) PRIMARY KEY,
      setting_value TEXT NOT NULL,
      updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  `);
}

export async function getNvidiaAiConfig(): Promise<{
  apiKey: string | null;
  model: string;
  source: 'database' | 'env' | 'none';
}> {
  await ensurePlatformSettingsTable();
  const rows = await queryRows<RowDataPacket[]>(
    `SELECT setting_key, setting_value FROM platform_settings WHERE setting_key IN ('nvidia_api_key_enc', 'nvidia_model')`
  );
  let apiKey: string | null = null;
  let model = DEFAULT_NVIDIA_MODEL;
  let source: 'database' | 'env' | 'none' = 'none';
  for (const r of rows) {
    if (r.setting_key === 'nvidia_api_key_enc' && r.setting_value) {
      try {
        apiKey = decryptValue(Buffer.from(String(r.setting_value), 'base64')).toString('utf8');
        if (apiKey) source = 'database';
      } catch {
        apiKey = null;
      }
    }
    if (r.setting_key === 'nvidia_model' && r.setting_value) {
      model = String(r.setting_value);
    }
  }
  if (!apiKey && process.env.NVIDIA_API_KEY?.trim()) {
    apiKey = process.env.NVIDIA_API_KEY.trim();
    source = 'env';
  }
  return { apiKey, model, source };
}

function maskApiKey(key: string | null): string {
  if (!key) return '';
  if (key.length <= 10) return '••••••••';
  return `${key.slice(0, 8)}••••••••${key.slice(-4)}`;
}

router.get('/ai-settings', async (_req: AuthenticatedRequest, res: Response) => {
  const cfg = await getNvidiaAiConfig();
  res.json({
    hasKey: Boolean(cfg.apiKey),
    maskedKey: maskApiKey(cfg.apiKey),
    model: cfg.model,
    source: cfg.source,
  });
});

router.put('/ai-settings', async (req: AuthenticatedRequest, res: Response) => {
  const schema = z.object({
    nvidiaApiKey: z.string().trim().optional(),
    model: z.string().trim().min(2).max(120).optional(),
    clearKey: z.boolean().optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.flatten() });
    return;
  }

  await ensurePlatformSettingsTable();
  const { nvidiaApiKey, model, clearKey } = parsed.data;

  if (clearKey) {
    await execSql(`DELETE FROM platform_settings WHERE setting_key = 'nvidia_api_key_enc'`);
  } else if (nvidiaApiKey && nvidiaApiKey.length > 0) {
    const enc = encryptValue(Buffer.from(nvidiaApiKey, 'utf8')).toString('base64');
    await execSql(
      `INSERT INTO platform_settings (setting_key, setting_value) VALUES ('nvidia_api_key_enc', ?)
       ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value)`,
      [enc]
    );
  }

  if (model) {
    await execSql(
      `INSERT INTO platform_settings (setting_key, setting_value) VALUES ('nvidia_model', ?)
       ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value)`,
      [model]
    );
  }

  const cfg = await getNvidiaAiConfig();
  res.json({
    ok: true,
    hasKey: Boolean(cfg.apiKey),
    maskedKey: maskApiKey(cfg.apiKey),
    model: cfg.model,
    source: cfg.source,
  });
});

router.post('/ai-settings/test', async (req: AuthenticatedRequest, res: Response) => {
  const schema = z.object({
    nvidiaApiKey: z.string().trim().optional(),
    model: z.string().trim().optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.flatten() });
    return;
  }

  const saved = await getNvidiaAiConfig();
  const apiKey = parsed.data.nvidiaApiKey || saved.apiKey;
  const model = parsed.data.model || saved.model || DEFAULT_NVIDIA_MODEL;

  if (!apiKey) {
    res.status(400).json({ error: 'Please enter an NVIDIA API key first.' });
    return;
  }

  try {
    const resp = await fetch('https://integrate.api.nvidia.com/v1/chat/completions', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model,
        messages: [{ role: 'user', content: 'Reply with OK in one word.' }],
        max_tokens: 16,
        temperature: 0.1,
      }),
    });
    const data = (await resp.json().catch(() => ({}))) as {
      choices?: Array<{ message?: { content?: string } }>;
      error?: { message?: string };
      detail?: string;
    };
    if (!resp.ok) {
      res.status(400).json({
        error: data?.error?.message || data?.detail || `NVIDIA API returned ${resp.status}`,
      });
      return;
    }
    const reply = data?.choices?.[0]?.message?.content?.trim() || 'OK';
    res.json({ ok: true, model, reply });
  } catch (err) {
    res.status(502).json({ error: err instanceof Error ? err.message : 'Network error calling NVIDIA API' });
  }
});

// ===================== GOOGLE OAUTH & PLATFORM TOKENS =====================
export async function loadPlatformOAuthIntoEnv(): Promise<{
  clientId: string;
  hasSecret: boolean;
  maskedSecret: string;
  redirectUri: string;
  source: 'database' | 'env' | 'none';
}> {
  await ensurePlatformSettingsTable();
  const rows = await queryRows<RowDataPacket[]>(
    `SELECT setting_key, setting_value FROM platform_settings
     WHERE setting_key IN ('google_client_id', 'google_client_secret_enc', 'google_redirect_uri')`
  );
  let dbClientId = '';
  let dbSecret = '';
  let dbRedirect = '';
  for (const r of rows) {
    const k = String(r.setting_key);
    const v = String(r.setting_value || '');
    if (k === 'google_client_id' && v) dbClientId = v;
    if (k === 'google_redirect_uri' && v) dbRedirect = v;
    if (k === 'google_client_secret_enc' && v) {
      try {
        dbSecret = decryptValue(Buffer.from(v, 'base64')).toString('utf8');
      } catch {
        dbSecret = '';
      }
    }
  }
  if (dbClientId) env.googleOAuth.clientId = dbClientId;
  if (dbSecret) env.googleOAuth.clientSecret = dbSecret;
  if (dbRedirect) env.googleOAuth.redirectUri = dbRedirect;

  const clientId = env.googleOAuth.clientId || '';
  const secret = env.googleOAuth.clientSecret || '';
  const defaultRedirect = env.isProduction
    ? 'https://pts-saas-backend.onrender.com/api/crm/mail/oauth/google/callback'
    : `http://localhost:${env.port}/api/crm/mail/oauth/google/callback`;
  const redirectUri =
    env.googleOAuth.redirectUri && env.googleOAuth.redirectUri.includes('/api/crm/mail/oauth/google/callback')
      ? env.googleOAuth.redirectUri
      : defaultRedirect;
  const source: 'database' | 'env' | 'none' = dbClientId || dbSecret ? 'database' : clientId ? 'env' : 'none';
  return {
    clientId,
    hasSecret: Boolean(secret),
    maskedSecret: maskApiKey(secret || null),
    redirectUri,
    source,
  };
}

loadPlatformOAuthIntoEnv().catch(() => {});

router.get('/oauth-settings', async (_req: AuthenticatedRequest, res: Response) => {
  res.json(await loadPlatformOAuthIntoEnv());
});

router.put('/oauth-settings', async (req: AuthenticatedRequest, res: Response) => {
  const schema = z.object({
    clientId: z.string().trim().max(300).optional(),
    clientSecret: z.string().trim().max(300).optional(),
    redirectUri: z.string().trim().max(500).optional(),
    clear: z.boolean().optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.flatten() });
    return;
  }

  await ensurePlatformSettingsTable();
  const { clientId, clientSecret, redirectUri, clear } = parsed.data;
  if (clear) {
    await execSql(
      `DELETE FROM platform_settings WHERE setting_key IN ('google_client_id', 'google_client_secret_enc', 'google_redirect_uri')`
    );
  } else {
    if (clientId) {
      await execSql(
        `INSERT INTO platform_settings (setting_key, setting_value) VALUES ('google_client_id', ?)
         ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value)`,
        [clientId]
      );
    }
    if (clientSecret) {
      const enc = encryptValue(Buffer.from(clientSecret, 'utf8')).toString('base64');
      await execSql(
        `INSERT INTO platform_settings (setting_key, setting_value) VALUES ('google_client_secret_enc', ?)
         ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value)`,
        [enc]
      );
    }
    if (redirectUri) {
      await execSql(
        `INSERT INTO platform_settings (setting_key, setting_value) VALUES ('google_redirect_uri', ?)
         ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value)`,
        [redirectUri]
      );
    }
  }
  res.json(await loadPlatformOAuthIntoEnv());
});

async function readCustomTokens(): Promise<Record<string, string>> {
  await ensurePlatformSettingsTable();
  const [row] = await queryRows<RowDataPacket[]>(
    `SELECT setting_value FROM platform_settings WHERE setting_key = 'platform_custom_tokens_enc' LIMIT 1`
  );
  if (!row?.setting_value) return {};
  try {
    const json = decryptValue(Buffer.from(String(row.setting_value), 'base64')).toString('utf8');
    return JSON.parse(json) as Record<string, string>;
  } catch {
    return {};
  }
}

async function writeCustomTokens(map: Record<string, string>): Promise<void> {
  const enc = encryptValue(Buffer.from(JSON.stringify(map), 'utf8')).toString('base64');
  await execSql(
    `INSERT INTO platform_settings (setting_key, setting_value) VALUES ('platform_custom_tokens_enc', ?)
     ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value)`,
    [enc]
  );
}

router.get('/platform-tokens', async (_req: AuthenticatedRequest, res: Response) => {
  const map = await readCustomTokens();
  res.json(
    Object.entries(map).map(([name, val]) => ({
      name,
      maskedValue: maskApiKey(val),
    }))
  );
});

router.put('/platform-tokens', async (req: AuthenticatedRequest, res: Response) => {
  const parsed = z
    .object({
      name: z.string().trim().min(2).max(80).regex(/^[A-Za-z0-9_.-]+$/, 'Use letters, numbers, _, ., or -'),
      value: z.string().trim().min(1).max(2000),
    })
    .safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.flatten() });
    return;
  }
  const map = await readCustomTokens();
  map[parsed.data.name.toUpperCase()] = parsed.data.value;
  await writeCustomTokens(map);
  res.json(
    Object.entries(map).map(([name, val]) => ({
      name,
      maskedValue: maskApiKey(val),
    }))
  );
});

router.delete('/platform-tokens/:name', async (req: AuthenticatedRequest, res: Response) => {
  const keyName = String(req.params.name || '').toUpperCase();
  const map = await readCustomTokens();
  delete map[keyName];
  await writeCustomTokens(map);
  res.json(
    Object.entries(map).map(([name, val]) => ({
      name,
      maskedValue: maskApiKey(val),
    }))
  );
});

export default router;
