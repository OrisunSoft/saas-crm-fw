import { Router, Response } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { RowDataPacket } from 'mysql2/promise';
import { execSql, queryRows, withTransaction } from '../config/db.js';
import { env } from '../config/env.js';
import { AuthenticatedRequest } from '../types/auth.js';
import {
  loadTenantContext,
  requireAuth,
  signAccessToken,
} from '../middleware/auth.js';
import { generateRandomToken, sha256 } from '../utils/crypto.js';
import { getClientIp, recordAudit } from '../utils/audit.js';
import { mailReady, sendMail } from '../utils/mail.js';
import { clearTries, tooManyTries, undoTry } from '../utils/rateLimit.js';
import { toMySqlUtcDatetime } from '../utils/time.js';

const router = Router();

const TOO_MANY = 'Too many tries. Please wait 15 minutes and try again.';
// Compared when an email is unknown, so the answer takes as long as for a real one.
const NO_USER_HASH = bcrypt.hashSync(generateRandomToken(16), 10);

const loginSchema = z.object({
  email: z.string().min(3).max(255),
  password: z.string().min(1),
  tenantId: z.number().int().positive().optional(),
  portal: z.enum(['auto', 'client', 'admin', 'kiosk']).default('auto'),
});

/** Usable workspaces come first. Platform admins have none: they only use the admin portal. */
async function getUserWorkspaces(userId: number) {
  return queryRows<RowDataPacket[]>(
    `SELECT
       t.id AS tenantId,
       t.business_name AS businessName,
       t.slug,
       t.status,
       t.timezone,
       r.role_name AS roleName,
       m.data_scope AS dataScope,
       m.account_status AS accountStatus
     FROM memberships m
     JOIN tenants t ON t.id = m.tenant_id
     JOIN roles r ON r.tenant_id = m.tenant_id AND r.id = m.role_id
     JOIN users u ON u.id = m.user_id AND u.is_platform_admin = FALSE
     WHERE m.user_id = ? AND m.account_status = 'ACTIVE'
     ORDER BY t.status IN ('SUSPENDED', 'CLOSED'), t.business_name ASC`,
    [userId]
  );
}

async function issueRefreshToken(userId: number): Promise<string> {
  const rawToken = generateRandomToken(48);
  const tokenHash = sha256(rawToken);
  const expiresAt = new Date(
    Date.now() + env.jwt.refreshExpiresDays * 24 * 60 * 60 * 1000
  );
  await execSql(
    `INSERT INTO refresh_tokens (user_id, token_hash, expires_at) VALUES (?, ?, ?)`,
    [userId, tokenHash, toMySqlUtcDatetime(expiresAt)]
  );
  return rawToken;
}

function setRefreshCookie(res: Response, rawToken: string) {
  res.cookie('refresh_token', rawToken, {
    httpOnly: true,
    sameSite: env.isProduction ? 'none' : 'lax',
    secure: env.isProduction,
    maxAge: env.jwt.refreshExpiresDays * 24 * 60 * 60 * 1000,
    path: '/api/auth',
  });
}

