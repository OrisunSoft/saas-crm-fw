import fs from 'node:fs';
import path from 'node:path';
import { Router, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import nodemailer from 'nodemailer';
import { RowDataPacket } from 'mysql2/promise';
import { z } from 'zod';
import { execSql, queryRows } from '../config/db.js';
import { env } from '../config/env.js';
import { requireAuth, requireModule, requirePermission, requireTenant } from '../middleware/auth.js';
import { upload } from '../middleware/upload.js';
import { AuthenticatedRequest } from '../types/auth.js';
import { recordAudit } from '../utils/audit.js';
import { signedFileUrl } from '../utils/files.js';
import { enforceStorageLimit } from '../utils/limits.js';
import { notify } from '../utils/notify.js';
import { toMySqlUtcDatetime } from '../utils/time.js';

const router = Router();

let tablesReady = false;
async function ensureMailTables() {
  if (tablesReady) return;
  await execSql(`
    CREATE TABLE IF NOT EXISTS crm_mail_accounts (
      id BIGINT AUTO_INCREMENT PRIMARY KEY,
      tenant_id BIGINT NOT NULL,
      user_id BIGINT NOT NULL,
      email VARCHAR(255) NOT NULL,
      display_name VARCHAR(150) NOT NULL,
      provider VARCHAR(40) NOT NULL DEFAULT 'CUSTOM',
      smtp_host VARCHAR(255) NULL,
      smtp_port INT NOT NULL DEFAULT 587,
      smtp_user VARCHAR(255) NULL,
      smtp_pass VARCHAR(500) NULL,
      oauth_access_token TEXT NULL,
      oauth_refresh_token TEXT NULL,
      is_connected BOOLEAN NOT NULL DEFAULT TRUE,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      UNIQUE KEY uq_mail_acc (tenant_id, user_id)
    )
  `);
  await execSql(`ALTER TABLE crm_mail_accounts ADD COLUMN IF NOT EXISTS oauth_access_token TEXT NULL`).catch(() => {});
  await execSql(`ALTER TABLE crm_mail_accounts ADD COLUMN IF NOT EXISTS oauth_refresh_token TEXT NULL`).catch(() => {});
  await execSql(`
    CREATE TABLE IF NOT EXISTS crm_mail_threads (
      id BIGINT AUTO_INCREMENT PRIMARY KEY,
      tenant_id BIGINT NOT NULL,
      contact_name VARCHAR(150) NOT NULL,
      contact_email VARCHAR(255) NOT NULL,
      subject VARCHAR(255) NOT NULL,
      lead_id BIGINT NULL,
      client_id BIGINT NULL,
      tags JSON NULL,
      unread_count INT NOT NULL DEFAULT 0,
      is_starred BOOLEAN NOT NULL DEFAULT FALSE,
      last_message_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      INDEX idx_mail_threads_tenant (tenant_id, last_message_at)
    )
  `);
  await execSql(`
    CREATE TABLE IF NOT EXISTS crm_mail_messages (
      id BIGINT AUTO_INCREMENT PRIMARY KEY,
      tenant_id BIGINT NOT NULL,
      thread_id BIGINT NOT NULL,
      direction ENUM('INBOUND', 'OUTBOUND', 'FOLLOWUP') NOT NULL DEFAULT 'OUTBOUND',
      sender_email VARCHAR(255) NOT NULL,
      recipient_email VARCHAR(255) NOT NULL,
      subject VARCHAR(255) NOT NULL,
      body TEXT NOT NULL,
      reply_to_id BIGINT NULL,
      sent_by BIGINT NULL,
      followup_at DATETIME NULL,
      smtp_status VARCHAR(40) NOT NULL DEFAULT 'SENT',
      is_starred BOOLEAN NOT NULL DEFAULT FALSE,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      INDEX idx_mail_msg_thread (tenant_id, thread_id, created_at)
    )
  `);
  await execSql(`
    CREATE TABLE IF NOT EXISTS crm_mail_attachments (
      id BIGINT AUTO_INCREMENT PRIMARY KEY,
      tenant_id BIGINT NOT NULL,
      message_id BIGINT NOT NULL,
      file_name VARCHAR(255) NOT NULL,
      file_path VARCHAR(500) NOT NULL,
      file_type VARCHAR(120) NULL,
      file_size BIGINT NOT NULL DEFAULT 0,
      saved_document_id BIGINT NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      INDEX idx_mail_att_msg (tenant_id, message_id)
    )
  `);
  await execSql(`ALTER TABLE crm_mail_threads ADD COLUMN IF NOT EXISTS is_starred BOOLEAN NOT NULL DEFAULT FALSE`).catch(() => {});
  await execSql(`ALTER TABLE crm_mail_messages ADD COLUMN IF NOT EXISTS is_starred BOOLEAN NOT NULL DEFAULT FALSE`).catch(() => {});
  await execSql(`ALTER TABLE crm_mail_messages ADD COLUMN IF NOT EXISTS gmail_message_id VARCHAR(120) NULL`).catch(() => {});
  await execSql(`
    CREATE TABLE IF NOT EXISTS crm_mail_templates (
      id BIGINT AUTO_INCREMENT PRIMARY KEY,
      tenant_id BIGINT NOT NULL,
      title VARCHAR(150) NOT NULL,
      subject VARCHAR(255) NOT NULL,
      body TEXT NOT NULL,
      created_by BIGINT NOT NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      INDEX idx_mail_tpl_tenant (tenant_id)
    )
  `);
  tablesReady = true;
}

router.use(async (_req, _res, next) => {
  await ensureMailTables();
  next();
});

function decodeBase64Url(data?: string): string {
  if (!data) return '';
  const norm = data.replace(/-/g, '+').replace(/_/g, '/');
  return Buffer.from(norm, 'base64').toString('utf8');
}

interface GmailPart {
  mimeType?: string;
  body?: { data?: string };
  parts?: GmailPart[];
}

function stripHtmlToText(html: string): string {
  return html
    .replace(/<!DOCTYPE[^>]*>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<head[\s\S]*?<\/head>/gi, ' ')
    .replace(/<(br|\/p|\/div|\/tr|\/li|\/h[1-6])\b[^>]*>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&(nbsp|zwnj|zwj|#847|#8203|#8204|#173);/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/[\u034f\u200b-\u200f\ufeff]/g, '')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
}

function extractPlainBody(payload?: GmailPart): string {
  if (!payload) return '';
  if (payload.mimeType === 'text/plain' && payload.body?.data) {
    return decodeBase64Url(payload.body.data).trim();
  }
  if (payload.parts) {
    for (const p of payload.parts) {
      if (p.mimeType === 'text/plain' && p.body?.data) {
        const txt = decodeBase64Url(p.body.data).trim();
        if (txt) return txt;
      }
    }
    for (const p of payload.parts) {
      const txt = extractPlainBody(p);
      if (txt) return txt;
    }
  }
  if (payload.body?.data) {
    const raw = decodeBase64Url(payload.body.data);
    return payload.mimeType === 'text/html' || /<[^>]+>/.test(raw) ? stripHtmlToText(raw) : raw.trim();
  }
  return '';
}

function parseEmailAddress(raw: string): { name: string; email: string } {
  const m = raw.match(/^(.*?)\s*<([^>]+)>$/);
  if (m) {
    return {
      name: m[1].replace(/^["']|["']$/g, '').trim() || m[2].split('@')[0],
      email: m[2].trim().toLowerCase(),
    };
  }
  const clean = raw.trim().toLowerCase();
  return { name: clean.split('@')[0] || clean, email: clean };
}

async function refreshGoogleAccessToken(tenantId: number, userId: number, refreshToken: string): Promise<string | null> {
  if (!env.googleOAuth.clientId || !env.googleOAuth.clientSecret || !refreshToken) return null;
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: env.googleOAuth.clientId,
      client_secret: env.googleOAuth.clientSecret,
      refresh_token: refreshToken,
      grant_type: 'refresh_token',
    }),
  });
  const data = (await res.json()) as { access_token?: string };
  if (data.access_token) {
    await execSql(
      `UPDATE crm_mail_accounts SET oauth_access_token = ? WHERE tenant_id = ? AND user_id = ?`,
      [data.access_token, tenantId, userId]
    );
    return data.access_token;
  }
  return null;
}

async function syncGmailLast50(
  tenantId: number,
  userId: number,
  myEmail: string,
  accessToken: string,
  refreshToken?: string | null
): Promise<number> {
  let token = accessToken;
  let listRes = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/messages?maxResults=50', {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (listRes.status === 401 && refreshToken) {
    const fresh = await refreshGoogleAccessToken(tenantId, userId, refreshToken);
    if (fresh) {
      token = fresh;
      listRes = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/messages?maxResults=50', {
        headers: { Authorization: `Bearer ${token}` },
      });
    }
  }
  if (!listRes.ok) return 0;

  const listJson = (await listRes.json()) as { messages?: { id: string }[] };
  const ids = (listJson.messages || []).map((m) => m.id);
  if (ids.length === 0) return 0;

  const existingRows = await queryRows<RowDataPacket[]>(
    `SELECT gmail_message_id FROM crm_mail_messages WHERE tenant_id = ? AND gmail_message_id IN (?)`,
    [tenantId, ids]
  );
  const existingSet = new Set(existingRows.map((r) => String(r.gmail_message_id)));
  const toFetch = ids.filter((id) => !existingSet.has(id));
  if (toFetch.length === 0) return 0;

  const details: Array<{
    id: string;
    snippet?: string;
    internalDate?: string;
    labelIds?: string[];
    payload?: GmailPart & { headers?: { name: string; value: string }[] };
  }> = [];

  for (let i = 0; i < toFetch.length; i += 10) {
    const batch = toFetch.slice(i, i + 10);
    const fetched = await Promise.all(
      batch.map(async (id) => {
        const r = await fetch(`https://gmail.googleapis.com/gmail/v1/users/me/messages/${id}?format=full`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        return r.ok ? r.json() : null;
      })
    );
    for (const item of fetched) {
      if (item) details.push(item);
    }
  }

  // Insert oldest first so thread timestamps end up accurate
  details.sort((a, b) => Number(a.internalDate || 0) - Number(b.internalDate || 0));

  let imported = 0;
  for (const msg of details) {
    const headers = msg.payload?.headers || [];
    const getH = (name: string) => headers.find((h) => h.name.toLowerCase() === name)?.value || '';
    const fromRaw = getH('from');
    const toRaw = getH('to');
    const subject = getH('subject') || '(No Subject)';
    if (!fromRaw && !toRaw) continue;

    const from = parseEmailAddress(fromRaw);
    const to = parseEmailAddress(toRaw);
    const isOutbound = from.email === myEmail.toLowerCase();
    const contact = isOutbound ? to : from;
    if (!contact.email) continue;

    const bodyText = (extractPlainBody(msg.payload) || msg.snippet || '').trim() || '(Empty message)';
    const msgDate = msg.internalDate ? new Date(Number(msg.internalDate)) : new Date();
    const mysqlDate = msgDate.toISOString().slice(0, 19).replace('T', ' ');
    const isUnread = !isOutbound && (msg.labelIds || []).includes('UNREAD');

    const [existingThread] = await queryRows<RowDataPacket[]>(
      `SELECT id FROM crm_mail_threads WHERE tenant_id = ? AND LOWER(contact_email) = ? LIMIT 1`,
      [tenantId, contact.email]
    );
    let threadId = existingThread ? Number(existingThread.id) : null;
    if (!threadId) {
      const [lead] = await queryRows<RowDataPacket[]>(
        `SELECT id FROM crm_leads WHERE tenant_id = ? AND LOWER(email) = ? LIMIT 1`,
        [tenantId, contact.email]
      );
      const [client] = await queryRows<RowDataPacket[]>(
        `SELECT id FROM crm_clients WHERE tenant_id = ? AND LOWER(email) = ? LIMIT 1`,
        [tenantId, contact.email]
      );
      const tRes = await execSql(
        `INSERT INTO crm_mail_threads
         (tenant_id, contact_name, contact_email, subject, lead_id, client_id, tags, unread_count, last_message_at)
         VALUES (?, ?, ?, ?, ?, ?, '[]', ?, ?)`,
        [tenantId, contact.name, contact.email, subject.slice(0, 255), lead?.id ?? null, client?.id ?? null, isUnread ? 1 : 0, mysqlDate]
      );
      threadId = tRes.insertId;
    } else {
      await execSql(
        `UPDATE crm_mail_threads
         SET last_message_at = GREATEST(last_message_at, ?),
             unread_count = unread_count + ?
         WHERE tenant_id = ? AND id = ?`,
        [mysqlDate, isUnread ? 1 : 0, tenantId, threadId]
      );
    }

    await execSql(
      `INSERT INTO crm_mail_messages
       (tenant_id, thread_id, direction, sender_email, recipient_email, subject, body, sent_by, smtp_status, gmail_message_id, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'GMAIL_SYNCED', ?, ?)`,
      [
        tenantId,
        threadId,
        isOutbound ? 'OUTBOUND' : 'INBOUND',
        from.email || myEmail,
        to.email || myEmail,
        subject.slice(0, 255),
        bodyText.slice(0, 60000),
        userId,
        msg.id,
        mysqlDate,
      ]
    );
    imported++;
  }
  return imported;
}

