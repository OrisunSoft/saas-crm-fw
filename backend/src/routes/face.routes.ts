import { Router, Response } from 'express';
import jwt from 'jsonwebtoken';
import { z } from 'zod';
import { ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import { env } from '../config/env.js';
import { queryRows, withTransaction } from '../config/db.js';
import {
  requireAuth,
  requireModule,
  requirePermission,
  requireTenant,
} from '../middleware/auth.js';
import { AuthenticatedRequest, TenantContext } from '../types/auth.js';
import { recordAudit } from '../utils/audit.js';
import { decryptValue, encryptValue } from '../utils/crypto.js';
import {
  bytesToTemplate,
  checkHeadTurn,
  FACE_MODEL,
  FaceError,
  KnownFace,
  matchFace,
  readAllFaces,
  readStraightFace,
  Side,
  templateToBytes,
} from '../utils/face.js';
import { signedFileUrl } from '../utils/files.js';
import { tellIfLate } from '../utils/notify.js';
import { punchDate, readShift, recalcDay } from '../utils/register.js';
import { buildEmployeeScopeFilter, isInScope } from '../utils/scope.js';
import { toMySqlUtcDatetime } from '../utils/time.js';

const router = Router();
router.use(requireAuth, requireTenant, requireModule('attendance'));

const REPEAT_MINUTES = 5;
const STILL_WORKS = `e.employment_status NOT IN ('RESIGNED', 'TERMINATED')`;
// Its own key, so a kiosk ticket can never be used as a login.
const TICKET_KEY = `${env.jwt.accessSecret}:face`;

const photosSchema = z
  .array(z.string().max(400_000).transform((text) => Buffer.from(text, 'base64')))
  .min(2)
  .max(5);

const FACE_CACHE_TTL_MS = 60_000;
const faceCache = new Map<string, { loadedAt: number; faces: KnownFace[] }>();

export function invalidateFaceCache(tenantId?: number) {
  if (!tenantId) {
    faceCache.clear();
    return;
  }
  for (const key of faceCache.keys()) {
    if (key.startsWith(`${tenantId}:`)) faceCache.delete(key);
  }
}

/** Registered faces of everyone `who` allows, for matching. Cached per tenant for fast kiosk detection. */
async function loadFaces(who: string, params: unknown[]): Promise<KnownFace[]> {
  const cacheKey = `${params[0]}:${who}:${JSON.stringify(params.slice(1))}`;
  const cached = faceCache.get(cacheKey);
  if (cached && Date.now() - cached.loadedAt < FACE_CACHE_TTL_MS) {
    return cached.faces;
  }
  const rows = await queryRows<RowDataPacket[]>(
    `SELECT f.employee_id, f.face_template
     FROM face_profiles f
     JOIN employees e ON e.id = f.employee_id
     LEFT JOIN employee_attendance_settings a ON a.employee_id = e.id
     WHERE f.model_version = ? AND ${STILL_WORKS} AND COALESCE(a.allow_face, TRUE) AND ${who}`,
    [FACE_MODEL, ...params]
  );
  const faces = rows.map((row) => ({
    employeeId: row.employee_id,
    template: bytesToTemplate(decryptValue(row.face_template)),
  }));
  faceCache.set(cacheKey, { loadedAt: Date.now(), faces });
  return faces;
}

const facesInScope = (tenant: TenantContext) => {
  const scope = buildEmployeeScopeFilter(tenant, 'e');
  return loadFaces(`e.tenant_id = ? AND ${scope.clause}`, [tenant.tenantId, ...scope.params]);
};

// ===================== REGISTERING FACES =====================
router.get(
  '/people',
  requirePermission('attendance.face.enroll'),
  async (req: AuthenticatedRequest, res: Response) => {
    const scope = buildEmployeeScopeFilter(req.tenant!, 'e');
    const rows = await queryRows<RowDataPacket[]>(
      `SELECT e.id, e.full_name, e.employee_code, des.designation_name, p.profile_photo,
              f.consent_at AS registered_at, u.full_name AS registered_by
       FROM employees e
       LEFT JOIN designations des ON des.id = e.designation_id
       LEFT JOIN employee_profiles p ON p.employee_id = e.id
       LEFT JOIN face_profiles f ON f.employee_id = e.id AND f.model_version = ?
       LEFT JOIN users u ON u.id = f.enrolled_by
       WHERE e.tenant_id = ? AND ${STILL_WORKS} AND ${scope.clause}
       ORDER BY f.id IS NOT NULL, e.full_name`,
      [FACE_MODEL, req.tenant!.tenantId, ...scope.params]
    );
    res.json(rows.map((row) => ({ ...row, profile_photo: signedFileUrl(row.profile_photo) })));
  }
);

/** Registers a face, or replaces the old one when it is taken again. */
router.post(
  '/people/:id',
  requirePermission('attendance.face.enroll'),
  async (req: AuthenticatedRequest, res: Response) => {
    const parsed = z
      .object({ consent: z.literal(true), photos: photosSchema })
      .safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Photos and the consent of the person are needed' });
      return;
    }
    const { tenantId } = req.tenant!;
    const employeeId = Number(req.params.id);
    if (!(await isInScope(req.tenant!, employeeId))) {
      res.status(404).json({ error: 'Employee not found' });
      return;
    }

    const { template } = await readStraightFace(parsed.data.photos);
    // Checked against everyone, also outside this manager's team, or two people share one face.
    const others = await loadFaces('e.tenant_id = ? AND e.id <> ?', [tenantId, employeeId]);
    if (matchFace(template, others)) {
      res.status(409).json({ error: 'This face is already registered for another employee' });
      return;
    }

    const isRetake = await withTransaction(async (conn) => {
      const [result] = await conn.query<ResultSetHeader>(
        `INSERT INTO face_profiles
           (tenant_id, employee_id, face_template, model_version, consent_at, enrolled_by)
         VALUES (?, ?, ?, ?, UTC_TIMESTAMP(), ?)
         ON DUPLICATE KEY UPDATE
           face_template = VALUES(face_template),
           consent_at = VALUES(consent_at),
           enrolled_by = VALUES(enrolled_by)`,
        [tenantId, employeeId, encryptValue(templateToBytes(template)), FACE_MODEL, req.user!.id]
      );
      await conn.query(
        `INSERT INTO employee_attendance_settings
           (employee_id, tenant_id, allow_web, allow_gps, allow_face, allow_biometric, require_geofence)
         VALUES (?, ?, TRUE, FALSE, TRUE, TRUE, TRUE)
         ON DUPLICATE KEY UPDATE allow_face = TRUE`,
        [employeeId, tenantId]
      );
      // MySQL counts an inserted row as 1 and a replaced row as 2.
      return result.affectedRows === 2;
    });

    await recordAudit({
      tenantId,
      userId: req.user!.id,
      moduleCode: 'attendance',
      action: isRetake ? 'FACE_RETAKEN' : 'FACE_REGISTERED',
      entityType: 'employees',
      entityId: employeeId,
      req,
    });
    res.status(201).json({ ok: true });
  }
);