router.post('/login', async (req, res) => {
  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid email or password format' });
    return;
  }

  const { password, tenantId, portal } = parsed.data;
  const email = parsed.data.email.toLowerCase();
  const ip = getClientIp(req);
  const userAgent = (req.headers['user-agent'] || '').slice(0, 500);

  // The email is counted per address, so nobody can lock another person out from elsewhere.
  const personKey = `login:${email}:${ip}`;
  const placeKey = `login:${ip}`;
  if (tooManyTries(placeKey, 100) || tooManyTries(personKey, 10)) {
    res.status(429).json({ error: TOO_MANY });
    return;
  }

  const users = await queryRows<RowDataPacket[]>(
    `SELECT id, tenant_id, full_name, email, password_hash, is_platform_admin
     FROM users
     WHERE LOWER(email) = ? OR REPLACE(REPLACE(phone, ' ', ''), '-', '') = ?
     ORDER BY is_platform_admin DESC, id ASC
     LIMIT 20`,
    [email, email.replace(/[\s-]/g, '')]
  );
  let user: RowDataPacket | undefined;
  let valid = false;
  for (const candidate of users) {
    const portalMatch =
      portal === 'auto' ? true : Boolean(candidate.is_platform_admin) === (portal === 'admin');
    if (!portalMatch) continue;
    if (await bcrypt.compare(password, candidate.password_hash ?? NO_USER_HASH)) {
      user = candidate;
      valid = true;
      break;
    }
  }
  if (!user && users.length > 0) {
    user = users[0];
    valid = false;
  }
  const rightPortal =
    portal === 'auto' ? true : Boolean(user?.is_platform_admin) === (portal === 'admin');
  if (!user || !valid || !rightPortal) {
    const reason = !user ? 'USER_NOT_FOUND' : valid ? 'WRONG_PORTAL' : 'INVALID_PASSWORD';
    await execSql(
      `INSERT INTO login_logs (user_id, email_attempted, login_status, failure_reason, ip_address, user_agent)
       VALUES (?, ?, 'FAILED', ?, ?, ?)`,
      [user?.id ?? null, email, reason, ip, userAgent]
    );
    res.status(401).json({ error: 'Invalid credentials' });
    return;
  }
  clearTries(personKey);
  undoTry(placeKey);

  const workspaces = await getUserWorkspaces(Number(user.id));
  let activeTenantId: number | null = null;

  if (tenantId) {
    const match = workspaces.find((w) => Number(w.tenantId) === tenantId);
    if (!match) {
      res.status(403).json({ error: 'No active membership in selected workspace' });
      return;
    }
    activeTenantId = tenantId;
  } else if (
    portal === 'client' ||
    portal === 'kiosk' ||
    (portal === 'auto' && !user.is_platform_admin)
  ) {
    const first = workspaces[0];
    if (!first || first.status === 'SUSPENDED' || first.status === 'CLOSED') {
      const reason = first ? `Your workspace is ${first.status.toLowerCase()}` : 'Your login is not active';
      res.status(403).json({ error: `${reason}. Please contact your administrator.` });
      return;
    }
    activeTenantId = Number(first.tenantId);
  }

  const tenantContext = activeTenantId
    ? await loadTenantContext(Number(user.id), activeTenantId)
    : null;

  if (
    portal === 'kiosk' &&
    (!tenantContext?.enabledModules.includes('attendance') ||
      !tenantContext?.permissions.includes('attendance.kiosk'))
  ) {
    res.status(403).json({ error: 'This login does not have Kiosk attendance access.' });
    return;
  }

  await execSql(`UPDATE users SET last_login_at = UTC_TIMESTAMP() WHERE id = ?`, [user.id]);
  await execSql(
    `INSERT INTO login_logs (user_id, email_attempted, login_status, ip_address, user_agent)
     VALUES (?, ?, 'SUCCESS', ?, ?)`,
    [user.id, email, ip, userAgent]
  );

  const accessToken = signAccessToken({
    userId: Number(user.id),
    email: String(user.email),
    isPlatformAdmin: Boolean(user.is_platform_admin),
    tenantId: activeTenantId,
  });

  const refreshToken = await issueRefreshToken(Number(user.id));
  setRefreshCookie(res, refreshToken);

  res.json({
    accessToken,
    refreshToken,
    user: {
      id: Number(user.id),
      fullName: String(user.full_name),
      email: String(user.email),
      isPlatformAdmin: Boolean(user.is_platform_admin),
    },
    workspaces,
    tenant: tenantContext,
  });
});