function oauthRedirectUri(req: Request) {
  const host = (req.get('host') || 'localhost:4000').replace('127.0.0.1', 'localhost');
  const isLocal = host.startsWith('localhost') || host.startsWith('127.0.0.1');
  if (isLocal && env.googleOAuth.redirectUri) {
    return env.googleOAuth.redirectUri;
  }
  if (!isLocal && env.googleOAuth.redirectUri && env.googleOAuth.redirectUri.startsWith('https://')) {
    return env.googleOAuth.redirectUri;
  }
  const proto = String(req.get('x-forwarded-proto') || req.protocol || 'http').split(',')[0].trim();
  return `${proto}://${host}/api/crm/mail/oauth/google/callback`;
}

// Public callback from Google OAuth (authenticated via signed state JWT)
router.get('/oauth/google/callback', async (req: Request, res: Response) => {
  await ensureMailTables();
  const code = String(req.query.code || '');
  const state = String(req.query.state || '');
  if (!code || !state) {
    res.redirect(`${env.frontendUrl}/crm/mail?oauth_error=missing_code`);
    return;
  }
  try {
    const payload = jwt.verify(state, env.jwt.accessSecret) as { tenantId: number; userId: number; purpose: string };
    if (payload.purpose !== 'crm_mail_oauth') throw new Error('Invalid state');

    const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code,
        client_id: env.googleOAuth.clientId,
        client_secret: env.googleOAuth.clientSecret,
        redirect_uri: oauthRedirectUri(req),
        grant_type: 'authorization_code',
      }),
    });
    const tokens = (await tokenRes.json()) as { access_token?: string; refresh_token?: string; error?: string };
    if (!tokens.access_token) throw new Error(tokens.error || 'Token exchange failed');

    const userRes = await fetch('https://www.googleapis.com/oauth2/v2/userinfo', {
      headers: { Authorization: `Bearer ${tokens.access_token}` },
    });
    const profile = (await userRes.json()) as { email?: string; name?: string };
    if (!profile.email) throw new Error('Could not read Google email');

    const email = profile.email.toLowerCase();
    const displayName = profile.name || email.split('@')[0];

    await execSql(
      `INSERT INTO crm_mail_accounts
       (tenant_id, user_id, email, display_name, provider, smtp_host, smtp_port, smtp_user, oauth_access_token, oauth_refresh_token, is_connected)
       VALUES (?, ?, ?, ?, 'GMAIL_OAUTH', 'smtp.gmail.com', 465, ?, ?, ?, TRUE)
       ON DUPLICATE KEY UPDATE
         email = VALUES(email),
         display_name = VALUES(display_name),
         provider = 'GMAIL_OAUTH',
         smtp_host = 'smtp.gmail.com',
         smtp_port = 465,
         smtp_user = VALUES(smtp_user),
         oauth_access_token = VALUES(oauth_access_token),
         oauth_refresh_token = COALESCE(VALUES(oauth_refresh_token), oauth_refresh_token),
         is_connected = TRUE`,
      [payload.tenantId, payload.userId, email, displayName, email, tokens.access_token, tokens.refresh_token || null]
    );

    await syncGmailLast50(
      payload.tenantId,
      payload.userId,
      email,
      tokens.access_token,
      tokens.refresh_token || null
    ).catch((err) => console.error('Initial Gmail 50 sync failed:', err));
    await seedStarterThreadsIfEmpty(payload.tenantId, email, payload.userId);
    res.redirect(`${env.frontendUrl}/crm/mail?connected=gmail`);
  } catch (err) {
    console.error('Google OAuth callback error:', err);
    res.redirect(`${env.frontendUrl}/crm/mail?oauth_error=auth_failed`);
  }
});