router.delete(
  '/people/:id',
  requirePermission('attendance.face.enroll'),
  async (req: AuthenticatedRequest, res: Response) => {
    const employeeId = Number(req.params.id);
    if (!(await isInScope(req.tenant!, employeeId))) {
      res.status(404).json({ error: 'Employee not found' });
      return;
    }
    await withTransaction((conn) =>
      conn.query(`DELETE FROM face_profiles WHERE tenant_id = ? AND employee_id = ?`, [
        req.tenant!.tenantId,
        employeeId,
      ])
    );
    await recordAudit({
      tenantId: req.tenant!.tenantId,
      userId: req.user!.id,
      moduleCode: 'attendance',
      action: 'FACE_DELETED',
      entityType: 'employees',
      entityId: employeeId,
      req,
    });
    res.json({ ok: true });
  }
);

// ===================== KIOSK =====================
/** Picks the side to turn to. A picture prepared in advance only fits half of the time. */
router.post(
  '/ticket',
  requirePermission('attendance.kiosk'),
  (req: AuthenticatedRequest, res: Response) => {
    const side: Side = Math.random() < 0.5 ? 'left' : 'right';
    const ticket = jwt.sign({ side, tenantId: req.tenant!.tenantId }, TICKET_KEY, {
      expiresIn: '2m',
    });
    res.locals.audited = true;
    res.json({ ticket, side });
  }
);

function readTicket(ticket: string, tenantId: number): Side | null {
  try {
    const data = jwt.verify(ticket, TICKET_KEY) as { side: Side; tenantId: number };
    return data.tenantId === tenantId ? data.side : null;
  } catch {
    return null;
  }
}

