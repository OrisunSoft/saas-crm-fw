import { Router, Response } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import multer from 'multer';
import { z } from 'zod';
import { ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import { execSql, queryRows } from '../config/db.js';
import { env } from '../config/env.js';
import {
  requireAuth,
  requireModule,
  requirePermission,
  requireTenant,
} from '../middleware/auth.js';
import { buildEmployeeScopeFilter } from '../utils/scope.js';
import { signedFileUrl } from '../utils/files.js';
import { AuthenticatedRequest } from '../types/auth.js';

const router = Router();
router.use(requireAuth, requireTenant, requireModule('attendance'));

const CALLS_DIR = path.join(env.uploadDir, 'calls');
fs.mkdirSync(CALLS_DIR, { recursive: true });

const callAudioUpload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, CALLS_DIR),
    filename: (_req, file, cb) => {
      const ext = path.extname(file.originalname || '.webm').toLowerCase() || '.webm';
      const safeExt = ['.webm', '.mp3', '.m4a', '.wav', '.ogg', '.mp4'].includes(ext) ? ext : '.webm';
      cb(null, `${Date.now()}-${crypto.randomBytes(6).toString('hex')}${safeExt}`);
    },
  }),
  limits: { fileSize: 15 * 1024 * 1024 },
});

let tablesReady = false;
async function ensureTrackerTables() {
  if (tablesReady) return;
  await execSql(`
    CREATE TABLE IF NOT EXISTS employee_tracking_consent (
      id INT AUTO_INCREMENT PRIMARY KEY,
      tenant_id INT NOT NULL,
      employee_id INT NOT NULL,
      consent_given TINYINT(1) NOT NULL DEFAULT 0,
      app_usage_allowed TINYINT(1) NOT NULL DEFAULT 0,
      call_recording_allowed TINYINT(1) NOT NULL DEFAULT 0,
      tracking_active TINYINT(1) NOT NULL DEFAULT 0,
      disclosure_version VARCHAR(32) NOT NULL DEFAULT 'v1',
      consented_at DATETIME NULL,
      stopped_at DATETIME NULL,
      updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      UNIQUE KEY uq_tracker_consent (tenant_id, employee_id)
    )
  `);
  await execSql(`
    CREATE TABLE IF NOT EXISTS app_usage_logs (
      id INT AUTO_INCREMENT PRIMARY KEY,
      tenant_id INT NOT NULL,
      employee_id INT NOT NULL,
      app_name VARCHAR(120) NOT NULL,
      package_name VARCHAR(160) NULL,
      category ENUM('SOCIAL', 'VIDEO', 'WORK', 'OTHER') NOT NULL DEFAULT 'OTHER',
      minutes_spent INT NOT NULL DEFAULT 0,
      log_date DATE NOT NULL,
      recorded_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      INDEX idx_app_usage_lookup (tenant_id, log_date, employee_id)
    )
  `);
  await execSql(`
    CREATE TABLE IF NOT EXISTS sales_call_logs (
      id INT AUTO_INCREMENT PRIMARY KEY,
      tenant_id INT NOT NULL,
      employee_id INT NOT NULL,
      customer_name VARCHAR(150) NULL,
      phone_number VARCHAR(32) NOT NULL,
      call_direction ENUM('OUTBOUND', 'INBOUND') NOT NULL DEFAULT 'OUTBOUND',
      duration_seconds INT NOT NULL DEFAULT 0,
      started_at DATETIME NULL,
      ended_at DATETIME NULL,
      outcome VARCHAR(80) NULL,
      notes TEXT NULL,
      recording_file VARCHAR(255) NULL,
      recorded_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      INDEX idx_sales_calls_lookup (tenant_id, recorded_at, employee_id)
    )
  `);
  // Ensure columns exist if table was already created earlier
  await execSql(`ALTER TABLE sales_call_logs ADD COLUMN IF NOT EXISTS started_at DATETIME NULL`).catch(() => {});
  await execSql(`ALTER TABLE sales_call_logs ADD COLUMN IF NOT EXISTS ended_at DATETIME NULL`).catch(() => {});
  tablesReady = true;
}