router.use(async (_req, _res, next) => {
  await ensureMailTables();
  next();
});
router.use(requireAuth, requireTenant, requireModule('crm'));

router.get('/oauth/google/start', requirePermission('crm.view', 'crm.manage'), (req: AuthenticatedRequest, res: Response) => {
  const redirectUri = oauthRedirectUri(req);
  if (!env.googleOAuth.clientId || !env.googleOAuth.clientSecret) {
    res.json({ configured: false, redirectUri });
    return;
  }
  const state = jwt.sign(
    { tenantId: req.tenant!.tenantId, userId: req.user!.id, purpose: 'crm_mail_oauth' },
    env.jwt.accessSecret,
    { expiresIn: '10m' }
  );
  const params = new URLSearchParams({
    client_id: env.googleOAuth.clientId,
    redirect_uri: redirectUri,
    response_type: 'code',
    scope: 'https://mail.google.com/ email profile',
    access_type: 'offline',
    prompt: 'consent',
    state,
  });
  res.json({ configured: true, url: `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}` });
});

function parseTags(raw: unknown): string[] {
  if (Array.isArray(raw)) return raw.map(String).filter(Boolean);
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed.map(String).filter(Boolean) : [];
    } catch {
      return [];
    }
  }
  return [];
}

async function seedStarterThreadsIfEmpty(tenantId: number, myEmail: string, userId: number) {
  const [countRow] = await queryRows<RowDataPacket[]>(
    `SELECT COUNT(*) AS cnt FROM crm_mail_threads WHERE tenant_id = ?`,
    [tenantId]
  );
  if (Number(countRow?.cnt || 0) > 0) return;

  const leads = await queryRows<RowDataPacket[]>(
    `SELECT id, contact_person, email, company_name FROM crm_leads WHERE tenant_id = ? AND email IS NOT NULL LIMIT 3`,
    [tenantId]
  );

  const starters =
    leads.length > 0
      ? leads.map((l, idx) => ({
          name: String(l.contact_person || l.company_name || 'Prospect'),
          email: String(l.email),
          leadId: Number(l.id),
          subject: idx === 0 ? 'Proposal & Pricing Discussion' : idx === 1 ? 'Product Demo Follow-up' : 'GST Invoice & Onboarding',
          tags: idx === 0 ? ['Hot Lead', 'Proposal'] : idx === 1 ? ['Follow-up'] : ['VIP', 'Invoice'],
          body:
            idx === 0
              ? 'Hi team, could you please share the updated commercial proposal with GST breakdown and delivery timeline?'
              : idx === 1
              ? 'Thanks for the demo today! Please send over the brochure and schedule a follow-up call for Friday.'
              : 'We have reviewed the contract. Kindly share the final signed copy and onboarding checklist.',
        }))
      : [
          {
            name: 'Aarav Mehta',
            email: 'aarav.mehta@example.in',
            leadId: null,
            subject: 'Proposal & Pricing Discussion',
            tags: ['Hot Lead', 'Proposal'],
            body: 'Hi team, could you please share the updated commercial proposal with GST breakdown?',
          },
          {
            name: 'Priya Sharma',
            email: 'priya@sharmatech.in',
            leadId: null,
            subject: 'Product Demo Follow-up',
            tags: ['Follow-up'],
            body: 'Thanks for the walkthrough! Please send the implementation timeline so we can finalize.',
          },
        ];

  for (let i = 0; i < starters.length; i++) {
    const s = starters[i];
    const tRes = await execSql(
      `INSERT INTO crm_mail_threads (tenant_id, contact_name, contact_email, subject, lead_id, tags, unread_count, last_message_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, DATE_SUB(UTC_TIMESTAMP(), INTERVAL ? HOUR))`,
      [tenantId, s.name, s.email, s.subject, s.leadId, JSON.stringify(s.tags), i === 0 ? 1 : 0, i * 3 + 1]
    );
    await execSql(
      `INSERT INTO crm_mail_messages (tenant_id, thread_id, direction, sender_email, recipient_email, subject, body, sent_by, created_at)
       VALUES (?, ?, 'INBOUND', ?, ?, ?, ?, ?, DATE_SUB(UTC_TIMESTAMP(), INTERVAL ? HOUR))`,
      [tenantId, tRes.insertId, s.email, myEmail, s.subject, s.body, userId, i * 3 + 1]
    );
  }
}