router.post(
  '/punch',
  requirePermission('attendance.kiosk'),
  async (req: AuthenticatedRequest, res: Response) => {
    const parsed = z
      .object({
        ticket: z.string(),
        punchType: z.enum(['IN', 'OUT', 'AUTO']).default('AUTO'),
        straight: photosSchema,
        turned: photosSchema,
      })
      .safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'The photos did not arrive. Please try again.' });
      return;
    }
    const { ticket, punchType, straight, turned } = parsed.data;
    const { tenantId, timezone } = req.tenant!;
    const side = readTicket(ticket, tenantId);
    if (!side) {
      res.status(400).json({ error: 'That took too long. Please try again.' });
      return;
    }

    const face = await readStraightFace(straight);
    await checkHeadTurn(face, turned, side);
    const match = matchFace(face.template, await facesInScope(req.tenant!));
    if (!match) {
      throw new FaceError('Face not recognised. Try again, or ask your manager to register it.');
    }

    const now = new Date();
    const result = await withTransaction(async (conn) => {
      // Locked first, so two kiosks cannot save the same person at once.
      const [[employee]] = await conn.query<RowDataPacket[]>(
        `SELECT e.full_name, p.profile_photo,
                s.start_time, s.end_time, s.grace_minutes, s.half_day_minutes
         FROM employees e
         LEFT JOIN shifts s ON s.id = e.shift_id
         LEFT JOIN employee_profiles p ON p.employee_id = e.id
         WHERE e.tenant_id = ? AND e.id = ?
         FOR UPDATE`,
        [tenantId, match.employeeId]
      );
      let effectivePunchType: 'IN' | 'OUT' = punchType === 'AUTO' ? 'IN' : punchType;
      if (punchType === 'AUTO') {
        const [[activeSess]] = await conn.query<RowDataPacket[]>(
          `SELECT id FROM attendance_sessions
           WHERE tenant_id = ? AND employee_id = ? AND session_status = 'ACTIVE'
           ORDER BY id DESC LIMIT 1`,
          [tenantId, match.employeeId]
        );
        if (activeSess) {
          effectivePunchType = 'OUT';
        } else {
          const [[lastToday]] = await conn.query<RowDataPacket[]>(
            `SELECT punch_type FROM attendance_punches
             WHERE tenant_id = ? AND employee_id = ? AND punch_status <> 'REJECTED'
               AND punched_at >= DATE_SUB(UTC_TIMESTAMP(), INTERVAL 16 HOUR)
             ORDER BY punched_at DESC, id DESC LIMIT 1`,
            [tenantId, match.employeeId]
          );
          if (lastToday?.punch_type === 'IN') {
            effectivePunchType = 'OUT';
          }
        }
      }

      const person = {
        name: employee.full_name,
        photo: signedFileUrl(employee.profile_photo),
        punchType: effectivePunchType,
      };
      const [[recent]] = await conn.query<RowDataPacket[]>(
        `SELECT punched_at FROM attendance_punches
         WHERE tenant_id = ? AND employee_id = ? AND punch_type = ? AND punch_status <> 'REJECTED'
           AND punched_at > ?
         ORDER BY punched_at DESC LIMIT 1`,
        [
          tenantId, match.employeeId, effectivePunchType,
          toMySqlUtcDatetime(new Date(now.getTime() - REPEAT_MINUTES * 60_000)),
        ]
      );
      if (recent) return { ...person, at: recent.punched_at, already: true };

      await conn.query(
        `INSERT INTO attendance_punches
           (tenant_id, employee_id, punch_type, punch_method, punched_at,
            face_match_score, liveness_passed)
         VALUES (?, ?, ?, 'FACE', ?, ?, TRUE)`,
        [tenantId, match.employeeId, effectivePunchType, toMySqlUtcDatetime(now), match.score.toFixed(4)]
      );
      const workDate = punchDate(now, timezone, readShift(employee));
      await recalcDay(conn, tenantId, match.employeeId, workDate);
      return { ...person, at: now, already: false, workDate };
    });
    if ('workDate' in result && result.punchType === 'IN') {
      await tellIfLate(tenantId, match.employeeId, String(result.workDate));
    }

    if (!result.already) {
      await recordAudit({
        tenantId,
        userId: req.user!.id,
        moduleCode: 'attendance',
        action: result.punchType === 'IN' ? 'KIOSK_CHECK_IN' : 'KIOSK_CHECK_OUT',
        entityType: 'employees',
        entityId: match.employeeId,
        newValues: { employee: result.name },
        req,
      });
    }
    res.locals.audited = true;
    res.json(result);
  }
);