/** Employee: get own tracking consent & today's logs */
router.get('/my-status', async (req: AuthenticatedRequest, res: Response) => {
  await ensureTrackerTables();
  const tid = req.tenant!.tenantId;
  const empId = req.tenant!.employeeId;
  if (!empId) {
    res.json({ consent: null, appUsage: [], salesCalls: [] });
    return;
  }

  const [consent] = await queryRows<RowDataPacket[]>(
    `SELECT * FROM employee_tracking_consent WHERE tenant_id = ? AND employee_id = ? LIMIT 1`,
    [tid, empId]
  );

  const appUsage = await queryRows<RowDataPacket[]>(
    `SELECT id, app_name, package_name, category, minutes_spent, log_date, recorded_at
     FROM app_usage_logs
     WHERE tenant_id = ? AND employee_id = ? AND log_date = CURDATE()
     ORDER BY minutes_spent DESC, id DESC`,
    [tid, empId]
  );

  const salesCalls = await queryRows<RowDataPacket[]>(
    `SELECT id, customer_name, phone_number, call_direction, duration_seconds, started_at, ended_at, outcome, notes, recording_file, recorded_at
     FROM sales_call_logs
     WHERE tenant_id = ? AND employee_id = ?
     ORDER BY id DESC
     LIMIT 30`,
    [tid, empId]
  );

  res.json({
    consent: consent
      ? {
          consentGiven: Boolean(consent.consent_given),
          appUsageAllowed: Boolean(consent.app_usage_allowed),
          callRecordingAllowed: Boolean(consent.call_recording_allowed),
          trackingActive: Boolean(consent.tracking_active),
          consentedAt: consent.consented_at,
          stoppedAt: consent.stopped_at,
        }
      : {
          consentGiven: false,
          appUsageAllowed: false,
          callRecordingAllowed: false,
          trackingActive: false,
          consentedAt: null,
          stoppedAt: null,
        },
    appUsage,
    salesCalls: salesCalls.map((c) => ({
      ...c,
      recording_file: signedFileUrl(c.recording_file),
    })),
  });
});

/** Employee: explicitly Start or Stop consent-based tracking */
router.post('/consent', async (req: AuthenticatedRequest, res: Response) => {
  await ensureTrackerTables();
  const tid = req.tenant!.tenantId;
  const empId = req.tenant!.employeeId;
  if (!empId) {
    res.status(400).json({ error: 'Employee profile required to enable tracking' });
    return;
  }

  const schema = z.object({
    trackingActive: z.boolean(),
    consentGiven: z.boolean(),
    appUsageAllowed: z.boolean().default(true),
    callRecordingAllowed: z.boolean().default(true),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.flatten() });
    return;
  }
  const d = parsed.data;
  if (d.trackingActive && !d.consentGiven) {
    res.status(400).json({ error: 'Explicit employee consent is required before starting tracking' });
    return;
  }

  await execSql(
    `INSERT INTO employee_tracking_consent
     (tenant_id, employee_id, consent_given, app_usage_allowed, call_recording_allowed, tracking_active, consented_at, stopped_at)
     VALUES (?, ?, ?, ?, ?, ?, IF(? = 1, UTC_TIMESTAMP(), NULL), IF(? = 0, UTC_TIMESTAMP(), NULL))
     ON DUPLICATE KEY UPDATE
       consent_given = VALUES(consent_given),
       app_usage_allowed = VALUES(app_usage_allowed),
       call_recording_allowed = VALUES(call_recording_allowed),
       tracking_active = VALUES(tracking_active),
       consented_at = IF(VALUES(tracking_active) = 1, UTC_TIMESTAMP(), consented_at),
       stopped_at = IF(VALUES(tracking_active) = 0, UTC_TIMESTAMP(), NULL)`,
    [
      tid,
      empId,
      d.consentGiven ? 1 : 0,
      d.appUsageAllowed ? 1 : 0,
      d.callRecordingAllowed ? 1 : 0,
      d.trackingActive ? 1 : 0,
      d.trackingActive ? 1 : 0,
      d.trackingActive ? 1 : 0,
    ]
  );

  res.json({ ok: true, trackingActive: d.trackingActive });
});

