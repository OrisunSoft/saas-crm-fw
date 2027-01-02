import fs from 'fs/promises';
import path from 'path';
import { Router, Response } from 'express';
import sharp from 'sharp';
import { z } from 'zod';
import { RowDataPacket } from 'mysql2/promise';
import { execSql, queryRows } from '../config/db.js';
import { env } from '../config/env.js';
import { requireAuth, requirePermission, requireTenant } from '../middleware/auth.js';
import { upload } from '../middleware/upload.js';
import { AuthenticatedRequest } from '../types/auth.js';
import { changedFields, recordAudit } from '../utils/audit.js';
import { saveFileToDb, signedFileUrl } from '../utils/files.js';
import { enforceStorageLimit } from '../utils/limits.js';

const router = Router();
router.use(requireAuth, requireTenant);

const text = (max: number) => z.string().trim().max(max).nullable();
const code = (pattern: RegExp, message: string) =>
  z.string().trim().toUpperCase().regex(pattern, message).nullable();
const minutes = z.number().int().min(0).max(240);
const rule = z.enum(['NONE', 'BY_MINUTE', 'HALF_DAY']);
const percent = z.number().min(0).max(100);
const money = z.number().min(0).max(99_999_999);

const profileSchema = z.object({
  legal_name: text(200),
  address: text(500),
  phone: text(20),
  email: z.string().trim().email().max(190).nullable(),
  website: text(190),
  gstin: code(/^\d{2}[A-Z]{5}\d{4}[A-Z][A-Z\d]Z[A-Z\d]$/, 'A GSTIN looks like 27ABCDE1234F1Z5'),
  pan: code(/^[A-Z]{5}\d{4}[A-Z]$/, 'PAN must look like ABCDE1234F'),
  tan: code(/^[A-Z]{4}\d{5}[A-Z]$/, 'A TAN looks like ABCD12345E'),
  pf_code: text(30),
  esi_code: text(30),
});

const rulesSchema = z.object({
  late_rule: rule,
  late_after_minutes: minutes,
  early_rule: rule,
  early_after_minutes: minutes,
  pf_percent: percent,
  pf_wage_limit: money,
  esi_percent: percent,
  esi_wage_limit: money,
  professional_tax: z.number().min(0).max(2500),
  professional_tax_from: money,
});

async function readSettings(tenantId: number): Promise<RowDataPacket> {
  // A client without a row gets the defaults of the table.
  await execSql(`INSERT IGNORE INTO business_settings (tenant_id) VALUES (?)`, [tenantId]);
  const [row] = await queryRows<RowDataPacket[]>(
    `SELECT * FROM business_settings WHERE tenant_id = ?`,
    [tenantId]
  );
  return row;
}

/** Name, address and numbers for the top of a payslip. Everyone may see them. */
router.get('/', async (req: AuthenticatedRequest, res: Response) => {
  const { logo_path, logo_size, ...settings } = await readSettings(req.tenant!.tenantId);
  res.json({ ...settings, logo_url: signedFileUrl(logo_path) });
});

function saveRoute(schema: z.ZodObject, action: string, moduleCode: string) {
  return async (req: AuthenticatedRequest, res: Response) => {
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    const { tenantId } = req.tenant!;
    const before = await readSettings(tenantId);
    // Only the fields of the schema are left in here, so they are safe as column names.
    const columns = Object.keys(parsed.data).map((name) => `${name} = ?`).join(', ');
    await execSql(`UPDATE business_settings SET ${columns} WHERE tenant_id = ?`, [
      ...Object.values(parsed.data), tenantId,
    ]);
    await recordAudit({
      tenantId,
      userId: req.user!.id,
      moduleCode,
      action,
      entityType: 'business_settings',
      ...changedFields(before, parsed.data),
      req,
    });
    res.json({ ok: true });
  };
}