router.post('/refresh', async (req, res) => {
  const rawToken =
    req.cookies?.refresh_token ||
    (typeof req.body?.refreshToken === 'string' ? req.body.refreshToken : null);

  if (!rawToken) {
    res.status(401).json({ error: 'Refresh token missing' });
    return;
  }

  const tokenHash = sha256(rawToken);
  const rows = await queryRows<RowDataPacket[]>(
    `SELECT rt.id, rt.user_id, rt.expires_at, rt.revoked_at, u.email, u.full_name, u.is_platform_admin
     FROM refresh_tokens rt
     JOIN users u ON u.id = rt.user_id
     WHERE rt.token_hash = ?`,
    [tokenHash]
  );

  if (rows.length === 0) {
    res.status(401).json({ error: 'Invalid refresh token' });
    return;
  }

  const rt = rows[0];
  const revokedAgeMs = rt.revoked_at ? Date.now() - new Date(rt.revoked_at).getTime() : 0;
  // Allow a 30s grace window for concurrent tabs / mobile retries on recently rotated tokens
  if ((rt.revoked_at && revokedAgeMs > 30_000) || new Date(rt.expires_at).getTime() <= Date.now()) {
    res.status(401).json({ error: 'Refresh token expired or revoked' });
    return;
  }

  const newRawToken = generateRandomToken(48);
  const newHash = sha256(newRawToken);
  const expiresAt = new Date(
    Date.now() + env.jwt.refreshExpiresDays * 24 * 60 * 60 * 1000
  );

  await withTransaction(async (conn) => {
    await conn.execute(
      `UPDATE refresh_tokens SET revoked_at = UTC_TIMESTAMP() WHERE id = ? AND revoked_at IS NULL`,
      [rt.id]
    );
    await conn.execute(
      `INSERT INTO refresh_tokens (user_id, token_hash, expires_at) VALUES (?, ?, ?)`,
      [rt.user_id, newHash, toMySqlUtcDatetime(expiresAt)]
    );
  });

  const workspaces = await getUserWorkspaces(Number(rt.user_id));
  const requestedTenantId =
    typeof req.body?.tenantId === 'number' ? req.body.tenantId : null;
  const activeTenantId =
    requestedTenantId && workspaces.some((w) => Number(w.tenantId) === requestedTenantId)
      ? requestedTenantId
      : workspaces.length > 0
      ? Number(workspaces[0].tenantId)
      : null;

  const accessToken = signAccessToken({
    userId: Number(rt.user_id),
    email: String(rt.email),
    isPlatformAdmin: Boolean(rt.is_platform_admin),
    tenantId: activeTenantId,
  });

  setRefreshCookie(res, newRawToken);

  const tenantContext = activeTenantId
    ? await loadTenantContext(Number(rt.user_id), activeTenantId)
    : null;

  res.json({
    accessToken,
    refreshToken: newRawToken,
    user: {
      id: Number(rt.user_id),
      fullName: String(rt.full_name),
      email: String(rt.email),
      isPlatformAdmin: Boolean(rt.is_platform_admin),
    },
    workspaces,
    tenant: tenantContext,
  });
});

router.post('/logout', async (req, res) => {
  const rawToken =
    req.cookies?.refresh_token ||
    (typeof req.body?.refreshToken === 'string' ? req.body.refreshToken : null);
  if (rawToken) {
    await execSql(
      `UPDATE refresh_tokens SET revoked_at = UTC_TIMESTAMP() WHERE token_hash = ?`,
      [sha256(rawToken)]
    );
  }
  res.clearCookie('refresh_token', { path: '/api/auth' });
  res.json({ ok: true });
});

router.post('/switch-tenant', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  const tenantId = Number(req.body?.tenantId);
  if (!tenantId) {
    res.status(400).json({ error: 'tenantId is required' });
    return;
  }

  const ctx = await loadTenantContext(req.user!.id, tenantId);
  if (!ctx) {
    res.status(403).json({ error: 'No active membership in requested workspace' });
    return;
  }

  const accessToken = signAccessToken({
    userId: req.user!.id,
    email: req.user!.email,
    isPlatformAdmin: req.user!.isPlatformAdmin,
    tenantId,
  });

  res.json({ accessToken, tenant: ctx });
});