// ===================== MAIL LOGIN / ACCOUNT =====================
router.get('/account', requirePermission('crm.view'), async (req: AuthenticatedRequest, res: Response) => {
  const rows = await queryRows<RowDataPacket[]>(
    `SELECT id, email, display_name, provider, smtp_host, smtp_port, smtp_user, is_connected, updated_at
     FROM crm_mail_accounts
     WHERE tenant_id = ? AND user_id = ?`,
    [req.tenant!.tenantId, req.user!.id]
  );
  res.json(rows[0] || null);
});

router.post('/account', requirePermission('crm.view', 'crm.manage'), async (req: AuthenticatedRequest, res: Response) => {
  const schema = z.object({
    email: z.string().email(),
    displayName: z.string().min(1).max(150),
    provider: z.enum(['GMAIL', 'GMAIL_OAUTH', 'HOSTINGER', 'OUTLOOK', 'ZOHO', 'CUSTOM', 'LOCAL']).default('CUSTOM'),
    smtpHost: z.string().max(255).optional().nullable(),
    smtpPort: z.coerce.number().int().min(1).max(65535).default(587),
    smtpUser: z.string().max(255).optional().nullable(),
    smtpPass: z.string().max(500).optional().nullable(),
    verifySmtp: z.boolean().optional().default(false),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.flatten() });
    return;
  }
  const d = parsed.data;
  const tid = req.tenant!.tenantId;
  const uid = req.user!.id;

  const effectiveSmtpUser = d.smtpUser?.trim() || d.email.trim().toLowerCase();
  if (d.verifySmtp && d.provider !== 'LOCAL' && d.smtpHost) {
    try {
      const transport = nodemailer.createTransport({
        host: d.smtpHost,
        port: d.smtpPort,
        secure: d.smtpPort === 465,
        auth: effectiveSmtpUser && d.smtpPass ? { user: effectiveSmtpUser, pass: d.smtpPass } : undefined,
      });
      await transport.verify();
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      const isAppPass = msg.includes('534-5.7.9') || msg.includes('Application-specific password');
      res.status(400).json({
        error: isAppPass
          ? 'Gmail requires a 16-character Google App Password (not your regular password). Generate one at myaccount.google.com/apppasswords, or use "CRM Built-in Mail".'
          : `SMTP login failed: ${msg || 'Check host, port, and password'}`,
      });
      return;
    }
  }

  const [existing] = await queryRows<RowDataPacket[]>(
    `SELECT smtp_pass FROM crm_mail_accounts WHERE tenant_id = ? AND user_id = ?`,
    [tid, uid]
  );
  const passwordToStore = d.smtpPass ? d.smtpPass : existing?.smtp_pass ?? null;

  await execSql(
    `INSERT INTO crm_mail_accounts (tenant_id, user_id, email, display_name, provider, smtp_host, smtp_port, smtp_user, smtp_pass, is_connected)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, TRUE)
     ON DUPLICATE KEY UPDATE
       email = VALUES(email),
       display_name = VALUES(display_name),
       provider = VALUES(provider),
       smtp_host = VALUES(smtp_host),
       smtp_port = VALUES(smtp_port),
       smtp_user = VALUES(smtp_user),
       smtp_pass = VALUES(smtp_pass),
       is_connected = TRUE`,
    [
      tid,
      uid,
      d.email.trim().toLowerCase(),
      d.displayName.trim(),
      d.provider,
      d.smtpHost?.trim() || null,
      d.smtpPort,
      d.smtpUser?.trim() || d.email.trim().toLowerCase(),
      passwordToStore,
    ]
  );

  await seedStarterThreadsIfEmpty(tid, d.email.trim().toLowerCase(), uid);

  await recordAudit({
    tenantId: tid,
    userId: uid,
    moduleCode: 'crm',
    action: 'CRM_MAIL_LOGIN',
    entityType: 'crm_mail_accounts',
    newValues: { email: d.email, provider: d.provider },
    req,
  });

  const [saved] = await queryRows<RowDataPacket[]>(
    `SELECT id, email, display_name, provider, smtp_host, smtp_port, smtp_user, is_connected, updated_at
     FROM crm_mail_accounts WHERE tenant_id = ? AND user_id = ?`,
    [tid, uid]
  );
  res.json(saved);
});

router.delete('/account', requirePermission('crm.view', 'crm.manage'), async (req: AuthenticatedRequest, res: Response) => {
  await execSql(`DELETE FROM crm_mail_accounts WHERE tenant_id = ? AND user_id = ?`, [
    req.tenant!.tenantId,
    req.user!.id,
  ]);
  res.json({ ok: true });
});

router.post('/sync', requirePermission('crm.view'), async (req: AuthenticatedRequest, res: Response) => {
  const tid = req.tenant!.tenantId;
  const uid = req.user!.id;
  const [account] = await queryRows<RowDataPacket[]>(
    `SELECT * FROM crm_mail_accounts WHERE tenant_id = ? AND user_id = ?`,
    [tid, uid]
  );
  if (!account || account.provider !== 'GMAIL_OAUTH' || !account.oauth_access_token) {
    res.json({ imported: 0 });
    return;
  }
  const imported = await syncGmailLast50(
    tid,
    uid,
    String(account.email),
    String(account.oauth_access_token),
    account.oauth_refresh_token ? String(account.oauth_refresh_token) : null
  );
  res.json({ imported });
});

// ===================== THREADS, TAGS & SORTING =====================
router.get('/threads', requirePermission('crm.view'), async (req: AuthenticatedRequest, res: Response) => {
  const tid = req.tenant!.tenantId;
  const search = String(req.query.search || '').trim().toLowerCase();
  const tag = String(req.query.tag || '').trim();
  const sort = String(req.query.sort || 'newest');
  const starredOnly = req.query.starred === '1';

  const rows = await queryRows<RowDataPacket[]>(
    `SELECT t.*,
            l.status AS lead_status,
            c.company_name AS client_name,
            (SELECT m.body FROM crm_mail_messages m WHERE m.thread_id = t.id ORDER BY m.created_at DESC, m.id DESC LIMIT 1) AS last_message,
            (SELECT m.direction FROM crm_mail_messages m WHERE m.thread_id = t.id ORDER BY m.created_at DESC, m.id DESC LIMIT 1) AS last_direction,
            (SELECT COUNT(*) FROM crm_mail_attachments a JOIN crm_mail_messages m ON m.id = a.message_id WHERE m.thread_id = t.id) AS attachment_count
     FROM crm_mail_threads t
     LEFT JOIN crm_leads l ON l.tenant_id = t.tenant_id AND l.id = t.lead_id
     LEFT JOIN crm_clients c ON c.tenant_id = t.tenant_id AND c.id = t.client_id
     WHERE t.tenant_id = ?
     ORDER BY t.last_message_at DESC`,
    [tid]
  );

  let mapped: Array<Record<string, unknown> & { tags: string[] }> = rows.map((r) => ({
    ...r,
    tags: parseTags(r.tags),
  }));

  if (search) {
    mapped = mapped.filter(
      (r) =>
        String(r.contact_name).toLowerCase().includes(search) ||
        String(r.contact_email).toLowerCase().includes(search) ||
        String(r.subject).toLowerCase().includes(search) ||
        String(r.last_message || '').toLowerCase().includes(search) ||
        r.tags.some((tg) => tg.toLowerCase().includes(search))
    );
  }

  if (tag) {
    mapped = mapped.filter((r) => r.tags.some((tg) => tg.toLowerCase() === tag.toLowerCase()));
  }

  if (starredOnly) {
    mapped = mapped.filter((r) => Boolean(r.is_starred));
  }

  if (sort === 'oldest') {
    mapped.sort(
      (a, b) => new Date(String(a.last_message_at)).getTime() - new Date(String(b.last_message_at)).getTime()
    );
  } else if (sort === 'tag') {
    mapped.sort((a, b) => (a.tags[0] || 'zzz').localeCompare(b.tags[0] || 'zzz'));
  } else if (sort === 'unread') {
    mapped.sort((a, b) => Number(b.unread_count) - Number(a.unread_count));
  } else if (sort === 'starred') {
    mapped.sort((a, b) => Number(Boolean(b.is_starred)) - Number(Boolean(a.is_starred)));
  }

  res.json(mapped);
});