/** Employee / Android Companion: log app usage (only accepted when trackingActive & appUsageAllowed) */
router.post('/app-usage', async (req: AuthenticatedRequest, res: Response) => {
  await ensureTrackerTables();
  const tid = req.tenant!.tenantId;
  const empId = req.tenant!.employeeId;
  if (!empId) {
    res.status(400).json({ error: 'Employee profile required' });
    return;
  }

  const [consent] = await queryRows<RowDataPacket[]>(
    `SELECT tracking_active, app_usage_allowed FROM employee_tracking_consent WHERE tenant_id = ? AND employee_id = ? LIMIT 1`,
    [tid, empId]
  );
  if (!consent || !consent.tracking_active || !consent.app_usage_allowed) {
    res.status(403).json({ error: 'App usage tracking is not active. Employee must tap Start Tracking first.' });
    return;
  }

  const itemSchema = z.object({
    appName: z.string().min(1).max(120),
    packageName: z.string().max(160).optional(),
    category: z.enum(['SOCIAL', 'VIDEO', 'WORK', 'OTHER']).optional(),
    minutesSpent: z.number().int().min(1).max(1440),
    logDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  });
  const bodySchema = z.object({
    entries: z.array(itemSchema).min(1).max(50),
  });
  const parsed = bodySchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.flatten() });
    return;
  }

  const inferCategory = (name: string): 'SOCIAL' | 'VIDEO' | 'WORK' | 'OTHER' => {
    const n = name.toLowerCase();
    if (/insta|facebook|fb|snapchat|twitter|x\.com|threads|tiktok|reddit/.test(n)) return 'SOCIAL';
    if (/youtube|yt|netflix|prime|hotstar|reels|shorts/.test(n)) return 'VIDEO';
    if (/founders|crm|gmail|mail|meet|zoom|teams|slack|sheets|docs|whatsapp business/.test(n)) return 'WORK';
    return 'OTHER';
  };

  for (const item of parsed.data.entries) {
    const cat = item.category ?? inferCategory(`${item.appName} ${item.packageName || ''}`);
    await execSql(
      `INSERT INTO app_usage_logs (tenant_id, employee_id, app_name, package_name, category, minutes_spent, log_date)
       VALUES (?, ?, ?, ?, ?, ?, COALESCE(?, CURDATE()))`,
      [tid, empId, item.appName, item.packageName ?? null, cat, item.minutesSpent, item.logDate ?? null]
    );
  }

  res.status(201).json({ ok: true, count: parsed.data.entries.length });
});