router.get('/me', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  const workspaces = await getUserWorkspaces(req.user!.id);
  res.json({
    user: req.user,
    workspaces,
    tenant: req.tenant || null,
  });
});

async function sendResetLink(email: string): Promise<void> {
  const [user] = await queryRows<RowDataPacket[]>(`SELECT id FROM users WHERE email = ?`, [email]);
  if (!user) return;

  const rawToken = generateRandomToken(32);
  await execSql(
    `INSERT INTO password_reset_tokens (user_id, token_hash, expires_at) VALUES (?, ?, ?)`,
    [user.id, sha256(rawToken), toMySqlUtcDatetime(new Date(Date.now() + 60 * 60 * 1000))]
  );
  await sendMail(
    email,
    'Set a new NexusOps password',
    [
      'Someone asked to set a new password for your NexusOps login.',
      'Open this link within 1 hour to choose one:',
      // Browsers never send the part after # to a server, so it stays out of web server logs.
      `${env.frontendUrl}/reset-password#${rawToken}`,
      'If this was not you, ignore this email. Your password stays the same.',
    ].join('\n\n')
  );
}

router.post('/forgot-password', async (req, res) => {
  const parsed = z.object({ email: z.string().email() }).safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Enter a valid email address' });
    return;
  }
  if (!mailReady) {
    res.status(503).json({
      error: 'Reset emails are not set up yet. Please ask your administrator for a new password.',
    });
    return;
  }
  const email = parsed.data.email.toLowerCase();
  if (tooManyTries(`forgot:${getClientIp(req)}`, 20) || tooManyTries(`forgot:${email}`, 3)) {
    res.status(429).json({ error: TOO_MANY });
    return;
  }

  // Answer first, so neither the text nor the time shows whether the email has a login.
  res.json({ message: 'If this email has a login, a reset link is on its way.' });
  sendResetLink(email).catch((err) => console.error('Reset email failed:', err));
});

router.post('/reset-password', async (req, res) => {
  const schema = z.object({
    token: z.string().min(10),
    newPassword: z.string().min(8).max(72),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'The password must have 8 to 72 characters' });
    return;
  }

  const tokenHash = sha256(parsed.data.token);
  const rows = await queryRows<RowDataPacket[]>(
    `SELECT id, user_id, expires_at, used_at FROM password_reset_tokens WHERE token_hash = ?`,
    [tokenHash]
  );

  if (rows.length === 0) {
    res.status(400).json({ error: 'This reset link is not valid. Please ask for a new one.' });
    return;
  }
  const row = rows[0];
  if (row.used_at || new Date(row.expires_at).getTime() <= Date.now()) {
    res.status(400).json({ error: 'This reset link is too old or already used. Please ask for a new one.' });
    return;
  }

  const passwordHash = await bcrypt.hash(parsed.data.newPassword, 10);
  await withTransaction(async (conn) => {
    await conn.execute(`UPDATE users SET password_hash = ? WHERE id = ?`, [
      passwordHash,
      row.user_id,
    ]);
    // Older links in the same mailbox must stop working too.
    await conn.execute(
      `UPDATE password_reset_tokens SET used_at = UTC_TIMESTAMP()
       WHERE user_id = ? AND used_at IS NULL`,
      [row.user_id]
    );
    await conn.execute(
      `UPDATE refresh_tokens SET revoked_at = UTC_TIMESTAMP() WHERE user_id = ? AND revoked_at IS NULL`,
      [row.user_id]
    );
  });

  await recordAudit({
    tenantId: null,
    userId: Number(row.user_id),
    moduleCode: 'core',
    action: 'PASSWORD_RESET',
    entityType: 'users',
    entityId: Number(row.user_id),
    req,
  });

  res.json({ ok: true });
});

export default router;