router.put(
  '/profile',
  requirePermission('settings.manage'),
  saveRoute(profileSchema, 'BUSINESS_PROFILE_UPDATE', 'core')
);
router.put(
  '/rules',
  requirePermission('payroll.manage'),
  saveRoute(rulesSchema, 'PAYROLL_RULES_UPDATE', 'payroll')
);

async function saveLogo(req: AuthenticatedRequest, logoPath: string | null, size: number | null) {
  const { tenantId } = req.tenant!;
  const { logo_path: old } = await readSettings(tenantId);
  await execSql(`UPDATE business_settings SET logo_path = ?, logo_size = ? WHERE tenant_id = ?`, [
    logoPath, size, tenantId,
  ]);
  if (old) await fs.rm(path.join(env.uploadDir, path.basename(old)), { force: true });
  await recordAudit({
    tenantId,
    userId: req.user!.id,
    moduleCode: 'core',
    action: logoPath ? 'LOGO_CHANGED' : 'LOGO_REMOVED',
    entityType: 'business_settings',
    req,
  });
}

router.post(
  '/logo',
  requirePermission('settings.manage'),
  upload.single('file'),
  enforceStorageLimit,
  async (req: AuthenticatedRequest, res: Response) => {
    if (!req.file) {
      res.status(400).json({ error: 'Choose a picture' });
      return;
    }
    const name = `${path.parse(req.file.filename).name}-logo.png`;
    try {
      // Drawn again as a small PNG, so nothing but a picture is ever kept.
      if (!['image/jpeg', 'image/png', 'image/webp'].includes(req.file.mimetype)) throw new Error();
      const outPath = path.join(env.uploadDir, name);
      const { size } = await sharp(req.file.path, { limitInputPixels: 40_000_000 })
        .rotate()
        .trim()
        .resize(480, 240, { fit: 'inside', withoutEnlargement: true })
        .png()
        .toFile(outPath);
      await saveFileToDb(name, 'image/png', await fs.readFile(outPath));
      await saveLogo(req, `/uploads/${name}`, size);
      res.status(201).json({ logo_url: signedFileUrl(`/uploads/${name}`) });
    } catch {
      res.status(400).json({ error: 'Use a JPG, PNG or WebP picture' });
    } finally {
      await fs.rm(req.file.path, { force: true });
    }
  }
);

router.delete(
  '/logo',
  requirePermission('settings.manage'),
  async (req: AuthenticatedRequest, res: Response) => {
    await saveLogo(req, null, null);
    res.json({ ok: true });
  }
);

router.post(
  '/onboarding-complete',
  requirePermission('settings.manage'),
  async (req: AuthenticatedRequest, res: Response) => {
    const { tenantId } = req.tenant!;
    await readSettings(tenantId);
    await execSql(
      `UPDATE business_settings SET onboarding_completed = TRUE WHERE tenant_id = ?`,
      [tenantId]
    );
    res.json({ ok: true });
  }
);