router.post(
  '/kiosk/fast-punch',
  requirePermission('attendance.kiosk'),
  async (req: AuthenticatedRequest, res: Response) => {
    const schema = z.object({
      photo: z.string().min(50),
      punchType: z.enum(['IN', 'OUT', 'AUTO']).default('IN'),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Take a clear face photo first' });
      return;
    }

    const { tenantId, timezone } = req.tenant!;
    const { photo, punchType } = parsed.data;
    const photoBuffer = Buffer.from(photo.replace(/^data:image\/\w+;base64,/, ''), 'base64');
    const [faces, detected] = await Promise.all([
      facesInScope(req.tenant!),
      readAllFaces(photoBuffer),
    ]);
    if (!faces.length) {
      res.status(404).json({ error: 'No faces are registered yet' });
      return;
    }
    if (!detected.length) {
      res.status(422).json({ error: 'No face detected. Face the camera directly.' });
      return;
    }

    const matchedIds = new Set<number>();
    const results: Array<{
      employeeId: number;
      name: string;
      photo: string | null;
      punchType: 'IN' | 'OUT';
      at: Date;
      already: boolean;
      workDate?: string;
    }> = [];

    for (const descriptor of detected) {
      const match = matchFace(descriptor, faces);
      if (!match || matchedIds.has(match.employeeId)) continue;
      matchedIds.add(match.employeeId);

      const now = new Date();
      const result = await withTransaction(async (conn) => {
        const [[employee]] = await conn.query<RowDataPacket[]>(
          `SELECT e.full_name, p.profile_photo,
                  s.start_time, s.end_time, s.grace_minutes, s.half_day_minutes
           FROM employees e
           LEFT JOIN shifts s ON s.id = e.shift_id
           LEFT JOIN employee_profiles p ON p.employee_id = e.id
           WHERE e.tenant_id = ? AND e.id = ?
           FOR UPDATE`,
          [tenantId, match.employeeId]
        );
        if (!employee) return null;

        const [[last]] = await conn.query<RowDataPacket[]>(
          `SELECT punch_type, punched_at FROM attendance_punches
           WHERE tenant_id = ? AND employee_id = ?
           ORDER BY punched_at DESC LIMIT 1`,
          [tenantId, match.employeeId]
        );
        const effectivePunchType: 'IN' | 'OUT' =
          punchType === 'AUTO' ? (last?.punch_type === 'IN' ? 'OUT' : 'IN') : punchType;
        const person = {
          employeeId: match.employeeId,
          name: String(employee.full_name),
          photo: signedFileUrl(employee.profile_photo),
          punchType: effectivePunchType,
        };
        if (
          last &&
          last.punch_type === effectivePunchType &&
          now.getTime() - new Date(last.punched_at).getTime() < REPEAT_MINUTES * 60_000
        ) {
          return { ...person, at: last.punched_at as Date, already: true };
        }

        await conn.execute(
          `INSERT INTO attendance_punches
             (tenant_id, employee_id, punch_type, punch_method, punched_at,
              face_match_score, liveness_passed)
           VALUES (?, ?, ?, 'FACE', ?, ?, TRUE)`,
          [tenantId, match.employeeId, effectivePunchType, toMySqlUtcDatetime(now), match.score.toFixed(4)]
        );
        const workDate = punchDate(now, timezone, readShift(employee));
        await recalcDay(conn, tenantId, match.employeeId, workDate);
        return { ...person, at: now, already: false, workDate };
      });

      if (!result) continue;
      if ('workDate' in result && result.punchType === 'IN') {
        await tellIfLate(tenantId, match.employeeId, String(result.workDate));
      }
      if (!result.already) {
        await recordAudit({
          tenantId,
          userId: req.user!.id,
          moduleCode: 'attendance',
          action: result.punchType === 'IN' ? 'KIOSK_CHECK_IN' : 'KIOSK_CHECK_OUT',
          entityType: 'employees',
          entityId: match.employeeId,
          newValues: { employee: result.name, multiFace: detected.length > 1 },
          req,
        });
      }
      results.push(result);
    }

    if (!results.length) {
      res.status(404).json({ error: 'Face not recognised. Please register your face first.' });
      return;
    }

    res.locals.audited = true;
    res.json({
      results,
      detectedFaces: detected.length,
      matchedCount: results.length,
      result: results[0],
    });
  }
);

export default router;