router.patch('/threads/:id/tags', requirePermission('crm.view', 'crm.manage'), async (req: AuthenticatedRequest, res: Response) => {
  const threadId = Number(req.params.id);
  const parsed = z.object({ tags: z.array(z.string().min(1).max(40)).max(15) }).safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.flatten() });
    return;
  }
  const cleanTags = Array.from(new Set(parsed.data.tags.map((t) => t.trim()).filter(Boolean)));
  await execSql(`UPDATE crm_mail_threads SET tags = ? WHERE tenant_id = ? AND id = ?`, [
    JSON.stringify(cleanTags),
    req.tenant!.tenantId,
    threadId,
  ]);
  res.json({ tags: cleanTags });
});

// ===================== MESSAGES & ATTACHMENTS =====================
router.get('/threads/:id/messages', requirePermission('crm.view'), async (req: AuthenticatedRequest, res: Response) => {
  const tid = req.tenant!.tenantId;
  const threadId = Number(req.params.id);

  await execSql(`UPDATE crm_mail_threads SET unread_count = 0 WHERE tenant_id = ? AND id = ?`, [tid, threadId]);

  const messages = await queryRows<RowDataPacket[]>(
    `SELECT m.*, u.full_name AS sent_by_name,
            rm.body AS reply_to_body, rm.sender_email AS reply_to_sender
     FROM crm_mail_messages m
     LEFT JOIN users u ON u.id = m.sent_by
     LEFT JOIN crm_mail_messages rm ON rm.id = m.reply_to_id
     WHERE m.tenant_id = ? AND m.thread_id = ?
     ORDER BY m.created_at ASC, m.id ASC`,
    [tid, threadId]
  );

  const attachments = await queryRows<RowDataPacket[]>(
    `SELECT a.*
     FROM crm_mail_attachments a
     JOIN crm_mail_messages m ON m.id = a.message_id
     WHERE a.tenant_id = ? AND m.thread_id = ?`,
    [tid, threadId]
  );

  const attByMsg = new Map<number, Record<string, unknown>[]>();
  for (const a of attachments) {
    const list = attByMsg.get(Number(a.message_id)) || [];
    list.push({ ...a, file_url: signedFileUrl(String(a.file_path)) });
    attByMsg.set(Number(a.message_id), list);
  }

  res.json(
    messages.map((m) => ({
      ...m,
      attachments: attByMsg.get(Number(m.id)) || [],
    }))
  );
});