const hexColor = z.string().regex(/^#[0-9a-fA-F]{6}$/);

const themeSchema = z.object({
  presetId: z.string().trim().min(1).max(40),
  designTemplate: z.enum(['classic', 'glass', 'minimal', 'editorial']).default('classic'),
  primaryColor: hexColor,
  bgColor: hexColor,
  surfaceColor: hexColor,
  textColor: hexColor,
  mutedTextColor: hexColor,
  sidebarTextColor: hexColor,
  radius: z.enum(['sharp', 'balanced', 'rounded']).default('balanced'),
  density: z.enum(['compact', 'comfortable', 'spacious']).default('comfortable'),
  fontFamily: z.enum(['inter', 'jakarta', 'dm-sans', 'system']).default('inter'),
  sidebarStyle: z.enum(['auto', 'light', 'dark']).default('auto'),
});

async function ensureThemeTable(): Promise<void> {
  await execSql(`
    CREATE TABLE IF NOT EXISTS tenant_theme_settings (
      tenant_id BIGINT UNSIGNED PRIMARY KEY,
      theme_json TEXT NOT NULL,
      updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  `);
}

router.get('/theme', async (req: AuthenticatedRequest, res: Response) => {
  await ensureThemeTable();
  const [row] = await queryRows<RowDataPacket[]>(
    `SELECT theme_json FROM tenant_theme_settings WHERE tenant_id = ? LIMIT 1`,
    [req.tenant!.tenantId]
  );
  if (!row?.theme_json) {
    res.json({ theme: null });
    return;
  }
  try {
    res.json({ theme: JSON.parse(String(row.theme_json)) });
  } catch {
    res.json({ theme: null });
  }
});

router.put(
  '/theme',
  requirePermission('settings.manage'),
  async (req: AuthenticatedRequest, res: Response) => {
    const parsed = themeSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    await ensureThemeTable();
    const json = JSON.stringify(parsed.data);
    await execSql(
      `INSERT INTO tenant_theme_settings (tenant_id, theme_json) VALUES (?, ?)
       ON DUPLICATE KEY UPDATE theme_json = VALUES(theme_json)`,
      [req.tenant!.tenantId, json]
    );
    res.json({ ok: true, theme: parsed.data });
  }
);

router.get('/attendance-methods', async (req: AuthenticatedRequest, res: Response) => {
  const tid = req.tenant!.tenantId;
  const rows = await queryRows<RowDataPacket[]>(
    `SELECT
       COUNT(*) AS total,
       COALESCE(MAX(allow_face), 1) AS allow_face,
       COALESCE(MAX(allow_gps), 1) AS allow_gps,
       COALESCE(MAX(allow_biometric), 1) AS allow_biometric,
       COALESCE(MAX(allow_web), 1) AS allow_web,
       COALESCE(MAX(require_geofence), 0) AS require_geofence
     FROM employee_attendance_settings
     WHERE tenant_id = ?`,
    [tid]
  ).catch(() => []);
  const r = rows[0];
  res.json({
    allowFace: r && Number(r.total) > 0 ? Boolean(r.allow_face) : true,
    allowGps: r && Number(r.total) > 0 ? Boolean(r.allow_gps) : true,
    allowBiometric: r && Number(r.total) > 0 ? Boolean(r.allow_biometric) : true,
    allowWeb: r && Number(r.total) > 0 ? Boolean(r.allow_web) : true,
    requireGeofence: r && Number(r.total) > 0 ? Boolean(r.require_geofence) : false,
  });
});

router.put(
  '/attendance-methods',
  requirePermission('settings.manage'),
  async (req: AuthenticatedRequest, res: Response) => {
    const schema = z.object({
      allowFace: z.boolean(),
      allowGps: z.boolean(),
      allowBiometric: z.boolean(),
      allowWeb: z.boolean(),
      requireGeofence: z.boolean(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    const tid = req.tenant!.tenantId;
    const d = parsed.data;
    const emps = await queryRows<RowDataPacket[]>(
      `SELECT id FROM employees WHERE tenant_id = ? AND employment_status NOT IN ('RESIGNED', 'TERMINATED')`,
      [tid]
    );
    for (const emp of emps) {
      await execSql(
        `INSERT INTO employee_attendance_settings
         (employee_id, tenant_id, allow_web, allow_gps, allow_face, allow_biometric, require_geofence, live_tracking_enabled)
         VALUES (?, ?, ?, ?, ?, ?, ?, TRUE)
         ON DUPLICATE KEY UPDATE
           allow_web = VALUES(allow_web),
           allow_gps = VALUES(allow_gps),
           allow_face = VALUES(allow_face),
           allow_biometric = VALUES(allow_biometric),
           require_geofence = VALUES(require_geofence)`,
        [emp.id, tid, d.allowWeb, d.allowGps, d.allowFace, d.allowBiometric, d.requireGeofence]
      );
    }
    res.json({ ok: true, updatedEmployees: emps.length, ...d });
  }
);

export default router;