/** Employee / Mobile Companion: upload sales call log + optional audio recording */
router.post(
  '/sales-calls',
  callAudioUpload.single('audio'),
  async (req: AuthenticatedRequest, res: Response) => {
    await ensureTrackerTables();
    const tid = req.tenant!.tenantId;
    const empId = req.tenant!.employeeId;
    if (!empId) {
      res.status(400).json({ error: 'Employee profile required' });
      return;
    }

    const [consent] = await queryRows<RowDataPacket[]>(
      `SELECT tracking_active, call_recording_allowed FROM employee_tracking_consent WHERE tenant_id = ? AND employee_id = ? LIMIT 1`,
      [tid, empId]
    );
    if (!consent || !consent.tracking_active || !consent.call_recording_allowed) {
      if (req.file?.path) fs.unlink(req.file.path, () => {});
      res.status(403).json({ error: 'Sales call recording is not active. Employee must tap Start Tracking first.' });
      return;
    }

    const phoneNumber = String(req.body?.phoneNumber || '').trim();
    if (!phoneNumber) {
      if (req.file?.path) fs.unlink(req.file.path, () => {});
      res.status(400).json({ error: 'Phone number is required' });
      return;
    }
    const customerName = req.body?.customerName ? String(req.body.customerName).trim().slice(0, 150) : null;
    const callDirection = req.body?.callDirection === 'INBOUND' ? 'INBOUND' : 'OUTBOUND';
    const durationSeconds = Math.max(0, Number(req.body?.durationSeconds || 0));
    const startedAtRaw = req.body?.startedAt ? new Date(String(req.body.startedAt)) : null;
    const endedAtRaw = req.body?.endedAt ? new Date(String(req.body.endedAt)) : null;
    const startedAt = startedAtRaw && !Number.isNaN(startedAtRaw.getTime()) ? startedAtRaw : null;
    const endedAt = endedAtRaw && !Number.isNaN(endedAtRaw.getTime()) ? endedAtRaw : null;
    const outcome = req.body?.outcome ? String(req.body.outcome).trim().slice(0, 80) : null;
    const notes = req.body?.notes ? String(req.body.notes).trim().slice(0, 2000) : null;
    const recordingFile = req.file ? `/uploads/calls/${req.file.filename}` : null;

    const result = await execSql(
      `INSERT INTO sales_call_logs
       (tenant_id, employee_id, customer_name, phone_number, call_direction, duration_seconds, started_at, ended_at, outcome, notes, recording_file)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [tid, empId, customerName, phoneNumber, callDirection, durationSeconds, startedAt, endedAt, outcome, notes, recordingFile]
    );

    res.status(201).json({ id: result.insertId, recordingFile: signedFileUrl(recordingFile) });
  }
);

/** Admin-Isolated Overview: App Usage (Instagram, Facebook, YouTube, Work) + Sales Call Recordings */
router.get(
  '/admin/overview',
  requirePermission('attendance.configure', 'people.manage', 'attendance.approve'),
  async (req: AuthenticatedRequest, res: Response) => {
    await ensureTrackerTables();
    const tid = req.tenant!.tenantId;
    const date =
      typeof req.query.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.query.date)
        ? req.query.date
        : new Date().toISOString().slice(0, 10);
    const scope = buildEmployeeScopeFilter(req.tenant!, 'e');

    const staff = await queryRows<RowDataPacket[]>(
      `SELECT e.id AS employee_id, e.full_name, e.employee_code, b.branch_name, d.department_name,
              c.consent_given, c.app_usage_allowed, c.call_recording_allowed, c.tracking_active,
              c.consented_at, c.stopped_at
       FROM employees e
       LEFT JOIN branches b ON b.id = e.branch_id
       LEFT JOIN departments d ON d.id = e.department_id
       LEFT JOIN employee_tracking_consent c ON c.tenant_id = e.tenant_id AND c.employee_id = e.id
       WHERE e.tenant_id = ? AND e.employment_status NOT IN ('RESIGNED', 'TERMINATED') AND ${scope.clause}
       ORDER BY COALESCE(c.tracking_active, 0) DESC, e.full_name ASC`,
      [tid, ...scope.params]
    );

    const appLogs = await queryRows<RowDataPacket[]>(
      `SELECT a.employee_id, a.app_name, a.category, SUM(a.minutes_spent) AS total_minutes
       FROM app_usage_logs a
       JOIN employees e ON e.tenant_id = a.tenant_id AND e.id = a.employee_id
       WHERE a.tenant_id = ? AND a.log_date = ? AND ${scope.clause}
       GROUP BY a.employee_id, a.app_name, a.category
       ORDER BY total_minutes DESC`,
      [tid, date, ...scope.params]
    );

    const callLogs = await queryRows<RowDataPacket[]>(
      `SELECT sc.id, sc.employee_id, e.full_name AS employee_name, e.employee_code,
              sc.customer_name, sc.phone_number, sc.call_direction, sc.duration_seconds,
              sc.started_at, sc.ended_at, sc.outcome, sc.notes, sc.recording_file, sc.recorded_at
       FROM sales_call_logs sc
       JOIN employees e ON e.tenant_id = sc.tenant_id AND e.id = sc.employee_id
       WHERE sc.tenant_id = ? AND DATE(sc.recorded_at) = ? AND ${scope.clause}
       ORDER BY sc.id DESC`,
      [tid, date, ...scope.params]
    );

    const appsByEmp = new Map<
      number,
      { app_name: string; category: string; total_minutes: number }[]
    >();
    for (const row of appLogs) {
      const eid = Number(row.employee_id);
      if (!appsByEmp.has(eid)) appsByEmp.set(eid, []);
      appsByEmp.get(eid)!.push({
        app_name: row.app_name,
        category: row.category,
        total_minutes: Number(row.total_minutes),
      });
    }

    const employees = staff.map((s) => {
      const apps = appsByEmp.get(Number(s.employee_id)) || [];
      const socialMinutes = apps
        .filter((a) => a.category === 'SOCIAL' || a.category === 'VIDEO')
        .reduce((sum, a) => sum + Number(a.total_minutes), 0);
      const workMinutes = apps
        .filter((a) => a.category === 'WORK')
        .reduce((sum, a) => sum + Number(a.total_minutes), 0);
      return {
        employee_id: Number(s.employee_id),
        full_name: s.full_name,
        employee_code: s.employee_code,
        branch_name: s.branch_name,
        department_name: s.department_name,
        consent_given: Boolean(s.consent_given),
        app_usage_allowed: Boolean(s.app_usage_allowed),
        call_recording_allowed: Boolean(s.call_recording_allowed),
        tracking_active: Boolean(s.tracking_active),
        consented_at: s.consented_at,
        stopped_at: s.stopped_at,
        social_minutes: socialMinutes,
        work_minutes: workMinutes,
        apps,
      };
    });

    res.json({
      date,
      employees,
      calls: callLogs.map((c) => ({
        ...c,
        recording_file: signedFileUrl(c.recording_file),
      })),
    });
  }
);

router.delete(
  '/admin/calls/:id',
  requirePermission('attendance.configure', 'people.manage'),
  async (req: AuthenticatedRequest, res: Response) => {
    await ensureTrackerTables();
    const tid = req.tenant!.tenantId;
    const id = Number(req.params.id);
    const [row] = await queryRows<RowDataPacket[]>(
      `SELECT recording_file FROM sales_call_logs WHERE tenant_id = ? AND id = ? LIMIT 1`,
      [tid, id]
    );
    if (!row) {
      res.status(404).json({ error: 'Call log not found' });
      return;
    }
    await execSql(`DELETE FROM sales_call_logs WHERE tenant_id = ? AND id = ?`, [tid, id]);
    if (row.recording_file) {
      const filePath = path.join(env.uploadDir, String(row.recording_file).replace(/^\/uploads\//, ''));
      fs.unlink(filePath, () => {});
    }
    res.json({ ok: true });
  }
);

// ── Ephemeral 10-Second Screen Snapshots (RAM-only, ZERO disk or DB storage) ──
interface LiveScreenFrame {
  tenantId: number;
  employeeId: number;
  employeeName: string;
  employeeCode: string;
  deviceType: string;
  imageDataUrl: string;
  capturedAt: string;
  expiresAt: number;
}

const liveScreenFrames = new Map<string, LiveScreenFrame>();
const SCREEN_TTL_MS = 35_000;

function purgeExpiredScreens() {
  const now = Date.now();
  for (const [k, v] of liveScreenFrames.entries()) {
    if (now > v.expiresAt) liveScreenFrames.delete(k);
  }
}

router.post('/screen-snapshot', async (req: AuthenticatedRequest, res: Response) => {
  await ensureTrackerTables();
  const tid = req.tenant!.tenantId;
  const empId = req.tenant!.employeeId;
  if (!empId) {
    res.status(400).json({ error: 'Employee profile required' });
    return;
  }

  const [consent] = await queryRows<RowDataPacket[]>(
    `SELECT tracking_active FROM employee_tracking_consent WHERE tenant_id = ? AND employee_id = ? LIMIT 1`,
    [tid, empId]
  );
  if (!consent || !consent.tracking_active) {
    res.status(403).json({ error: 'Tracking is not active. Employee must tap Start Tracking first.' });
    return;
  }

  const imageDataUrl = typeof req.body?.imageDataUrl === 'string' ? req.body.imageDataUrl : '';
  if (!imageDataUrl.startsWith('data:image/') || imageDataUrl.length > 600_000) {
    res.status(400).json({ error: 'Invalid or oversized screen snapshot (max ~450KB compressed JPEG)' });
    return;
  }

  const deviceType = String(req.body?.deviceType || 'DESKTOP').slice(0, 20).toUpperCase();
  const [emp] = await queryRows<RowDataPacket[]>(
    `SELECT full_name, employee_code FROM employees WHERE tenant_id = ? AND id = ? LIMIT 1`,
    [tid, empId]
  );

  purgeExpiredScreens();
  const key = `${tid}:${empId}`;
  liveScreenFrames.set(key, {
    tenantId: tid,
    employeeId: empId,
    employeeName: emp?.full_name || 'Employee',
    employeeCode: emp?.employee_code || '',
    deviceType,
    imageDataUrl,
    capturedAt: new Date().toISOString(),
    expiresAt: Date.now() + SCREEN_TTL_MS,
  });

  res.json({ ok: true, ttlSeconds: SCREEN_TTL_MS / 1000 });
});

router.delete('/screen-snapshot', async (req: AuthenticatedRequest, res: Response) => {
  const tid = req.tenant!.tenantId;
  const empId = req.tenant!.employeeId;
  if (empId) {
    liveScreenFrames.delete(`${tid}:${empId}`);
  }
  res.json({ ok: true });
});

router.get(
  '/admin/live-screens',
  requirePermission('attendance.configure', 'people.manage', 'attendance.approve'),
  async (req: AuthenticatedRequest, res: Response) => {
    purgeExpiredScreens();
    const tid = req.tenant!.tenantId;
    const screens: Omit<LiveScreenFrame, 'expiresAt' | 'tenantId'>[] = [];
    for (const frame of liveScreenFrames.values()) {
      if (frame.tenantId === tid) {
        screens.push({
          employeeId: frame.employeeId,
          employeeName: frame.employeeName,
          employeeCode: frame.employeeCode,
          deviceType: frame.deviceType,
          imageDataUrl: frame.imageDataUrl,
          capturedAt: frame.capturedAt,
        });
      }
    }
    screens.sort((a, b) => b.capturedAt.localeCompare(a.capturedAt));
    res.json({ screens });
  }
);

export default router;