router.post(
  '/send',
  requirePermission('crm.view', 'crm.manage'),
  upload.array('files', 10),
  enforceStorageLimit,
  async (req: AuthenticatedRequest, res: Response) => {
    const tid = req.tenant!.tenantId;
    const uid = req.user!.id;

    const schema = z.object({
      threadId: z.coerce.number().int().positive().optional(),
      toEmail: z.string().email().optional(),
      contactName: z.string().max(150).optional(),
      subject: z.string().min(1).max(255),
      body: z.string().min(1),
      replyToId: z.coerce.number().int().positive().optional(),
      existingDocIds: z.string().optional(),
      tags: z.string().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    const d = parsed.data;

    const [account] = await queryRows<RowDataPacket[]>(
      `SELECT * FROM crm_mail_accounts WHERE tenant_id = ? AND user_id = ?`,
      [tid, uid]
    );
    const senderEmail = account?.email ? String(account.email) : req.user!.email;

    let threadId = d.threadId ?? null;
    let recipientEmail = d.toEmail?.trim().toLowerCase() || '';
    let leadId: number | null = null;

    if (threadId) {
      const [thread] = await queryRows<RowDataPacket[]>(
        `SELECT * FROM crm_mail_threads WHERE tenant_id = ? AND id = ?`,
        [tid, threadId]
      );
      if (!thread) {
        res.status(404).json({ error: 'Mail thread not found' });
        return;
      }
      recipientEmail = String(thread.contact_email);
      leadId = thread.lead_id ? Number(thread.lead_id) : null;
    } else {
      if (!recipientEmail) {
        res.status(400).json({ error: 'Recipient email is required for a new mail' });
        return;
      }
      const [lead] = await queryRows<RowDataPacket[]>(
        `SELECT id, contact_person, company_name FROM crm_leads WHERE tenant_id = ? AND LOWER(email) = ? LIMIT 1`,
        [tid, recipientEmail]
      );
      const [client] = await queryRows<RowDataPacket[]>(
        `SELECT id, company_name FROM crm_clients WHERE tenant_id = ? AND LOWER(email) = ? LIMIT 1`,
        [tid, recipientEmail]
      );
      leadId = lead ? Number(lead.id) : null;
      const clientId = client ? Number(client.id) : null;
      const contactName =
        d.contactName?.trim() ||
        (lead?.contact_person
          ? String(lead.contact_person)
          : lead?.company_name
          ? String(lead.company_name)
          : client?.company_name
          ? String(client.company_name)
          : recipientEmail.split('@')[0]);
      const initTags = d.tags ? parseTags(d.tags) : [];

      const tRes = await execSql(
        `INSERT INTO crm_mail_threads (tenant_id, contact_name, contact_email, subject, lead_id, client_id, tags, last_message_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, UTC_TIMESTAMP())`,
        [tid, contactName, recipientEmail, d.subject.trim(), leadId, clientId, JSON.stringify(initTags)]
      );
      threadId = tRes.insertId;
    }

    const files = (req.files as Express.Multer.File[] | undefined) || [];
    let existingDocs: RowDataPacket[] = [];
    if (d.existingDocIds) {
      const ids = parseTags(d.existingDocIds).map(Number).filter((n) => Number.isFinite(n) && n > 0);
      if (ids.length > 0) {
        existingDocs = await queryRows<RowDataPacket[]>(
          `SELECT id, document_name, file_path, file_type, file_size FROM crm_documents WHERE tenant_id = ? AND id IN (?)`,
          [tid, ids]
        );
      }
    }

    let smtpStatus = 'SAVED_IN_CRM';
    if (account?.provider === 'GMAIL_OAUTH' && env.googleOAuth.clientId && account.oauth_refresh_token) {
      try {
        const transport = nodemailer.createTransport({
          service: 'gmail',
          auth: {
            type: 'OAuth2',
            user: senderEmail,
            clientId: env.googleOAuth.clientId,
            clientSecret: env.googleOAuth.clientSecret,
            refreshToken: String(account.oauth_refresh_token),
            accessToken: account.oauth_access_token ? String(account.oauth_access_token) : undefined,
          },
        });
        const mailAttachments = [
          ...files.map((f) => ({ filename: f.originalname, path: f.path })),
          ...existingDocs
            .map((doc) => {
              const abs = path.resolve(process.cwd(), String(doc.file_path).replace(/^\/+/, ''));
              return fs.existsSync(abs) ? { filename: String(doc.document_name), path: abs } : null;
            })
            .filter(Boolean) as { filename: string; path: string }[],
        ];
        await transport.sendMail({
          from: `"${account.display_name}" <${senderEmail}>`,
          to: recipientEmail,
          subject: d.subject.trim(),
          text: d.body,
          attachments: mailAttachments,
        });
        smtpStatus = 'SENT_GMAIL_OAUTH';
      } catch (err) {
        smtpStatus = 'OAUTH_FAILED';
        console.error('CRM Mail Gmail OAuth send error:', err);
      }
    } else if (account?.smtp_host) {
      try {
        const transport = nodemailer.createTransport({
          host: String(account.smtp_host),
          port: Number(account.smtp_port || 587),
          secure: Number(account.smtp_port) === 465,
          auth:
            account.smtp_user && account.smtp_pass
              ? { user: String(account.smtp_user), pass: String(account.smtp_pass) }
              : undefined,
        });
        const mailAttachments = [
          ...files.map((f) => ({ filename: f.originalname, path: f.path })),
          ...existingDocs
            .map((doc) => {
              const abs = path.resolve(process.cwd(), String(doc.file_path).replace(/^\/+/, ''));
              return fs.existsSync(abs) ? { filename: String(doc.document_name), path: abs } : null;
            })
            .filter(Boolean) as { filename: string; path: string }[],
        ];
        await transport.sendMail({
          from: `"${account.display_name}" <${senderEmail}>`,
          to: recipientEmail,
          subject: d.subject.trim(),
          text: d.body,
          attachments: mailAttachments,
        });
        smtpStatus = 'SENT_SMTP';
      } catch (err) {
        smtpStatus = 'SMTP_FAILED';
        console.error('CRM Mail SMTP send error:', err);
      }
    }

    const mRes = await execSql(
      `INSERT INTO crm_mail_messages
       (tenant_id, thread_id, direction, sender_email, recipient_email, subject, body, reply_to_id, sent_by, smtp_status)
       VALUES (?, ?, 'OUTBOUND', ?, ?, ?, ?, ?, ?, ?)`,
      [tid, threadId, senderEmail, recipientEmail, d.subject.trim(), d.body, d.replyToId ?? null, uid, smtpStatus]
    );
    const messageId = mRes.insertId;

    for (const f of files) {
      await execSql(
        `INSERT INTO crm_mail_attachments (tenant_id, message_id, file_name, file_path, file_type, file_size)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [tid, messageId, f.originalname, `/uploads/${f.filename}`, f.mimetype, f.size]
      );
    }
    for (const doc of existingDocs) {
      await execSql(
        `INSERT INTO crm_mail_attachments (tenant_id, message_id, file_name, file_path, file_type, file_size, saved_document_id)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [tid, messageId, doc.document_name, doc.file_path, doc.file_type, doc.file_size, doc.id]
      );
    }

    await execSql(`UPDATE crm_mail_threads SET last_message_at = UTC_TIMESTAMP() WHERE tenant_id = ? AND id = ?`, [
      tid,
      threadId,
    ]);

    if (leadId) {
      await execSql(
        `INSERT INTO crm_lead_activities (tenant_id, lead_id, user_id, activity_type, description, activity_date)
         VALUES (?, ?, ?, 'EMAIL', ?, UTC_TIMESTAMP())`,
        [tid, leadId, uid, `[Mail] ${d.subject.trim()}: ${d.body.slice(0, 200)}`]
      );
    }

    res.status(201).json({ threadId, messageId, smtpStatus });
  }
);

// ===================== BULK MAIL SEND =====================
router.post(
  '/bulk-send',
  requirePermission('crm.view', 'crm.manage'),
  upload.array('files', 10),
  enforceStorageLimit,
  async (req: AuthenticatedRequest, res: Response) => {
    const tid = req.tenant!.tenantId;
    const uid = req.user!.id;
    const schema = z.object({
      recipients: z.string().min(2),
      subject: z.string().min(1).max(255),
      body: z.string().min(1),
      existingDocIds: z.string().optional(),
      tags: z.string().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }

    let recipientList: Array<{ email: string; name?: string }> = [];
    try {
      const raw = JSON.parse(parsed.data.recipients);
      if (Array.isArray(raw)) {
        recipientList = raw
          .map((r) =>
            typeof r === 'string'
              ? { email: r.trim().toLowerCase() }
              : { email: String(r.email || '').trim().toLowerCase(), name: r.name ? String(r.name).trim() : undefined }
          )
          .filter((r) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(r.email));
      }
    } catch {
      res.status(400).json({ error: 'Invalid recipients list' });
      return;
    }
    if (recipientList.length === 0) {
      res.status(400).json({ error: 'Select at least one valid recipient email' });
      return;
    }

    const [account] = await queryRows<RowDataPacket[]>(
      `SELECT * FROM crm_mail_accounts WHERE tenant_id = ? AND user_id = ?`,
      [tid, uid]
    );
    const senderEmail = account?.email ? String(account.email) : req.user!.email;
    const files = (req.files as Express.Multer.File[] | undefined) || [];
    let existingDocs: RowDataPacket[] = [];
    if (parsed.data.existingDocIds) {
      const ids = parseTags(parsed.data.existingDocIds).map(Number).filter((n) => Number.isFinite(n) && n > 0);
      if (ids.length > 0) {
        existingDocs = await queryRows<RowDataPacket[]>(
          `SELECT id, document_name, file_path, file_type, file_size FROM crm_documents WHERE tenant_id = ? AND id IN (?)`,
          [tid, ids]
        );
      }
    }
    const initTags = parsed.data.tags ? parseTags(parsed.data.tags) : [];

    let transport: ReturnType<typeof nodemailer.createTransport> | null = null;
    if (account?.provider === 'GMAIL_OAUTH' && env.googleOAuth.clientId && account.oauth_refresh_token) {
      transport = nodemailer.createTransport({
        service: 'gmail',
        auth: {
          type: 'OAuth2',
          user: senderEmail,
          clientId: env.googleOAuth.clientId,
          clientSecret: env.googleOAuth.clientSecret,
          refreshToken: String(account.oauth_refresh_token),
          accessToken: account.oauth_access_token ? String(account.oauth_access_token) : undefined,
        },
      });
    } else if (account?.smtp_host) {
      transport = nodemailer.createTransport({
        host: String(account.smtp_host),
        port: Number(account.smtp_port || 587),
        secure: Number(account.smtp_port) === 465,
        auth:
          account.smtp_user && account.smtp_pass
            ? { user: String(account.smtp_user), pass: String(account.smtp_pass) }
            : undefined,
      });
    }

    const mailAttachments = [
      ...files.map((f) => ({ filename: f.originalname, path: f.path })),
      ...existingDocs
        .map((doc) => {
          const abs = path.resolve(process.cwd(), String(doc.file_path).replace(/^\/+/, ''));
          return fs.existsSync(abs) ? { filename: String(doc.document_name), path: abs } : null;
        })
        .filter(Boolean) as { filename: string; path: string }[],
    ];

    let sentCount = 0;
    let failedCount = 0;

    for (const rec of recipientList) {
      const [lead] = await queryRows<RowDataPacket[]>(
        `SELECT id, contact_person, company_name FROM crm_leads WHERE tenant_id = ? AND LOWER(email) = ? LIMIT 1`,
        [tid, rec.email]
      );
      const [client] = await queryRows<RowDataPacket[]>(
        `SELECT id, company_name FROM crm_clients WHERE tenant_id = ? AND LOWER(email) = ? LIMIT 1`,
        [tid, rec.email]
      );
      const leadId = lead ? Number(lead.id) : null;
      const clientId = client ? Number(client.id) : null;
      const contactName =
        rec.name ||
        (lead?.contact_person ? String(lead.contact_person) : lead?.company_name ? String(lead.company_name) : client?.company_name ? String(client.company_name) : rec.email.split('@')[0]);

      const [existingThread] = await queryRows<RowDataPacket[]>(
        `SELECT id, tags FROM crm_mail_threads WHERE tenant_id = ? AND LOWER(contact_email) = ? LIMIT 1`,
        [tid, rec.email]
      );
      let threadId = existingThread ? Number(existingThread.id) : null;
      if (!threadId) {
        const tRes = await execSql(
          `INSERT INTO crm_mail_threads (tenant_id, contact_name, contact_email, subject, lead_id, client_id, tags, last_message_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, UTC_TIMESTAMP())`,
          [tid, contactName, rec.email, parsed.data.subject.trim(), leadId, clientId, JSON.stringify(initTags)]
        );
        threadId = tRes.insertId;
      } else {
        const mergedTags = Array.from(new Set([...parseTags(existingThread.tags), ...initTags]));
        await execSql(
          `UPDATE crm_mail_threads SET tags = ?, last_message_at = UTC_TIMESTAMP() WHERE tenant_id = ? AND id = ?`,
          [JSON.stringify(mergedTags), tid, threadId]
        );
      }

      const personalBody = parsed.data.body.replace(/\{\{name\}\}/gi, contactName);
      let smtpStatus = 'SAVED_IN_CRM';
      if (transport) {
        try {
          await transport.sendMail({
            from: `"${account.display_name}" <${senderEmail}>`,
            to: rec.email,
            subject: parsed.data.subject.trim(),
            text: personalBody,
            attachments: mailAttachments,
          });
          smtpStatus = account?.provider === 'GMAIL_OAUTH' ? 'SENT_GMAIL_OAUTH' : 'SENT_SMTP';
          sentCount++;
        } catch (err) {
          smtpStatus = 'SMTP_FAILED';
          failedCount++;
          console.error('Bulk mail error for', rec.email, err);
        }
      } else {
        sentCount++;
      }

      const mRes = await execSql(
        `INSERT INTO crm_mail_messages
         (tenant_id, thread_id, direction, sender_email, recipient_email, subject, body, sent_by, smtp_status)
         VALUES (?, ?, 'OUTBOUND', ?, ?, ?, ?, ?, ?)`,
        [tid, threadId, senderEmail, rec.email, parsed.data.subject.trim(), personalBody, uid, smtpStatus]
      );
      const messageId = mRes.insertId;
      for (const f of files) {
        await execSql(
          `INSERT INTO crm_mail_attachments (tenant_id, message_id, file_name, file_path, file_type, file_size)
           VALUES (?, ?, ?, ?, ?, ?)`,
          [tid, messageId, f.originalname, `/uploads/${f.filename}`, f.mimetype, f.size]
        );
      }
      for (const doc of existingDocs) {
        await execSql(
          `INSERT INTO crm_mail_attachments (tenant_id, message_id, file_name, file_path, file_type, file_size, saved_document_id)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
          [tid, messageId, doc.document_name, doc.file_path, doc.file_type, doc.file_size, doc.id]
        );
      }
      if (leadId) {
        await execSql(
          `INSERT INTO crm_lead_activities (tenant_id, lead_id, user_id, activity_type, description, activity_date)
           VALUES (?, ?, ?, 'EMAIL', ?, UTC_TIMESTAMP())`,
          [tid, leadId, uid, `[Bulk Mail] ${parsed.data.subject.trim()}`]
        );
      }
    }

    res.status(201).json({ sentCount, failedCount, total: recipientList.length });
  }
);

// ===================== FOLLOW-UP ON MAIL =====================
router.post('/threads/:id/followup', requirePermission('crm.view', 'crm.manage'), async (req: AuthenticatedRequest, res: Response) => {
  const tid = req.tenant!.tenantId;
  const uid = req.user!.id;
  const threadId = Number(req.params.id);

  const schema = z.object({
    followupAt: z.string().min(1),
    note: z.string().min(1).max(1000),
    leadId: z.coerce.number().int().positive().optional().nullable(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.flatten() });
    return;
  }

  const [thread] = await queryRows<RowDataPacket[]>(
    `SELECT * FROM crm_mail_threads WHERE tenant_id = ? AND id = ?`,
    [tid, threadId]
  );
  if (!thread) {
    res.status(404).json({ error: 'Mail thread not found' });
    return;
  }

  const followupUtc = toMySqlUtcDatetime(new Date(parsed.data.followupAt));
  const leadId = parsed.data.leadId ?? (thread.lead_id ? Number(thread.lead_id) : null);

  await execSql(
    `INSERT INTO crm_mail_messages
     (tenant_id, thread_id, direction, sender_email, recipient_email, subject, body, sent_by, followup_at, smtp_status)
     VALUES (?, ?, 'FOLLOWUP', ?, ?, ?, ?, ?, ?, 'FOLLOWUP_SCHEDULED')`,
    [
      tid,
      threadId,
      req.user!.email,
      thread.contact_email,
      `Follow-up: ${thread.subject}`,
      parsed.data.note.trim(),
      uid,
      followupUtc,
    ]
  );

  await execSql(`UPDATE crm_mail_threads SET last_message_at = UTC_TIMESTAMP() WHERE tenant_id = ? AND id = ?`, [
    tid,
    threadId,
  ]);

  if (leadId) {
    await execSql(
      `INSERT INTO crm_lead_activities (tenant_id, lead_id, user_id, activity_type, description, activity_date, next_followup)
       VALUES (?, ?, ?, 'FOLLOW_UP', ?, UTC_TIMESTAMP(), ?)`,
      [tid, leadId, uid, parsed.data.note.trim(), followupUtc]
    );
    await execSql(`UPDATE crm_leads SET next_followup = ? WHERE tenant_id = ? AND id = ?`, [followupUtc, tid, leadId]);
  }

  await notify(tid, [uid], {
    title: 'Mail Follow-up Scheduled',
    message: `Follow-up for ${thread.contact_name} (${thread.contact_email}): ${parsed.data.note.trim()}`,
    about: 'lead',
    aboutId: leadId || threadId,
  });

  res.status(201).json({ ok: true });
});

// ===================== SAVE ATTACHMENT TO CRM DOCUMENTS =====================
router.post(
  '/attachments/:id/save-to-crm',
  requirePermission('crm.view', 'crm.manage'),
  async (req: AuthenticatedRequest, res: Response) => {
    const tid = req.tenant!.tenantId;
    const uid = req.user!.id;
    const attId = Number(req.params.id);
    const visibility = req.body?.visibility === 'CLIENT' ? 'CLIENT' : 'INTERNAL';

    const [att] = await queryRows<RowDataPacket[]>(
      `SELECT a.*, m.thread_id, t.client_id
       FROM crm_mail_attachments a
       JOIN crm_mail_messages m ON m.id = a.message_id
       JOIN crm_mail_threads t ON t.id = m.thread_id
       WHERE a.tenant_id = ? AND a.id = ?`,
      [tid, attId]
    );
    if (!att) {
      res.status(404).json({ error: 'Attachment not found' });
      return;
    }

    if (att.saved_document_id) {
      res.json({ documentId: Number(att.saved_document_id), alreadySaved: true });
      return;
    }

    const docRes = await execSql(
      `INSERT INTO crm_documents
       (tenant_id, document_name, file_path, file_type, file_size, uploaded_by, client_id, project_id, visibility)
       VALUES (?, ?, ?, ?, ?, ?, ?, NULL, ?)`,
      [
        tid,
        String(req.body?.documentName || att.file_name),
        att.file_path,
        att.file_type || 'application/octet-stream',
        Number(att.file_size || 0),
        uid,
        att.client_id ?? null,
        visibility,
      ]
    );

    await execSql(`UPDATE crm_mail_attachments SET saved_document_id = ? WHERE tenant_id = ? AND id = ?`, [
      docRes.insertId,
      tid,
      attId,
    ]);

    res.status(201).json({ documentId: docRes.insertId });
  }
);

// ===================== STARRED THREADS & MESSAGES =====================
router.patch('/threads/:id/star', requirePermission('crm.view'), async (req: AuthenticatedRequest, res: Response) => {
  const tid = req.tenant!.tenantId;
  const threadId = Number(req.params.id);
  await execSql(
    `UPDATE crm_mail_threads SET is_starred = NOT is_starred WHERE tenant_id = ? AND id = ?`,
    [tid, threadId]
  );
  const [row] = await queryRows<RowDataPacket[]>(
    `SELECT is_starred FROM crm_mail_threads WHERE tenant_id = ? AND id = ?`,
    [tid, threadId]
  );
  res.json({ is_starred: Boolean(row?.is_starred) });
});

router.patch('/messages/:id/star', requirePermission('crm.view'), async (req: AuthenticatedRequest, res: Response) => {
  const tid = req.tenant!.tenantId;
  const msgId = Number(req.params.id);
  await execSql(
    `UPDATE crm_mail_messages SET is_starred = NOT is_starred WHERE tenant_id = ? AND id = ?`,
    [tid, msgId]
  );
  const [row] = await queryRows<RowDataPacket[]>(
    `SELECT is_starred FROM crm_mail_messages WHERE tenant_id = ? AND id = ?`,
    [tid, msgId]
  );
  res.json({ is_starred: Boolean(row?.is_starred) });
});

// ===================== MAIL TEMPLATES =====================
router.get('/templates', requirePermission('crm.view'), async (req: AuthenticatedRequest, res: Response) => {
  const tid = req.tenant!.tenantId;
  const uid = req.user!.id;
  let rows = await queryRows<RowDataPacket[]>(
    `SELECT * FROM crm_mail_templates WHERE tenant_id = ? ORDER BY id DESC`,
    [tid]
  );
  if (rows.length === 0) {
    const defaults = [
      {
        title: 'Commercial Proposal',
        subject: 'Commercial Proposal & Pricing — {{Company}}',
        body: 'Hi,\n\nPlease find attached our commercial proposal with GST breakdown and delivery timeline.\n\nLet us know a convenient time to discuss.\n\nBest regards,',
      },
      {
        title: 'Demo Follow-up',
        subject: 'Thank you for joining the product demo',
        body: 'Hi,\n\nThank you for your time during the walkthrough today. As discussed, please share your feedback so we can proceed with onboarding.\n\nBest regards,',
      },
      {
        title: 'Payment / GST Invoice Reminder',
        subject: 'Gentle Reminder: GST Invoice Due',
        body: 'Hi,\n\nThis is a gentle reminder regarding the attached GST invoice. Please let us know once processed.\n\nThank you!',
      },
    ];
    for (const tpl of defaults) {
      await execSql(
        `INSERT INTO crm_mail_templates (tenant_id, title, subject, body, created_by) VALUES (?, ?, ?, ?, ?)`,
        [tid, tpl.title, tpl.subject, tpl.body, uid]
      );
    }
    rows = await queryRows<RowDataPacket[]>(
      `SELECT * FROM crm_mail_templates WHERE tenant_id = ? ORDER BY id DESC`,
      [tid]
    );
  }
  res.json(rows);
});

router.post('/templates', requirePermission('crm.view', 'crm.manage'), async (req: AuthenticatedRequest, res: Response) => {
  const parsed = z
    .object({ title: z.string().min(1).max(150), subject: z.string().min(1).max(255), body: z.string().min(1) })
    .safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.flatten() });
    return;
  }
  const r = await execSql(
    `INSERT INTO crm_mail_templates (tenant_id, title, subject, body, created_by) VALUES (?, ?, ?, ?, ?)`,
    [req.tenant!.tenantId, parsed.data.title.trim(), parsed.data.subject.trim(), parsed.data.body, req.user!.id]
  );
  res.status(201).json({ id: r.insertId });
});

router.patch('/templates/:id', requirePermission('crm.view', 'crm.manage'), async (req: AuthenticatedRequest, res: Response) => {
  const parsed = z
    .object({ title: z.string().min(1).max(150), subject: z.string().min(1).max(255), body: z.string().min(1) })
    .safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.flatten() });
    return;
  }
  await execSql(
    `UPDATE crm_mail_templates SET title = ?, subject = ?, body = ? WHERE tenant_id = ? AND id = ?`,
    [parsed.data.title.trim(), parsed.data.subject.trim(), parsed.data.body, req.tenant!.tenantId, Number(req.params.id)]
  );
  res.json({ ok: true });
});

router.delete('/templates/:id', requirePermission('crm.view', 'crm.manage'), async (req: AuthenticatedRequest, res: Response) => {
  await execSql(`DELETE FROM crm_mail_templates WHERE tenant_id = ? AND id = ?`, [
    req.tenant!.tenantId,
    Number(req.params.id),
  ]);
  res.json({ ok: true });
});

export default router;
