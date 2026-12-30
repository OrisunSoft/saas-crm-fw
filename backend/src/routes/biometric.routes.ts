import crypto from 'crypto';
import { Router } from 'express';
import { z } from 'zod';
import { RowDataPacket } from 'mysql2/promise';
import { queryRows, withTransaction } from '../config/db.js';
import { sha256 } from '../utils/crypto.js';
import { tellIfLate } from '../utils/notify.js';
import { NOT_ALLOWED, punchDate, readShift, recalcDay } from '../utils/register.js';
import { toMySqlUtcDatetime } from '../utils/time.js';

const router = Router();

const CLOCK_DRIFT_MS = 5 * 60 * 1000;

const esslPushSchema = z.object({
  serialNumber: z.string().min(1).max(60),
  punches: z
    .array(
      z.object({
        devicePin: z.string().min(1).max(30),
        // The time must end in Z or an offset like +05:30, so it means the same on every server.
        punchedAt: z.string().datetime({ offset: true }),
        punchType: z.enum(['IN', 'OUT', 'UNKNOWN']).optional(),
        verifyCode: z.number().int().min(-32768).max(32767).optional(),
      })
    )
    .min(1)
    .max(1000),
});

/**
 * POST /api/biometric/essl/push, with the machine's secret key in the X-Device-Key header.
 * Safe to send again: known punches are skipped and their days stay as they are.
 */
router.post('/essl/push', async (req, res) => {
  const parsed = esslPushSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.flatten() });
    return;
  }

  const { serialNumber, punches } = parsed.data;
  const [device] = await queryRows<RowDataPacket[]>(
    `SELECT d.id, d.tenant_id, d.direction, d.is_active, d.secret_hash, t.timezone,
            t.status IN ('TRIAL', 'ACTIVE') AND EXISTS (
              SELECT 1 FROM tenant_modules m
              WHERE m.tenant_id = d.tenant_id AND m.module_code = 'attendance'
                AND m.is_enabled = TRUE
                AND (m.expires_at IS NULL OR m.expires_at > UTC_TIMESTAMP())
            ) AS service_on
     FROM biometric_devices d
     JOIN tenants t ON t.id = d.tenant_id
     WHERE d.serial_number = ?`,
    [serialNumber]
  );

  const givenHash = Buffer.from(sha256(req.get('X-Device-Key') ?? ''));
  const keyMatches =
    device?.secret_hash && crypto.timingSafeEqual(givenHash, Buffer.from(device.secret_hash));
  if (!keyMatches) {
    // The same answer for an unknown machine, so serial numbers cannot be guessed.
    res.status(401).json({ error: 'Unknown machine or wrong device key' });
    return;
  }
  if (!device.is_active) {
    res.status(403).json({ error: 'Biometric device is inactive' });
    return;
  }
  if (!device.service_on) {
    res.status(403).json({ error: 'Attendance is stopped for this client' });
    return;
  }

  const tenantId = Number(device.tenant_id);
  const deviceId = Number(device.id);
  const counts = { inserted: 0, duplicates: 0, unmapped: 0, rejected: 0 };

  // One transaction: a punch is never stored without its register day.
  const days = new Map<string, [employeeId: number, date: string]>();
  await withTransaction(async (conn) => {
    await conn.query(`UPDATE biometric_devices SET last_seen_at = UTC_TIMESTAMP() WHERE id = ?`, [
      deviceId,
    ]);
    const [people] = await conn.query<RowDataPacket[]>(
      `SELECT m.device_pin, e.id, COALESCE(a.allow_biometric, TRUE) AS allowed,
              s.start_time, s.end_time, s.grace_minutes, s.half_day_minutes
       FROM device_employee_map m
       JOIN employees e ON e.tenant_id = m.tenant_id AND e.id = m.employee_id
       LEFT JOIN shifts s ON s.tenant_id = e.tenant_id AND s.id = e.shift_id
       LEFT JOIN employee_attendance_settings a ON a.employee_id = e.id
       WHERE m.tenant_id = ? AND m.device_id = ? AND m.device_pin IN (?)`,
      [tenantId, deviceId, punches.map((p) => p.devicePin)]
    );
    if (people.length > 0) {
      // Always locked in the same order, so two machines never wait for each other.
      await conn.query(
        `SELECT id FROM employees WHERE tenant_id = ? AND id IN (?) ORDER BY id FOR UPDATE`,
        [tenantId, people.map((p) => p.id)]
      );
    }
    const personOf = new Map(people.map((p) => [String(p.device_pin), p]));

    for (const p of punches) {
      const person = personOf.get(p.devicePin);
      const at = new Date(p.punchedAt);

      let status = 'ACCEPTED';
      let reason: string | null = null;
      if (at.getTime() > Date.now() + CLOCK_DRIFT_MS) {
        [status, reason] = ['REJECTED', 'Machine clock is ahead'];
        counts.rejected++;
      } else if (!person) {
        [status, reason] = ['FLAGGED', 'Unmapped device PIN'];
        counts.unmapped++;
      } else if (!person.allowed) {
        [status, reason] = ['REJECTED', NOT_ALLOWED];
        counts.rejected++;
      }

      try {
        await conn.query(
          `INSERT INTO attendance_punches
             (tenant_id, employee_id, punch_type, punch_method, punched_at,
              device_id, device_pin, device_verify_code, punch_status, status_reason)
           VALUES (?, ?, ?, 'BIOMETRIC', ?, ?, ?, ?, ?, ?)`,
          [
            tenantId,
            person?.id ?? null,
            // A machine set up as entry-only or exit-only decides the type itself.
            device.direction === 'BOTH' ? p.punchType ?? 'UNKNOWN' : device.direction,
            toMySqlUtcDatetime(at),
            deviceId,
            p.devicePin,
            p.verifyCode ?? null,
            status,
            reason,
          ]
        );
        counts.inserted++;
      } catch (err) {
        if ((err as { code?: string }).code !== 'ER_DUP_ENTRY') throw err;
        counts.duplicates++;
        // Rebuilding here would apply today's shift to an old day.
        continue;
      }

      if (person && status === 'ACCEPTED') {
        const date = punchDate(at, device.timezone, readShift(person));
        days.set(`${person.id} ${date}`, [Number(person.id), date]);
      }
    }
    for (const [employeeId, date] of days.values()) {
      await recalcDay(conn, tenantId, employeeId, date);
    }
  });

  for (const [employeeId, date] of days.values()) await tellIfLate(tenantId, employeeId, date);
  res.json({ ok: true, tenantId, deviceId, ...counts });
});

export default router;
