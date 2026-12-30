import { Router, Response } from 'express';
import { z } from 'zod';
import { RowDataPacket, ResultSetHeader } from 'mysql2/promise';
import { execSql, queryRows, withTransaction } from '../config/db.js';
import {
  requireAuth,
  requireModule,
  requirePermission,
  requireTenant,
} from '../middleware/auth.js';
import { AuthenticatedRequest } from '../types/auth.js';
import { generateRandomToken, sha256 } from '../utils/crypto.js';
import { recordAudit } from '../utils/audit.js';
import { DayStatus, getDayStatus } from '../utils/dayStatus.js';
import { signedFileUrl } from '../utils/files.js';
import { approversOf, loginOf, notify, ownersOf, tellIfLate } from '../utils/notify.js';
import {
  isLateLogin,
  mapDevicePin,
  punchDate,
  readShift,
  recalcDay,
  updateCorrectedDay,
} from '../utils/register.js';
import { buildEmployeeScopeFilter, isInScope } from '../utils/scope.js';
import {
  getLocalBusinessDate,
  haversineMeters,
  localToUtc,
  toMySqlUtcDatetime,
} from '../utils/time.js';

const router = Router();
router.use(requireAuth, requireTenant, requireModule('attendance'));

// ===================== MY STATUS & PUNCHING =====================
router.get('/my-status', async (req: AuthenticatedRequest, res: Response) => {
  const tid = req.tenant!.tenantId;
  const empId = req.tenant!.employeeId;
  if (!empId) {
    res.json({ hasEmployeeProfile: false });
    return;
  }

  const [employee] = await queryRows<RowDataPacket[]>(
    `SELECT s.start_time, s.end_time, s.grace_minutes, s.half_day_minutes
     FROM employees e
     LEFT JOIN shifts s ON s.tenant_id = e.tenant_id AND s.id = e.shift_id
     WHERE e.tenant_id = ? AND e.id = ?`,
    [tid, empId]
  );
  // The same date the punch is saved under, so night staff see the shift they are working.
  const todayLocal = punchDate(new Date(), req.tenant!.timezone, readShift(employee));

  await ensureEmployeeSettingsCols();
  const [settings] = await queryRows<RowDataPacket[]>(
    `SELECT * FROM employee_attendance_settings WHERE tenant_id = ? AND employee_id = ?`,
    [tid, empId]
  );

  const [activeSession] = await queryRows<RowDataPacket[]>(
    `SELECT * FROM attendance_sessions
     WHERE tenant_id = ? AND employee_id = ? AND session_status = 'ACTIVE'`,
    [tid, empId]
  );

  const [todayDay] = await queryRows<RowDataPacket[]>(
    `SELECT * FROM attendance_days
     WHERE tenant_id = ? AND employee_id = ? AND attendance_date = ?`,
    [tid, empId, todayLocal]
  );

  const geofences = req.tenant!.branchId
    ? await queryRows<RowDataPacket[]>(
        `SELECT * FROM geofences WHERE tenant_id = ? AND branch_id = ? AND is_active = TRUE`,
        [tid, req.tenant!.branchId]
      )
    : [];

  res.json({
    hasEmployeeProfile: true,
    employeeId: empId,
    localDate: todayLocal,
    timezone: req.tenant!.timezone,
    settings: settings
      ? {
          ...settings,
          live_tracking_enabled:
            settings.live_tracking_enabled === undefined || settings.live_tracking_enabled === null
              ? true
              : Boolean(settings.live_tracking_enabled),
        }
      : {
          allow_web: true,
          allow_gps: true,
          allow_face: true,
          allow_biometric: true,
          require_geofence: false,
          live_tracking_enabled: true,
        },
    activeSession: activeSession || null,
    todayDay: todayDay || null,
    geofences,
  });
});

router.post(
  '/punch',
  requirePermission('attendance.punch'),
  async (req: AuthenticatedRequest, res: Response) => {
    const tid = req.tenant!.tenantId;
    const empId = req.tenant!.employeeId;
    if (!empId) {
      res.status(400).json({ error: 'No employee profile linked to this user' });
      return;
    }

    const schema = z.object({
      punchType: z.enum(['IN', 'OUT']),
      punchMethod: z.enum(['WEB', 'GPS']),
      latitude: z.number().min(-90).max(90).optional(),
      longitude: z.number().min(-180).max(180).optional(),
      gpsAccuracyMeters: z.number().min(0).optional(),
      clientRequestId: z.string().uuid().optional(),
      deviceId: z.string().trim().max(80).nullable().optional(),
      deviceName: z.string().trim().max(120).nullable().optional(),
      deviceType: z.string().trim().max(30).nullable().optional(),
      batteryLevel: z.number().min(0).max(100).nullable().optional(),
      batteryCharging: z.boolean().nullable().optional(),
      networkType: z.string().trim().max(24).nullable().optional(),
      signalBars: z.number().int().min(0).max(4).nullable().optional(),
      offlineToggles: z.number().int().min(0).max(500).optional(),
    });

    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }

    const d = parsed.data;

    // Check idempotency if clientRequestId provided
    if (d.clientRequestId) {
      const existing = await queryRows<RowDataPacket[]>(
        `SELECT id, punch_status FROM attendance_punches WHERE tenant_id = ? AND client_request_id = ?`,
        [tid, d.clientRequestId]
      );
      if (existing.length > 0) {
        res.json({ ok: true, deduplicated: true, punch: existing[0] });
        return;
      }
    }

    const [settings] = await queryRows<RowDataPacket[]>(
      `SELECT * FROM employee_attendance_settings WHERE tenant_id = ? AND employee_id = ?`,
      [tid, empId]
    );
    const s = settings || {
      allow_web: true,
      allow_gps: true,
      require_geofence: false,
    };

    if (d.punchMethod === 'WEB' && !s.allow_web) {
      res.status(403).json({ error: 'Web punch is not enabled for your profile' });
      return;
    }
    if (d.punchMethod === 'GPS' && !s.allow_gps) {
      res.status(403).json({ error: 'GPS punch is not enabled for your profile' });
      return;
    }

    // Evaluate geofence when coordinates are sent
    let geofenceId: number | null = null;
    let distanceMeters: number | null = null;
    let withinGeofence: boolean | null = null;
    let punchStatus: 'ACCEPTED' | 'FLAGGED' | 'REJECTED' = 'ACCEPTED';
    let statusReason: string | null = null;

    if (d.punchMethod === 'GPS' || (s.require_geofence && d.latitude !== undefined && d.longitude !== undefined)) {
      if (d.latitude === undefined || d.longitude === undefined) {
        res.status(400).json({ error: 'GPS coordinates are required' });
        return;
      }
      const fences = req.tenant!.branchId
        ? await queryRows<RowDataPacket[]>(
            `SELECT * FROM geofences WHERE tenant_id = ? AND branch_id = ? AND is_active = TRUE`,
            [tid, req.tenant!.branchId]
          )
        : await queryRows<RowDataPacket[]>(
            `SELECT * FROM geofences WHERE tenant_id = ? AND is_active = TRUE`,
            [tid]
          );
      if (fences.length > 0) {
        let bestFence = fences[0];
        let bestEval = evaluateFence(d.latitude, d.longitude, bestFence);
        for (const f of fences.slice(1)) {
          const ev = evaluateFence(d.latitude, d.longitude, f);
          if ((ev.inside && !bestEval.inside) || (ev.inside === bestEval.inside && ev.distMeters < bestEval.distMeters)) {
            bestEval = ev;
            bestFence = f;
          }
        }
        geofenceId = Number(bestFence.id);
        distanceMeters = bestEval.distMeters;
        withinGeofence = bestEval.inside;
        if (!withinGeofence && s.require_geofence) {
          res.status(403).json({
            error: `Outside office geofence (${bestFence.fence_name}, ${Math.round(bestEval.distMeters)}m away). Move inside the marked office area to check in.`,
          });
          return;
        }
      }
    }

    const now = new Date();
    const nowUtc = toMySqlUtcDatetime(now);
    const { timezone } = req.tenant!;
    const ip = (req.ip || '').slice(0, 45);
    const punchDeviceId = d.deviceId ?? null;
    const punchDeviceName = d.deviceName ?? d.deviceType ?? null;

    await ensureTravelAlertsTable();
    if (d.latitude !== undefined && d.longitude !== undefined) {
      const travelCheck = await checkImpossibleTravelAndDevice({
        tid,
        empId,
        latitude: d.latitude,
        longitude: d.longitude,
        deviceId: punchDeviceId,
        deviceName: punchDeviceName,
        source: 'PUNCH',
      });
      if (travelCheck) {
        punchStatus = 'FLAGGED';
        statusReason = statusReason ? `${statusReason}; ${travelCheck.reason}` : travelCheck.reason;
      }
    }

    const result = await withTransaction(async (conn) => {
      // Locked first, so a machine sending the same person's punches waits its turn.
      const [[employee]] = await conn.query<RowDataPacket[]>(
        `SELECT e.shift_id, s.start_time, s.end_time, s.grace_minutes, s.half_day_minutes
         FROM employees e
         LEFT JOIN shifts s ON s.tenant_id = e.tenant_id AND s.id = e.shift_id
         WHERE e.tenant_id = ? AND e.id = ?
         FOR UPDATE`,
        [tid, empId]
      );
      const shift = readShift(employee);
      const workDate = punchDate(now, timezone, shift);

      const [pRes] = await conn.execute<ResultSetHeader>(
        `INSERT INTO attendance_punches
         (tenant_id, employee_id, punch_type, punch_method, punched_at,
          latitude, longitude, gps_accuracy_meters, geofence_id, distance_meters, within_geofence,
          punch_status, status_reason, client_request_id, client_device_id, client_device_name)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          tid,
          empId,
          d.punchType,
          d.punchMethod,
          nowUtc,
          d.latitude ?? null,
          d.longitude ?? null,
          d.gpsAccuracyMeters ?? null,
          geofenceId,
          distanceMeters,
          withinGeofence,
          punchStatus,
          statusReason,
          d.clientRequestId ?? null,
          punchDeviceId,
          punchDeviceName,
        ]
      );

      if (d.punchType === 'IN') {
        const isLate = isLateLogin(now, workDate, timezone, shift);
        await conn.execute(
          `INSERT INTO attendance_days
           (tenant_id, employee_id, attendance_date, shift_id, login_time, attendance_status, is_late)
           VALUES (?, ?, ?, ?, ?, 'PRESENT', ?)
           ON DUPLICATE KEY UPDATE
             login_time = COALESCE(login_time, VALUES(login_time))`,
          [tid, empId, workDate, employee.shift_id, nowUtc, isLate]
        );

        const [dayRows] = await conn.query<RowDataPacket[]>(
          `SELECT id FROM attendance_days WHERE tenant_id = ? AND employee_id = ? AND attendance_date = ?`,
          [tid, empId, workDate]
        );
        const dayId = Number(dayRows[0].id);

        // Close any stale active session before opening a new one
        await conn.execute(
          `UPDATE attendance_sessions
           SET session_status = 'CLOSED', logout_time = ?
           WHERE tenant_id = ? AND employee_id = ? AND session_status = 'ACTIVE'`,
          [nowUtc, tid, empId]
        );

        const [sRes] = await conn.execute<ResultSetHeader>(
          `INSERT INTO attendance_sessions
           (tenant_id, employee_id, attendance_day_id, login_time, last_heartbeat, session_status, source, ip_address)
           VALUES (?, ?, ?, ?, ?, 'ACTIVE', ?, ?)`,
          [
            tid,
            empId,
            dayId,
            nowUtc,
            nowUtc,
            d.punchMethod === 'WEB' ? 'WEB' : 'MOBILE',
            ip,
          ]
        );
        if (d.latitude !== undefined && d.longitude !== undefined) {
          await ensureLocationTable();
          await conn.execute(
            `INSERT INTO attendance_location_logs
             (tenant_id, employee_id, session_id, latitude, longitude, accuracy_meters,
              battery_level, battery_charging, device_type, device_id, device_name,
              network_type, signal_bars, offline_toggles, recorded_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
              tid,
              empId,
              sRes.insertId,
              d.latitude,
              d.longitude,
              d.gpsAccuracyMeters ?? null,
              d.batteryLevel !== undefined && d.batteryLevel !== null ? Math.round(d.batteryLevel) : null,
              d.batteryCharging !== undefined && d.batteryCharging !== null ? (d.batteryCharging ? 1 : 0) : null,
              d.deviceType ?? null,
              punchDeviceId,
              punchDeviceName,
              d.networkType ?? null,
              d.signalBars !== undefined && d.signalBars !== null ? d.signalBars : null,
              d.offlineToggles ?? 0,
              nowUtc,
            ]
          );
        }
      } else {
        // Punch OUT
        const [activeRows] = await conn.query<RowDataPacket[]>(
          `SELECT id, attendance_day_id, login_time FROM attendance_sessions
           WHERE tenant_id = ? AND employee_id = ? AND session_status = 'ACTIVE'`,
          [tid, empId]
        );

        if (activeRows.length > 0) {
          const sess = activeRows[0];
          const durationSec = Math.max(
            0,
            Math.floor((now.getTime() - new Date(sess.login_time).getTime()) / 1000)
          );
          await conn.execute(
            `UPDATE attendance_sessions
             SET logout_time = ?, last_heartbeat = ?, session_status = 'CLOSED', duration_seconds = ?
             WHERE id = ?`,
            [nowUtc, nowUtc, durationSec, sess.id]
          );

          const [sumRows] = await conn.query<RowDataPacket[]>(
            `SELECT COALESCE(SUM(duration_seconds), 0) AS total_sec
             FROM attendance_sessions
             WHERE tenant_id = ? AND attendance_day_id = ?`,
            [tid, sess.attendance_day_id]
          );
          const totalHours =
            Math.round((Number(sumRows[0].total_sec) / 3600) * 100) / 100;
          const totalMins = totalHours * 60;
          const halfMins = shift?.halfDayMinutes ?? 240;
          const status = totalMins < halfMins ? 'HALF_DAY' : 'PRESENT';

          await conn.execute(
            `UPDATE attendance_days
             SET logout_time = ?, working_hours = ?, attendance_status = ?
             WHERE tenant_id = ? AND id = ?`,
            [nowUtc, totalHours, status, tid, sess.attendance_day_id]
          );
        }
      }

      await recalcDay(conn, tid, empId, workDate);
      return { punchId: pRes.insertId, punchStatus, statusReason, workDate };
    });

    if (d.punchType === 'IN') await tellIfLate(tid, empId, result.workDate);
    if (result.punchStatus === 'FLAGGED') {
      const [who] = await queryRows<RowDataPacket[]>(`SELECT full_name FROM employees WHERE id = ?`, [
        empId,
      ]);
      await notify(tid, approversOf(tid, empId, 'attendance.approve'), {
        title: 'Check-in needs a look',
        message: '{name} checked in or out away from the allowed places.',
        values: { name: who.full_name },
        type: 'ALERT',
        about: 'punch',
        aboutId: result.punchId,
      });
    }

    res.status(201).json(result);
  }
);

router.post(
  '/heartbeat',
  requirePermission('attendance.punch'),
  async (req: AuthenticatedRequest, res: Response) => {
    const tid = req.tenant!.tenantId;
    const empId = req.tenant!.employeeId;
    if (!empId) {
      res.status(400).json({ error: 'Employee profile required' });
      return;
    }

    const now = new Date();
    const [active] = await queryRows<RowDataPacket[]>(
      `SELECT id, login_time FROM attendance_sessions
       WHERE tenant_id = ? AND employee_id = ? AND session_status = 'ACTIVE'`,
      [tid, empId]
    );
    if (!active) {
      res.json({ active: false });
      return;
    }

    const durationSec = Math.max(
      0,
      Math.floor((now.getTime() - new Date(active.login_time).getTime()) / 1000)
    );
    await execSql(
      `UPDATE attendance_sessions SET last_heartbeat = ?, duration_seconds = ? WHERE id = ?`,
      [toMySqlUtcDatetime(now), durationSec, active.id]
    );

    res.json({ active: true, durationSeconds: durationSec });
  }
);

// ===================== OVERVIEW: ONE DAY AND THE TREND =====================
const TREND_DAYS = 14;

router.get(
  '/overview',
  requirePermission('attendance.view'),
  async (req: AuthenticatedRequest, res: Response) => {
    const { tenantId: tid, timezone } = req.tenant!;
    const now = new Date();
    const parsed = z.string().date().safeParse(req.query.date);
    const date = parsed.success ? parsed.data : getLocalBusinessDate(now, timezone);
    const dates = Array.from({ length: TREND_DAYS }, (_, i) => {
      const day = new Date(`${date}T00:00Z`);
      day.setUTCDate(day.getUTCDate() - (TREND_DAYS - 1 - i));
      return day.toISOString().slice(0, 10);
    });

    const scope = buildEmployeeScopeFilter(req.tenant!, 'e');
    const conditions = ['e.tenant_id = ?', scope.clause];
    const params: unknown[] = [tid, ...scope.params];
    for (const [query, column] of [['branchId', 'branch_id'], ['departmentId', 'department_id']]) {
      if (req.query[query]) {
        conditions.push(`e.${column} = ?`);
        params.push(Number(req.query[query]));
      }
    }

    // shortcut: uses today's staff list for past days, so people who left are not in the trend
    const people = await queryRows<RowDataPacket[]>(
      `SELECT e.id, e.full_name, e.employee_code, e.branch_id,
              DATE_FORMAT(e.joining_date, '%Y-%m-%d') AS joined_on,
              b.branch_name, d.department_name, des.designation_name, p.profile_photo,
              s.shift_name, s.start_time, s.end_time, s.grace_minutes, s.weekly_offs
       FROM employees e
       LEFT JOIN branches b ON b.id = e.branch_id
       LEFT JOIN departments d ON d.id = e.department_id
       LEFT JOIN designations des ON des.id = e.designation_id
       LEFT JOIN shifts s ON s.id = e.shift_id
       LEFT JOIN employee_profiles p ON p.employee_id = e.id
       WHERE ${conditions.join(' AND ')}
         AND e.employment_status NOT IN ('RESIGNED', 'TERMINATED')
       ORDER BY d.department_name, e.full_name, e.id`,
      params
    );

    const range = [tid, dates[0], date];
    const [days, leaves, holidays] = await Promise.all([
      queryRows<RowDataPacket[]>(
        `SELECT a.employee_id, DATE_FORMAT(a.attendance_date, '%Y-%m-%d') AS date,
                a.login_time, a.logout_time, a.working_hours, a.attendance_status, a.is_late,
                EXISTS (
                  SELECT 1 FROM attendance_sessions x
                  WHERE x.attendance_day_id = a.id AND x.session_status = 'ACTIVE'
                ) AS still_working
         FROM attendance_days a
         WHERE a.tenant_id = ? AND a.attendance_date BETWEEN ? AND ?`,
        range
      ),
      queryRows<RowDataPacket[]>(
        `SELECT employee_id, DATE_FORMAT(start_date, '%Y-%m-%d') AS start_date,
                DATE_FORMAT(end_date, '%Y-%m-%d') AS end_date
         FROM leave_requests
         WHERE tenant_id = ? AND approval_status = 'APPROVED' AND end_date >= ? AND start_date <= ?`,
        range
      ),
      queryRows<RowDataPacket[]>(
        `SELECT branch_id, DATE_FORMAT(holiday_date, '%Y-%m-%d') AS date
         FROM holidays WHERE tenant_id = ? AND holiday_date BETWEEN ? AND ?`,
        range
      ),
    ]);
    const dayOf = new Map(days.map((d) => [`${d.employee_id} ${d.date}`, d]));
    const leavesOf = new Map<number, RowDataPacket[]>();
    for (const leave of leaves) {
      const own = leavesOf.get(leave.employee_id);
      if (own) own.push(leave);
      else leavesOf.set(leave.employee_id, [leave]);
    }

    const statusOn = (person: RowDataPacket, on: string) => {
      const day = dayOf.get(`${person.id} ${on}`);
      return getDayStatus({
        date: on,
        now,
        timezone,
        shift: person.start_time && {
          start: person.start_time,
          end: person.end_time,
          graceMinutes: person.grace_minutes,
          weeklyOffs: person.weekly_offs,
        },
        day: day
          ? {
              status: day.attendance_status,
              loginTime: day.login_time,
              logoutTime: day.logout_time,
              isLate: Boolean(day.is_late),
            }
          : null,
        stillWorking: Boolean(day?.still_working),
        onLeave: Boolean(
          leavesOf.get(person.id)?.some((l) => l.start_date <= on && l.end_date >= on)
        ),
        isHoliday: holidays.some(
          (h) => h.date === on && (h.branch_id === null || h.branch_id === person.branch_id)
        ),
      });
    };
    const joinedBy = (on: string) => people.filter((p) => !p.joined_on || p.joined_on <= on);

    res.json({
      date,
      people: joinedBy(date).map((p) => {
        const day = dayOf.get(`${p.id} ${date}`);
        return {
          id: p.id,
          full_name: p.full_name,
          employee_code: p.employee_code,
          branch_name: p.branch_name,
          department_name: p.department_name,
          designation_name: p.designation_name,
          shift_name: p.shift_name,
          profile_photo: signedFileUrl(p.profile_photo),
          login_time: day?.login_time ?? null,
          logout_time: day?.logout_time ?? null,
          working_hours: day?.working_hours ?? 0,
          ...statusOn(p, date),
        };
      }),
      trend: dates.map((on) => {
        const counts: Record<DayStatus, number> = {
          PRESENT: 0, LATE: 0, EARLY: 0, ABSENT: 0, LEAVE: 0, NOT_DUE: 0,
        };
        for (const person of joinedBy(on)) counts[statusOn(person, on).status]++;
        return { date: on, ...counts };
      }),
    });
  }
);

router.get(
  '/month-calendar',
  requirePermission('attendance.view', 'attendance.punch'),
  async (req: AuthenticatedRequest, res: Response) => {
    const tid = req.tenant!.tenantId;
    const nowLocal = new Date().toISOString().slice(0, 7);
    const month = /^\d{4}-\d{2}$/.test(String(req.query.month || ''))
      ? String(req.query.month)
      : nowLocal;

    let empId = req.query.employeeId ? Number(req.query.employeeId) : req.tenant!.employeeId;
    if (req.tenant!.dataScope === 'SELF' && req.tenant!.employeeId) {
      empId = req.tenant!.employeeId;
    }

    const startDate = `${month}-01`;
    const [yr, mo] = month.split('-').map(Number);
    const lastDay = new Date(Date.UTC(yr, mo, 0)).getUTCDate();
    const endDate = `${month}-${String(lastDay).padStart(2, '0')}`;

    const days = empId
      ? await queryRows<RowDataPacket[]>(
          `SELECT DATE_FORMAT(attendance_date, '%Y-%m-%d') AS date,
                  login_time, logout_time, working_hours, attendance_status, is_late
           FROM attendance_days
           WHERE tenant_id = ? AND employee_id = ? AND attendance_date BETWEEN ? AND ?
           ORDER BY attendance_date ASC`,
          [tid, empId, startDate, endDate]
        )
      : [];

    res.json({ month, employeeId: empId ?? null, days });
  }
);

let locTableReady = false;
async function ensureLocationTable() {
  if (locTableReady) return;
  await execSql(`
    CREATE TABLE IF NOT EXISTS attendance_location_logs (
      id BIGINT AUTO_INCREMENT PRIMARY KEY,
      tenant_id BIGINT NOT NULL,
      employee_id BIGINT NOT NULL,
      session_id BIGINT NOT NULL,
      latitude DECIMAL(10, 7) NOT NULL,
      longitude DECIMAL(10, 7) NOT NULL,
      accuracy_meters DECIMAL(10, 2) NULL,
      battery_level TINYINT NULL,
      battery_charging TINYINT(1) NULL,
      device_type VARCHAR(30) NULL,
      recorded_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      INDEX idx_loc_session (tenant_id, session_id, recorded_at)
    )
  `);
  await execSql(`ALTER TABLE attendance_location_logs ADD COLUMN IF NOT EXISTS battery_level TINYINT NULL`).catch(() => {});
  await execSql(`ALTER TABLE attendance_location_logs ADD COLUMN IF NOT EXISTS battery_charging TINYINT(1) NULL`).catch(() => {});
  await execSql(`ALTER TABLE attendance_location_logs ADD COLUMN IF NOT EXISTS device_type VARCHAR(30) NULL`).catch(() => {});
  await execSql(`ALTER TABLE attendance_location_logs ADD COLUMN IF NOT EXISTS network_type VARCHAR(24) NULL`).catch(() => {});
  await execSql(`ALTER TABLE attendance_location_logs ADD COLUMN IF NOT EXISTS signal_bars TINYINT NULL`).catch(() => {});
  await execSql(`ALTER TABLE attendance_location_logs ADD COLUMN IF NOT EXISTS offline_toggles INT NOT NULL DEFAULT 0`).catch(() => {});
  await execSql(`ALTER TABLE attendance_location_logs ADD COLUMN IF NOT EXISTS device_id VARCHAR(80) NULL`).catch(() => {});
  await execSql(`ALTER TABLE attendance_location_logs ADD COLUMN IF NOT EXISTS device_name VARCHAR(120) NULL`).catch(() => {});
  locTableReady = true;
}

let travelAlertsTableReady = false;
async function ensureTravelAlertsTable() {
  if (travelAlertsTableReady) return;
  await execSql(`
    CREATE TABLE IF NOT EXISTS attendance_travel_alerts (
      id BIGINT AUTO_INCREMENT PRIMARY KEY,
      tenant_id BIGINT NOT NULL,
      employee_id BIGINT NOT NULL,
      alert_type ENUM('IMPOSSIBLE_TRAVEL', 'DEVICE_CHANGE', 'BOTH') NOT NULL,
      prev_latitude DECIMAL(10, 7) NOT NULL,
      prev_longitude DECIMAL(10, 7) NOT NULL,
      prev_at DATETIME NOT NULL,
      prev_device_id VARCHAR(80) NULL,
      prev_device_name VARCHAR(120) NULL,
      curr_latitude DECIMAL(10, 7) NOT NULL,
      curr_longitude DECIMAL(10, 7) NOT NULL,
      curr_at DATETIME NOT NULL,
      curr_device_id VARCHAR(80) NULL,
      curr_device_name VARCHAR(120) NULL,
      distance_km DECIMAL(10, 2) NOT NULL,
      elapsed_minutes DECIMAL(10, 2) NOT NULL,
      speed_kmh DECIMAL(10, 2) NOT NULL,
      source ENUM('PUNCH', 'LIVE_GPS') NOT NULL DEFAULT 'PUNCH',
      status ENUM('OPEN', 'CONFIRMED', 'DISMISSED') NOT NULL DEFAULT 'OPEN',
      resolved_by BIGINT NULL,
      resolved_at DATETIME NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      INDEX idx_travel_alerts_tenant_status (tenant_id, status, created_at),
      INDEX idx_travel_alerts_emp (tenant_id, employee_id, created_at)
    )
  `);
  await execSql(`ALTER TABLE attendance_punches ADD COLUMN IF NOT EXISTS client_device_id VARCHAR(80) NULL`).catch(() => {});
  await execSql(`ALTER TABLE attendance_punches ADD COLUMN IF NOT EXISTS client_device_name VARCHAR(120) NULL`).catch(() => {});
  travelAlertsTableReady = true;
}

async function checkImpossibleTravelAndDevice(params: {
  tid: number;
  empId: number;
  latitude: number;
  longitude: number;
  deviceId: string | null;
  deviceName: string | null;
  source: 'PUNCH' | 'LIVE_GPS';
}): Promise<{ alertType: 'IMPOSSIBLE_TRAVEL' | 'DEVICE_CHANGE' | 'BOTH'; reason: string } | null> {
  const { tid, empId, latitude, longitude, deviceId, deviceName, source } = params;
  await ensureLocationTable();
  await ensureTravelAlertsTable();

  const [lastLog] = await queryRows<RowDataPacket[]>(
    `SELECT latitude, longitude, recorded_at AS at, device_id, device_name
     FROM attendance_location_logs
     WHERE tenant_id = ? AND employee_id = ? AND recorded_at >= DATE_SUB(UTC_TIMESTAMP(), INTERVAL 24 HOUR)
     ORDER BY recorded_at DESC, id DESC LIMIT 1`,
    [tid, empId]
  );
  const [lastPunch] = await queryRows<RowDataPacket[]>(
    `SELECT latitude, longitude, punched_at AS at, client_device_id AS device_id, client_device_name AS device_name
     FROM attendance_punches
     WHERE tenant_id = ? AND employee_id = ? AND latitude IS NOT NULL AND longitude IS NOT NULL
       AND punched_at >= DATE_SUB(UTC_TIMESTAMP(), INTERVAL 24 HOUR)
     ORDER BY punched_at DESC, id DESC LIMIT 1`,
    [tid, empId]
  );

  let prev: RowDataPacket | undefined = lastLog;
  if (lastPunch && (!lastLog || new Date(lastPunch.at).getTime() > new Date(lastLog.at).getTime())) {
    prev = lastPunch;
  }
  if (!prev) return null;

  const prevLat = Number(prev.latitude);
  const prevLng = Number(prev.longitude);
  const distanceKm = haversineMeters(prevLat, prevLng, latitude, longitude) / 1000;
  const elapsedMs = Math.max(1000, Date.now() - new Date(prev.at).getTime());
  const elapsedMinutes = elapsedMs / 60000;
  const speedKmh = distanceKm / (elapsedMs / 3600000);
  const prevDeviceId = prev.device_id ? String(prev.device_id) : null;
  const prevDeviceName = prev.device_name ? String(prev.device_name) : null;

  const impossibleTravel = distanceKm >= 5 && elapsedMinutes <= 30 && speedKmh > 120;
  const deviceChange = Boolean(prevDeviceId && deviceId && prevDeviceId !== deviceId && distanceKm >= 0.5);

  if (!impossibleTravel && !deviceChange) return null;

  const alertType: 'IMPOSSIBLE_TRAVEL' | 'DEVICE_CHANGE' | 'BOTH' =
    impossibleTravel && deviceChange ? 'BOTH' : impossibleTravel ? 'IMPOSSIBLE_TRAVEL' : 'DEVICE_CHANGE';

  const parts: string[] = [];
  if (impossibleTravel) {
    parts.push(`Impossible travel: ${distanceKm.toFixed(1)} km in ${Math.max(1, Math.round(elapsedMinutes))} min (${Math.round(speedKmh)} km/h)`);
  }
  if (deviceChange) {
    parts.push(`Device switched: ${prevDeviceName || 'Previous device'} -> ${deviceName || 'New device'} (${distanceKm.toFixed(1)} km apart)`);
  }
  const reason = parts.join(' | ');

  const [recentOpen] = await queryRows<RowDataPacket[]>(
    `SELECT id FROM attendance_travel_alerts
     WHERE tenant_id = ? AND employee_id = ? AND status = 'OPEN' AND alert_type = ?
       AND COALESCE(curr_device_id, '') = ?
       AND created_at >= DATE_SUB(UTC_TIMESTAMP(), INTERVAL 10 MINUTE)
     LIMIT 1`,
    [tid, empId, alertType, deviceId || '']
  );
  if (recentOpen) {
    return { alertType, reason };
  }

  await execSql(
    `INSERT INTO attendance_travel_alerts
       (tenant_id, employee_id, alert_type,
        prev_latitude, prev_longitude, prev_at, prev_device_id, prev_device_name,
        curr_latitude, curr_longitude, curr_at, curr_device_id, curr_device_name,
        distance_km, elapsed_minutes, speed_kmh, source, status)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, UTC_TIMESTAMP(), ?, ?, ?, ?, ?, ?, 'OPEN')`,
    [
      tid,
      empId,
      alertType,
      prevLat,
      prevLng,
      toMySqlUtcDatetime(new Date(prev.at)),
      prevDeviceId,
      prevDeviceName,
      latitude,
      longitude,
      deviceId,
      deviceName,
      Number(distanceKm.toFixed(2)),
      Number(elapsedMinutes.toFixed(2)),
      Number(speedKmh.toFixed(2)),
      source,
    ]
  );

  const [empRow] = await queryRows<RowDataPacket[]>(
    `SELECT full_name FROM employees WHERE tenant_id = ? AND id = ? LIMIT 1`,
    [tid, empId]
  );
  const empName = empRow?.full_name ? String(empRow.full_name) : `Employee #${empId}`;
  await notify(tid, ownersOf(tid), {
    title: impossibleTravel ? 'Impossible Travel Alert' : 'Device Switch Alert',
    message: `${empName}: ${reason}`,
    type: 'ALERT',
    about: 'punch',
    aboutId: empId,
  });

  return { alertType, reason };
}

router.post(
  '/location',
  requirePermission('attendance.punch'),
  async (req: AuthenticatedRequest, res: Response) => {
    await ensureLocationTable();
    await ensureTravelAlertsTable();
    await ensureEmployeeSettingsCols();
    const tid = req.tenant!.tenantId;
    const empId = req.tenant!.employeeId;
    if (!empId) {
      res.json({ tracking: false });
      return;
    }
    const [trackSet] = await queryRows<RowDataPacket[]>(
      `SELECT live_tracking_enabled FROM employee_attendance_settings WHERE tenant_id = ? AND employee_id = ? LIMIT 1`,
      [tid, empId]
    );
    if (trackSet && trackSet.live_tracking_enabled !== undefined && !Number(trackSet.live_tracking_enabled)) {
      res.json({ tracking: false, disabledByAdmin: true });
      return;
    }
    const parsed = z
      .object({
        latitude: z.number().min(-90).max(90),
        longitude: z.number().min(-180).max(180),
        accuracyMeters: z.number().min(0).optional(),
        batteryLevel: z.number().min(0).max(100).nullable().optional(),
        batteryCharging: z.boolean().nullable().optional(),
        deviceType: z.string().trim().max(30).nullable().optional(),
        deviceId: z.string().trim().max(80).nullable().optional(),
        deviceName: z.string().trim().max(120).nullable().optional(),
        networkType: z.string().trim().max(24).nullable().optional(),
        signalBars: z.number().int().min(0).max(4).nullable().optional(),
        offlineToggles: z.number().int().min(0).max(500).optional(),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }

    const [sess] = await queryRows<RowDataPacket[]>(
      `SELECT id FROM attendance_sessions
       WHERE tenant_id = ? AND employee_id = ? AND session_status = 'ACTIVE'
       ORDER BY id DESC LIMIT 1`,
      [tid, empId]
    );
    if (!sess) {
      res.json({ tracking: false });
      return;
    }

    const sessionId = Number(sess.id);
    const [last] = await queryRows<RowDataPacket[]>(
      `SELECT id, latitude, longitude, recorded_at FROM attendance_location_logs
       WHERE tenant_id = ? AND session_id = ?
       ORDER BY id DESC LIMIT 1`,
      [tid, sessionId]
    );

    const movedMeters = last
      ? haversineMeters(
          Number(last.latitude),
          Number(last.longitude),
          parsed.data.latitude,
          parsed.data.longitude
        )
      : 999;
    const ageMs = last ? Date.now() - new Date(last.recorded_at).getTime() : 999999;

    const batLvl =
      parsed.data.batteryLevel !== undefined && parsed.data.batteryLevel !== null
        ? Math.round(parsed.data.batteryLevel)
        : null;
    const batChg =
      parsed.data.batteryCharging !== undefined && parsed.data.batteryCharging !== null
        ? parsed.data.batteryCharging
          ? 1
          : 0
        : null;
    const devType = parsed.data.deviceType ?? null;
    const devId = parsed.data.deviceId ?? null;
    const devName = parsed.data.deviceName ?? devType ?? null;
    const netType = parsed.data.networkType ?? null;
    const sigBars =
      parsed.data.signalBars !== undefined && parsed.data.signalBars !== null
        ? parsed.data.signalBars
        : null;
    const offToggles = parsed.data.offlineToggles ?? 0;

    const travelAlert = await checkImpossibleTravelAndDevice({
      tid,
      empId,
      latitude: parsed.data.latitude,
      longitude: parsed.data.longitude,
      deviceId: devId,
      deviceName: devName,
      source: 'LIVE_GPS',
    });

    if (movedMeters >= 5 || ageMs >= 15000) {
      await execSql(
        `INSERT INTO attendance_location_logs
           (tenant_id, employee_id, session_id, latitude, longitude, accuracy_meters, battery_level, battery_charging, device_type, device_id, device_name, network_type, signal_bars, offline_toggles, recorded_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, UTC_TIMESTAMP())`,
        [
          tid,
          empId,
          sessionId,
          parsed.data.latitude,
          parsed.data.longitude,
          parsed.data.accuracyMeters ?? null,
          batLvl,
          batChg,
          devType,
          devId,
          devName,
          netType,
          sigBars,
          offToggles,
        ]
      );
    } else if (last && (batLvl !== null || devType !== null || devId !== null || netType !== null || offToggles > 0)) {
      await execSql(
        `UPDATE attendance_location_logs
         SET battery_level = COALESCE(?, battery_level),
             battery_charging = COALESCE(?, battery_charging),
             device_type = COALESCE(?, device_type),
             device_id = COALESCE(?, device_id),
             device_name = COALESCE(?, device_name),
             network_type = COALESCE(?, network_type),
             signal_bars = COALESCE(?, signal_bars),
             offline_toggles = GREATEST(offline_toggles, ?)
         WHERE id = ?`,
        [batLvl, batChg, devType, devId, devName, netType, sigBars, offToggles, Number(last.id)]
      );
    }

    await execSql(`UPDATE attendance_sessions SET last_heartbeat = UTC_TIMESTAMP() WHERE id = ?`, [sessionId]);
    res.json({
      tracking: true,
      sessionId,
      alert: travelAlert ? { type: travelAlert.alertType, reason: travelAlert.reason } : null,
    });
  }
);

router.get(
  '/live-map',
  requirePermission('attendance.view', 'attendance.approve'),
  async (req: AuthenticatedRequest, res: Response) => {
    await ensureLocationTable();
    await ensureTravelAlertsTable();
    const tid = req.tenant!.tenantId;

    const employees = await queryRows<RowDataPacket[]>(
      `SELECT e.id AS employee_id, e.full_name, e.employee_code, e.phone,
              b.branch_name, b.address AS branch_address,
              d.department_name, des.designation_name, p.profile_photo,
              (SELECT s.id FROM attendance_sessions s
               WHERE s.tenant_id = e.tenant_id AND s.employee_id = e.id
               ORDER BY (s.session_status = 'ACTIVE') DESC, s.id DESC LIMIT 1) AS latest_session_id,
              (SELECT s.session_status FROM attendance_sessions s
               WHERE s.tenant_id = e.tenant_id AND s.employee_id = e.id
               ORDER BY (s.session_status = 'ACTIVE') DESC, s.id DESC LIMIT 1) AS session_status,
              (SELECT s.login_time FROM attendance_sessions s
               WHERE s.tenant_id = e.tenant_id AND s.employee_id = e.id
               ORDER BY (s.session_status = 'ACTIVE') DESC, s.id DESC LIMIT 1) AS login_time,
              (SELECT s.last_heartbeat FROM attendance_sessions s
               WHERE s.tenant_id = e.tenant_id AND s.employee_id = e.id
               ORDER BY (s.session_status = 'ACTIVE') DESC, s.id DESC LIMIT 1) AS last_heartbeat
       FROM employees e
       LEFT JOIN branches b ON b.id = e.branch_id
       LEFT JOIN departments d ON d.id = e.department_id
       LEFT JOIN designations des ON des.id = e.designation_id
       LEFT JOIN employee_profiles p ON p.employee_id = e.id
       WHERE e.tenant_id = ? AND e.employment_status NOT IN ('RESIGNED', 'TERMINATED')
       ORDER BY (session_status = 'ACTIVE') DESC, e.full_name ASC`,
      [tid]
    );

    const sessionIds = employees.map((e) => e.latest_session_id).filter(Boolean).map(Number);
    const logs =
      sessionIds.length > 0
        ? await queryRows<RowDataPacket[]>(
            `SELECT session_id, latitude, longitude, accuracy_meters, battery_level, battery_charging, device_type, device_name, network_type, signal_bars, offline_toggles, recorded_at
             FROM attendance_location_logs
             WHERE tenant_id = ? AND session_id IN (?)
             ORDER BY recorded_at ASC, id ASC`,
            [tid, sessionIds]
          )
        : [];

    const openAlerts = await queryRows<RowDataPacket[]>(
      `SELECT id, employee_id, alert_type, prev_device_name, curr_device_name, distance_km, elapsed_minutes, speed_kmh, source, created_at
       FROM attendance_travel_alerts
       WHERE tenant_id = ? AND status = 'OPEN'
       ORDER BY created_at DESC, id DESC`,
      [tid]
    );
    const alertByEmp = new Map<number, RowDataPacket>();
    for (const a of openAlerts) {
      const eid = Number(a.employee_id);
      if (!alertByEmp.has(eid)) alertByEmp.set(eid, a);
    }

    const bySession = new Map<
      number,
      {
        lat: number;
        lng: number;
        at: string;
        accuracy: number | null;
        battery: number | null;
        charging: boolean | null;
        deviceType: string | null;
        deviceName: string | null;
        networkType: string | null;
        signalBars: number | null;
        offlineToggles: number;
      }[]
    >();
    for (const l of logs) {
      const sid = Number(l.session_id);
      const list = bySession.get(sid) || [];
      list.push({
        lat: Number(l.latitude),
        lng: Number(l.longitude),
        at: String(l.recorded_at),
        accuracy: l.accuracy_meters !== null && l.accuracy_meters !== undefined ? Number(l.accuracy_meters) : null,
        battery: l.battery_level !== null && l.battery_level !== undefined ? Number(l.battery_level) : null,
        charging: l.battery_charging !== null && l.battery_charging !== undefined ? Boolean(l.battery_charging) : null,
        deviceType: l.device_type ? String(l.device_type) : null,
        deviceName: l.device_name ? String(l.device_name) : null,
        networkType: l.network_type ? String(l.network_type) : null,
        signalBars: l.signal_bars !== null && l.signal_bars !== undefined ? Number(l.signal_bars) : null,
        offlineToggles: Number(l.offline_toggles || 0),
      });
      bySession.set(sid, list);
    }

    const result = employees
      .map((e) => {
        const sid = e.latest_session_id ? Number(e.latest_session_id) : 0;
        const trail = sid ? bySession.get(sid) || [] : [];
        const isLive = e.session_status === 'ACTIVE';
        if (!isLive && trail.length === 0) return null;

        // Filter noisy indoor Wi-Fi jumps (>150m accuracy) when higher-precision points exist
        const cleanTrail = trail.filter((pt) => pt.accuracy === null || pt.accuracy <= 150);
        const calcTrail = cleanTrail.length >= 2 ? cleanTrail : trail;

        let distanceMeters = 0;
        for (let i = 1; i < calcTrail.length; i++) {
          const prev = calcTrail[i - 1];
          const curr = calcTrail[i];
          const step = haversineMeters(prev.lat, prev.lng, curr.lat, curr.lng);
          const dtHours = Math.max(1 / 3600, (new Date(curr.at).getTime() - new Date(prev.at).getTime()) / 3600000);
          const speedKmh = (step / 1000) / dtHours;
          if (step >= 4 && speedKmh <= 180) {
            distanceMeters += step;
          }
        }
        const first = calcTrail[0] || null;
        const latest = trail[trail.length - 1] || null;
        const latestBattery = [...trail].reverse().find((pt) => pt.battery !== null) || latest;
        const straightMeters =
          first && latest ? haversineMeters(first.lat, first.lng, latest.lat, latest.lng) : 0;
        return {
          session_id: sid || Number(e.employee_id),
          employee_id: Number(e.employee_id),
          full_name: e.full_name,
          employee_code: e.employee_code,
          phone: e.phone,
          branch_name: e.branch_name,
          branch_address: e.branch_address,
          department_name: e.department_name,
          designation_name: e.designation_name,
          profile_photo: signedFileUrl(e.profile_photo),
          is_live: isLive,
          login_time: e.login_time,
          last_heartbeat: e.last_heartbeat,
          latitude: latest?.lat ?? null,
          longitude: latest?.lng ?? null,
          last_location_at: latest?.at ?? null,
          battery_level: latestBattery?.battery ?? null,
          battery_charging: latestBattery?.charging ?? null,
          device_type: latest?.deviceType ?? null,
          device_name: latest?.deviceName ?? null,
          network_type: latest?.networkType ?? null,
          signal_bars: latest?.signalBars ?? null,
          offline_toggles: trail.reduce((mx, pt) => Math.max(mx, pt.offlineToggles), 0),
          distance_km: Number((distanceMeters / 1000).toFixed(2)),
          straight_km: Number((straightMeters / 1000).toFixed(2)),
          open_alert: alertByEmp.get(Number(e.employee_id)) || null,
          trail: trail.map(({ lat, lng, at }) => ({ lat, lng, at })),
        };
      })
      .filter(Boolean);

    res.json(result);
  }
);

router.get(
  '/travel-alerts',
  requirePermission('attendance.view', 'attendance.approve'),
  async (req: AuthenticatedRequest, res: Response) => {
    await ensureTravelAlertsTable();
    const tid = req.tenant!.tenantId;
    const statusParam = String(req.query.status || 'OPEN').toUpperCase();
    const whereStatus =
      statusParam === 'ALL'
        ? ''
        : `AND a.status = ${['OPEN', 'CONFIRMED', 'DISMISSED'].includes(statusParam) ? `'${statusParam}'` : `'OPEN'`}`;

    const rows = await queryRows<RowDataPacket[]>(
      `SELECT a.*, e.full_name, e.employee_code, d.department_name, b.branch_name, p.profile_photo
       FROM attendance_travel_alerts a
       JOIN employees e ON e.tenant_id = a.tenant_id AND e.id = a.employee_id
       LEFT JOIN departments d ON d.id = e.department_id
       LEFT JOIN branches b ON b.id = e.branch_id
       LEFT JOIN employee_profiles p ON p.employee_id = e.id
       WHERE a.tenant_id = ? ${whereStatus}
       ORDER BY (a.status = 'OPEN') DESC, a.created_at DESC, a.id DESC
       LIMIT 100`,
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

router.put(
  '/travel-alerts/:id',
  requirePermission('attendance.approve'),
  async (req: AuthenticatedRequest, res: Response) => {
    await ensureTravelAlertsTable();
    const tid = req.tenant!.tenantId;
    const alertId = Number(req.params.id);
    if (!Number.isInteger(alertId) || alertId <= 0) {
      res.status(400).json({ error: 'Invalid alert id' });
      return;
    }
    const parsed = z.object({ status: z.enum(['CONFIRMED', 'DISMISSED']) }).safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    const result = await execSql(
      `UPDATE attendance_travel_alerts
       SET status = ?, resolved_by = ?, resolved_at = UTC_TIMESTAMP()
       WHERE tenant_id = ? AND id = ?`,
      [parsed.data.status, req.user!.id, tid, alertId]
    );
    if (!result.affectedRows) {
      res.status(404).json({ error: 'Alert not found' });
      return;
    }
    res.json({ ok: true, status: parsed.data.status });
  }
);

// ===================== DAILY ATTENDANCE BOARD =====================
const MAX_DAYS = 20_000;
router.get(
  '/days',
  requirePermission('attendance.view'),
  async (req: AuthenticatedRequest, res: Response) => {
    const tid = req.tenant!.tenantId;
    const scope = buildEmployeeScopeFilter(req.tenant!, 'e');
    const conditions: string[] = ['ad.tenant_id = ?', scope.clause];
    const params: unknown[] = [tid, ...scope.params];

    if (req.query.startDate) {
      conditions.push('ad.attendance_date >= ?');
      params.push(String(req.query.startDate));
    }
    if (req.query.endDate) {
      conditions.push('ad.attendance_date <= ?');
      params.push(String(req.query.endDate));
    }
    if (req.query.branchId) {
      conditions.push('e.branch_id = ?');
      params.push(Number(req.query.branchId));
    }
    if (req.query.departmentId) {
      conditions.push('e.department_id = ?');
      params.push(Number(req.query.departmentId));
    }

    const rows = await queryRows<RowDataPacket[]>(
      `SELECT ad.*, e.employee_code, e.full_name, b.branch_name, d.department_name, s.shift_name
       FROM attendance_days ad
       JOIN employees e ON e.tenant_id = ad.tenant_id AND e.id = ad.employee_id
       LEFT JOIN branches b ON b.tenant_id = e.tenant_id AND b.id = e.branch_id
       LEFT JOIN departments d ON d.tenant_id = e.tenant_id AND d.id = e.department_id
       LEFT JOIN shifts s ON s.tenant_id = ad.tenant_id AND s.id = ad.shift_id
       WHERE ${conditions.join(' AND ')}
       ORDER BY ad.attendance_date DESC, e.full_name ASC
       LIMIT ${MAX_DAYS + 1}`,
      params
    );
    // A list that is cut without a word would make a wrong export.
    if (rows.length > MAX_DAYS) {
      res.status(400).json({ error: 'This list is too long. Choose fewer days.' });
      return;
    }
    res.json(rows);
  }
);

// ===================== RAW PUNCH LOGS & UNMAPPED QUEUE =====================
router.get(
  '/punches',
  requirePermission('attendance.view'),
  async (req: AuthenticatedRequest, res: Response) => {
    const tid = req.tenant!.tenantId;
    const scope = buildEmployeeScopeFilter(req.tenant!, 'e');
    const conditions: string[] = ['ap.tenant_id = ?', scope.clause];
    const params: unknown[] = [tid, ...scope.params];

    if (req.query.status) {
      conditions.push('ap.punch_status = ?');
      params.push(String(req.query.status));
    }
    if (req.query.unmapped === 'true') {
      conditions.push('ap.employee_id IS NULL');
    }

    const rows = await queryRows<RowDataPacket[]>(
      `SELECT ap.*, e.full_name, e.employee_code, bd.device_name, bd.serial_number, gf.fence_name
       FROM attendance_punches ap
       LEFT JOIN employees e ON e.tenant_id = ap.tenant_id AND e.id = ap.employee_id
       LEFT JOIN biometric_devices bd ON bd.tenant_id = ap.tenant_id AND bd.id = ap.device_id
       LEFT JOIN geofences gf ON gf.tenant_id = ap.tenant_id AND gf.id = ap.geofence_id
       WHERE ${conditions.join(' AND ')}
       ORDER BY ap.punched_at DESC
       LIMIT 200`,
      params
    );
    res.json(rows);
  }
);

router.post(
  '/punches/:id/map-pin',
  requirePermission('attendance.devices.manage', 'attendance.approve'),
  async (req: AuthenticatedRequest, res: Response) => {
    const tid = req.tenant!.tenantId;
    const punchId = Number(req.params.id);
    const employeeId = Number(req.body?.employeeId);
    if (!employeeId) {
      res.status(400).json({ error: 'employeeId is required' });
      return;
    }

    const [punch] = await queryRows<RowDataPacket[]>(
      `SELECT device_id, device_pin FROM attendance_punches WHERE tenant_id = ? AND id = ?`,
      [tid, punchId]
    );
    if (!punch || !punch.device_id || !punch.device_pin) {
      res.status(404).json({ error: 'Biometric punch not found' });
      return;
    }

    const mapped = await withTransaction((conn) =>
      mapDevicePin(conn, tid, punch.device_id, punch.device_pin, employeeId)
    );
    if (!mapped) {
      res.status(404).json({ error: 'Employee not found' });
      return;
    }

    res.json({ ok: true });
  }
);

// ===================== GEOFENCES =====================
let geofenceColsReady = false;
async function ensureGeofenceCols() {
  if (geofenceColsReady) return;
  await execSql(`ALTER TABLE geofences ADD COLUMN IF NOT EXISTS fence_shape VARCHAR(16) NOT NULL DEFAULT 'CIRCLE'`).catch(() => {});
  await execSql(`ALTER TABLE geofences ADD COLUMN IF NOT EXISTS bounds_json TEXT NULL`).catch(() => {});
  geofenceColsReady = true;
}

interface FenceBounds {
  north: number;
  south: number;
  east: number;
  west: number;
}

interface FencePoint {
  lat: number;
  lng: number;
}

function parseBounds(raw: unknown): FenceBounds | null {
  if (!raw) return null;
  try {
    const obj = typeof raw === 'string' ? JSON.parse(raw) : raw;
    if (
      obj &&
      typeof obj.north === 'number' &&
      typeof obj.south === 'number' &&
      typeof obj.east === 'number' &&
      typeof obj.west === 'number'
    ) {
      return obj as FenceBounds;
    }
  } catch {
    // ignore malformed json
  }
  return null;
}

function parsePoints(raw: unknown): FencePoint[] | null {
  if (!raw) return null;
  try {
    const obj = typeof raw === 'string' ? JSON.parse(raw) : raw;
    const arr = Array.isArray(obj) ? obj : Array.isArray(obj?.points) ? obj.points : null;
    if (
      arr &&
      arr.length >= 3 &&
      arr.every((p: unknown) => {
        const pt = p as FencePoint;
        return pt && typeof pt.lat === 'number' && typeof pt.lng === 'number';
      })
    ) {
      return arr as FencePoint[];
    }
  } catch {
    // ignore
  }
  return null;
}

function isPointInPolygon(lat: number, lng: number, pts: FencePoint[]): boolean {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const xi = pts[i].lat;
    const yi = pts[i].lng;
    const xj = pts[j].lat;
    const yj = pts[j].lng;
    const intersect = yi > lng !== yj > lng && lat < ((xj - xi) * (lng - yi)) / (yj - yi + 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function distToPolygonMeters(lat: number, lng: number, pts: FencePoint[]): number {
  let minDist = Infinity;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    // Sample closest point on segment AB in lat/lng space
    const dx = b.lat - a.lat;
    const dy = b.lng - a.lng;
    const lenSq = dx * dx + dy * dy;
    const t = lenSq > 0 ? Math.max(0, Math.min(1, ((lat - a.lat) * dx + (lng - a.lng) * dy) / lenSq)) : 0;
    const d = haversineMeters(lat, lng, a.lat + t * dx, a.lng + t * dy);
    if (d < minDist) minDist = d;
  }
  return minDist;
}

function evaluateFence(lat: number, lng: number, fence: RowDataPacket): { inside: boolean; distMeters: number } {
  const shape = String(fence.fence_shape || 'CIRCLE').toUpperCase();
  const pts = shape === 'SQUARE' ? parsePoints(fence.bounds_json) : null;
  if (pts) {
    const inside = isPointInPolygon(lat, lng, pts);
    const distMeters = inside ? 0 : distToPolygonMeters(lat, lng, pts);
    return { inside, distMeters };
  }
  const bounds = shape === 'SQUARE' ? parseBounds(fence.bounds_json) : null;
  if (bounds) {
    const inside = lat >= bounds.south && lat <= bounds.north && lng >= bounds.west && lng <= bounds.east;
    const clampedLat = Math.min(Math.max(lat, bounds.south), bounds.north);
    const clampedLng = Math.min(Math.max(lng, bounds.west), bounds.east);
    const distMeters = inside ? 0 : haversineMeters(lat, lng, clampedLat, clampedLng);
    return { inside, distMeters };
  }
  const distMeters = haversineMeters(lat, lng, Number(fence.latitude), Number(fence.longitude));
  return { inside: distMeters <= Number(fence.radius_meters), distMeters };
}

router.get('/geofences', requirePermission('attendance.view', 'attendance.punch', 'attendance.geofence.manage'), async (req: AuthenticatedRequest, res: Response) => {
  await ensureGeofenceCols();
  const rows = await queryRows<RowDataPacket[]>(
    `SELECT g.*, b.branch_name
     FROM geofences g
     JOIN branches b ON b.tenant_id = g.tenant_id AND b.id = g.branch_id
     WHERE g.tenant_id = ?
     ORDER BY g.fence_name`,
    [req.tenant!.tenantId]
  );
  res.json(
    rows.map((r) => ({
      ...r,
      fence_shape: String(r.fence_shape || 'CIRCLE').toUpperCase(),
      bounds: parseBounds(r.bounds_json),
      points: parsePoints(r.bounds_json),
    }))
  );
});

router.post(
  '/geofences',
  requirePermission('attendance.geofence.manage'),
  async (req: AuthenticatedRequest, res: Response) => {
    await ensureGeofenceCols();
    const schema = z.object({
      branchId: z.number().int().positive(),
      fenceName: z.string().min(1).max(150),
      latitude: z.number().min(-90).max(90),
      longitude: z.number().min(-180).max(180),
      radiusMeters: z.number().int().min(10).max(50000).default(100),
      fenceShape: z.enum(['CIRCLE', 'SQUARE']).default('CIRCLE'),
      points: z
        .array(
          z.object({
            lat: z.number().min(-90).max(90),
            lng: z.number().min(-180).max(180),
          })
        )
        .min(3)
        .max(12)
        .nullable()
        .optional(),
      bounds: z
        .object({
          north: z.number().min(-90).max(90),
          south: z.number().min(-90).max(90),
          east: z.number().min(-180).max(180),
          west: z.number().min(-180).max(180),
        })
        .nullable()
        .optional(),
      isActive: z.boolean().default(true),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    const d = parsed.data;
    const pts = d.points && d.points.length >= 3 ? d.points : null;
    const normBounds = pts
      ? {
          north: Math.max(...pts.map((p) => p.lat)),
          south: Math.min(...pts.map((p) => p.lat)),
          east: Math.max(...pts.map((p) => p.lng)),
          west: Math.min(...pts.map((p) => p.lng)),
        }
      : d.bounds
        ? {
            north: Math.max(d.bounds.north, d.bounds.south),
            south: Math.min(d.bounds.north, d.bounds.south),
            east: Math.max(d.bounds.east, d.bounds.west),
            west: Math.min(d.bounds.east, d.bounds.west),
          }
        : null;

    const centerLat = pts
      ? pts.reduce((s, p) => s + p.lat, 0) / pts.length
      : normBounds
        ? (normBounds.north + normBounds.south) / 2
        : d.latitude;
    const centerLng = pts
      ? pts.reduce((s, p) => s + p.lng, 0) / pts.length
      : normBounds
        ? (normBounds.east + normBounds.west) / 2
        : d.longitude;
    const computedRadius = normBounds
      ? Math.max(10, Math.round(haversineMeters(centerLat, centerLng, normBounds.north, normBounds.east)))
      : d.radiusMeters;

    const storedJson = pts
      ? JSON.stringify({ ...normBounds, points: pts })
      : normBounds
        ? JSON.stringify(normBounds)
        : null;

    const result = await execSql(
      `INSERT INTO geofences (tenant_id, branch_id, fence_name, latitude, longitude, radius_meters, fence_shape, bounds_json, is_active)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        req.tenant!.tenantId,
        d.branchId,
        d.fenceName,
        centerLat,
        centerLng,
        computedRadius,
        pts || normBounds ? 'SQUARE' : d.fenceShape,
        storedJson,
        d.isActive,
      ]
    );
    res.status(201).json({ id: result.insertId });
  }
);

router.delete(
  '/geofences/:id',
  requirePermission('attendance.geofence.manage'),
  async (req: AuthenticatedRequest, res: Response) => {
    await ensureGeofenceCols();
    const tid = req.tenant!.tenantId;
    const id = Number(req.params.id);
    if (!Number.isFinite(id) || id <= 0) {
      res.status(400).json({ error: 'Invalid geofence id' });
      return;
    }
    await execSql(
      `UPDATE attendance_punches SET geofence_id = NULL WHERE tenant_id = ? AND geofence_id = ?`,
      [tid, id]
    );
    const del = await execSql(`DELETE FROM geofences WHERE tenant_id = ? AND id = ?`, [tid, id]);
    if (!del.affectedRows) {
      res.status(404).json({ error: 'Geofence not found' });
      return;
    }
    res.json({ ok: true });
  }
);

router.patch(
  '/geofences/:id',
  requirePermission('attendance.geofence.manage'),
  async (req: AuthenticatedRequest, res: Response) => {
    await ensureGeofenceCols();
    const tid = req.tenant!.tenantId;
    const id = Number(req.params.id);
    if (!Number.isFinite(id) || id <= 0) {
      res.status(400).json({ error: 'Invalid geofence id' });
      return;
    }
    const d = req.body || {};
    const pts: Array<{ lat: number; lng: number }> | null =
      Array.isArray(d.points) && d.points.length >= 3
        ? d.points
            .map((p: unknown) => {
              const obj = p as Record<string, unknown>;
              return { lat: Number(obj?.lat), lng: Number(obj?.lng) };
            })
            .filter((p: { lat: number; lng: number }) => Number.isFinite(p.lat) && Number.isFinite(p.lng))
        : null;

    const normBounds =
      pts && pts.length >= 3
        ? {
            north: Math.max(...pts.map((p) => p.lat)),
            south: Math.min(...pts.map((p) => p.lat)),
            east: Math.max(...pts.map((p) => p.lng)),
            west: Math.min(...pts.map((p) => p.lng)),
          }
        : null;

    const centerLat =
      pts && pts.length >= 3
        ? pts.reduce((s, p) => s + p.lat, 0) / pts.length
        : d.latitude != null
          ? Number(d.latitude)
          : null;
    const centerLng =
      pts && pts.length >= 3
        ? pts.reduce((s, p) => s + p.lng, 0) / pts.length
        : d.longitude != null
          ? Number(d.longitude)
          : null;
    const computedRadius = normBounds && centerLat != null && centerLng != null
      ? Math.max(10, Math.round(haversineMeters(centerLat, centerLng, normBounds.north, normBounds.east)))
      : d.radiusMeters != null
        ? Number(d.radiusMeters)
        : null;

    const nextShape =
      pts && pts.length >= 3
        ? 'SQUARE'
        : d.fenceShape === 'CIRCLE' || d.fenceShape === 'SQUARE'
          ? d.fenceShape
          : null;
    const nextBoundsJson =
      pts && pts.length >= 3
        ? JSON.stringify({ ...normBounds, points: pts })
        : d.fenceShape === 'CIRCLE'
          ? null
          : undefined;

    const branchId = d.branchId != null && Number.isFinite(Number(d.branchId)) ? Number(d.branchId) : null;

    if (nextBoundsJson !== undefined) {
      await execSql(
        `UPDATE geofences
         SET branch_id = COALESCE(?, branch_id),
             fence_name = COALESCE(?, fence_name),
             latitude = COALESCE(?, latitude),
             longitude = COALESCE(?, longitude),
             radius_meters = COALESCE(?, radius_meters),
             fence_shape = COALESCE(?, fence_shape),
             bounds_json = ?,
             is_active = COALESCE(?, is_active)
         WHERE tenant_id = ? AND id = ?`,
        [
          branchId,
          d.fenceName ?? null,
          centerLat,
          centerLng,
          computedRadius,
          nextShape,
          nextBoundsJson,
          typeof d.isActive === 'boolean' ? d.isActive : null,
          tid,
          id,
        ]
      );
    } else {
      await execSql(
        `UPDATE geofences
         SET branch_id = COALESCE(?, branch_id),
             fence_name = COALESCE(?, fence_name),
             latitude = COALESCE(?, latitude),
             longitude = COALESCE(?, longitude),
             radius_meters = COALESCE(?, radius_meters),
             fence_shape = COALESCE(?, fence_shape),
             is_active = COALESCE(?, is_active)
         WHERE tenant_id = ? AND id = ?`,
        [
          branchId,
          d.fenceName ?? null,
          centerLat,
          centerLng,
          computedRadius,
          nextShape,
          typeof d.isActive === 'boolean' ? d.isActive : null,
          tid,
          id,
        ]
      );
    }
    res.json({ ok: true });
  }
);

router.get(
  '/geofence-mode',
  requirePermission('attendance.view', 'attendance.geofence.manage'),
  async (req: AuthenticatedRequest, res: Response) => {
    const tid = req.tenant!.tenantId;
    const [row] = await queryRows<RowDataPacket[]>(
      `SELECT COUNT(*) AS total, SUM(CASE WHEN require_geofence = TRUE THEN 1 ELSE 0 END) AS strict_count
       FROM employee_attendance_settings WHERE tenant_id = ?`,
      [tid]
    );
    const allowAnywhere = Number(row?.strict_count || 0) === 0;
    res.json({ allowAnywhere });
  }
);

router.put(
  '/geofence-mode',
  requirePermission('attendance.geofence.manage'),
  async (req: AuthenticatedRequest, res: Response) => {
    const tid = req.tenant!.tenantId;
    const allowAnywhere = Boolean(req.body?.allowAnywhere);
    const requireGeofence = !allowAnywhere;
    await execSql(
      `INSERT INTO employee_attendance_settings (tenant_id, employee_id, allow_web, allow_gps, allow_face, allow_biometric, require_geofence)
       SELECT ?, id, TRUE, TRUE, TRUE, TRUE, ? FROM employees WHERE tenant_id = ?
       ON DUPLICATE KEY UPDATE
         allow_gps = TRUE,
         allow_web = TRUE,
         require_geofence = VALUES(require_geofence)`,
      [tid, requireGeofence, tid]
    );
    res.json({ allowAnywhere, requireGeofence });
  }
);

// ===================== BIOMETRIC DEVICES =====================
router.get('/devices', requirePermission('attendance.view', 'attendance.devices.manage'), async (req: AuthenticatedRequest, res: Response) => {
  const rows = await queryRows<RowDataPacket[]>(
    `SELECT bd.id, bd.branch_id, bd.serial_number, bd.device_name, bd.model, bd.direction,
            bd.timezone, bd.last_seen_at, bd.is_active, b.branch_name,
            bd.secret_hash IS NOT NULL AS has_key
     FROM biometric_devices bd
     JOIN branches b ON b.tenant_id = bd.tenant_id AND b.id = bd.branch_id
     WHERE bd.tenant_id = ?
     ORDER BY bd.device_name`,
    [req.tenant!.tenantId]
  );
  res.json(rows);
});

router.post(
  '/devices',
  requirePermission('attendance.devices.manage'),
  async (req: AuthenticatedRequest, res: Response) => {
    const schema = z.object({
      branchId: z.number().int().positive(),
      serialNumber: z.string().min(1).max(60),
      deviceName: z.string().min(1).max(150),
      model: z.string().max(80).optional(),
      direction: z.enum(['IN', 'OUT', 'BOTH']).default('BOTH'),
      timezone: z.string().default('Asia/Kolkata'),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    const d = parsed.data;
    const deviceKey = generateRandomToken(24);
    const result = await execSql(
      `INSERT INTO biometric_devices
         (tenant_id, branch_id, serial_number, secret_hash, device_name, model, direction, timezone)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        req.tenant!.tenantId, d.branchId, d.serialNumber, sha256(deviceKey),
        d.deviceName, d.model ?? null, d.direction, d.timezone,
      ]
    );
    // The key is shown only this once. The database keeps just its hash.
    res.status(201).json({ id: result.insertId, deviceKey });
  }
);

// Makes a new key. The old one stops working at once.
router.post(
  '/devices/:id/key',
  requirePermission('attendance.devices.manage'),
  async (req: AuthenticatedRequest, res: Response) => {
    const { tenantId } = req.tenant!;
    const deviceId = Number(req.params.id);
    const deviceKey = generateRandomToken(24);
    const result = await execSql(
      `UPDATE biometric_devices SET secret_hash = ? WHERE tenant_id = ? AND id = ?`,
      [sha256(deviceKey), tenantId, deviceId]
    );
    if (result.affectedRows === 0) {
      res.status(404).json({ error: 'Machine not found' });
      return;
    }
    await recordAudit({
      tenantId,
      userId: req.user!.id,
      moduleCode: 'attendance',
      action: 'DEVICE_KEY_CREATED',
      entityType: 'biometric_devices',
      entityId: deviceId,
      req,
    });
    res.json({ deviceKey });
  }
);

router.get('/devices/:id/mappings', requirePermission('attendance.view', 'attendance.devices.manage'), async (req: AuthenticatedRequest, res: Response) => {
  const rows = await queryRows<RowDataPacket[]>(
    `SELECT m.*, e.full_name, e.employee_code
     FROM device_employee_map m
     JOIN employees e ON e.tenant_id = m.tenant_id AND e.id = m.employee_id
     WHERE m.tenant_id = ? AND m.device_id = ?
     ORDER BY m.device_pin`,
    [req.tenant!.tenantId, Number(req.params.id)]
  );
  res.json(rows);
});

router.post(
  '/devices/:id/mappings',
  requirePermission('attendance.devices.manage'),
  async (req: AuthenticatedRequest, res: Response) => {
    const schema = z.object({
      devicePin: z.string().min(1).max(30),
      employeeId: z.number().int().positive(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    const { devicePin, employeeId } = parsed.data;
    const mapped = await withTransaction((conn) =>
      mapDevicePin(conn, req.tenant!.tenantId, Number(req.params.id), devicePin, employeeId)
    );
    if (!mapped) {
      res.status(404).json({ error: 'Machine or employee not found' });
      return;
    }
    res.status(201).json({ ok: true });
  }
);

// ===================== REGULARIZATIONS =====================
router.get('/regularizations', requirePermission('attendance.view', 'attendance.approve'), async (req: AuthenticatedRequest, res: Response) => {
  const scope = buildEmployeeScopeFilter(req.tenant!, 'e');
  const rows = await queryRows<RowDataPacket[]>(
    `SELECT ar.*, e.full_name, e.employee_code
     FROM attendance_regularizations ar
     JOIN employees e ON e.tenant_id = ar.tenant_id AND e.id = ar.employee_id
     WHERE ar.tenant_id = ? AND ${scope.clause}
     ORDER BY ar.created_at DESC`,
    [req.tenant!.tenantId, ...scope.params]
  );
  res.json(rows);
});

router.post(
  '/regularizations',
  requirePermission('attendance.punch'),
  async (req: AuthenticatedRequest, res: Response) => {
    const empId = req.tenant!.employeeId;
    if (!empId) {
      res.status(400).json({ error: 'Employee profile required' });
      return;
    }
    const schema = z.object({
      attendanceDate: z.string(),
      requestedLogin: z.string().optional(),
      requestedLogout: z.string().optional(),
      reason: z.string().min(3),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    const d = parsed.data;
    const result = await execSql(
      `INSERT INTO attendance_regularizations
       (tenant_id, employee_id, attendance_date, requested_login, requested_logout, reason)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [
        req.tenant!.tenantId,
        empId,
        d.attendanceDate,
        d.requestedLogin ? toMySqlUtcDatetime(new Date(d.requestedLogin)) : null,
        d.requestedLogout ? toMySqlUtcDatetime(new Date(d.requestedLogout)) : null,
        d.reason,
      ]
    );
    await notify(req.tenant!.tenantId, approversOf(req.tenant!.tenantId, empId, 'attendance.approve'), {
      title: 'Correction request',
      message: '{name} asks to correct the attendance of {date}.',
      values: { name: req.user!.fullName, date: d.attendanceDate },
      about: 'correction',
      aboutId: result.insertId,
    });
    res.status(201).json({ id: result.insertId });
  }
);

router.patch(
  '/regularizations/:id',
  requirePermission('attendance.approve'),
  async (req: AuthenticatedRequest, res: Response) => {
    const id = Number(req.params.id);
    const status = String(req.body?.approvalStatus);
    if (!['APPROVED', 'REJECTED'].includes(status)) {
      res.status(400).json({ error: 'Invalid approvalStatus' });
      return;
    }

    const tid = req.tenant!.tenantId;
    const [reg] = await queryRows<RowDataPacket[]>(
      `SELECT * FROM attendance_regularizations WHERE tenant_id = ? AND id = ?`,
      [tid, id]
    );
    if (!reg || !(await isInScope(req.tenant!, reg.employee_id))) {
      res.status(404).json({ error: 'Regularization not found' });
      return;
    }

    await withTransaction(async (conn) => {
      await conn.execute(
        `UPDATE attendance_regularizations
         SET approval_status = ?, approved_by = ?, approved_at = UTC_TIMESTAMP()
         WHERE tenant_id = ? AND id = ?`,
        [status, req.user!.id, tid, id]
      );
      if (status === 'APPROVED') {
        await conn.execute(
          `INSERT INTO attendance_days
           (tenant_id, employee_id, attendance_date, login_time, logout_time, attendance_status, remarks)
           VALUES (?, ?, ?, ?, ?, 'PRESENT', ?)
           ON DUPLICATE KEY UPDATE
             login_time = COALESCE(VALUES(login_time), login_time),
             logout_time = COALESCE(VALUES(logout_time), logout_time),
             attendance_status = 'PRESENT',
             remarks = VALUES(remarks)`,
          [
            tid,
            reg.employee_id,
            reg.attendance_date,
            reg.requested_login,
            reg.requested_logout,
            `Regularized: ${reg.reason}`,
          ]
        );
        const date = reg.attendance_date.toISOString().slice(0, 10);
        await updateCorrectedDay(conn, tid, reg.employee_id, date);
      }
    });
    const approved = status === 'APPROVED';
    await notify(tid, loginOf(tid, reg.employee_id), {
      title: approved ? 'Correction approved' : 'Correction rejected',
      message: approved
        ? 'Your attendance of {date} was corrected.'
        : 'Your correction for {date} was not accepted.',
      values: { date: reg.attendance_date.toISOString().slice(0, 10) },
      type: approved ? 'SUCCESS' : 'WARNING',
      about: 'correction',
      aboutId: id,
    });

    res.json({ ok: true });
  }
);

const localTime = z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/);

/** A manager adds or corrects one day's working hours. Saved as an approved correction. */
router.post(
  '/working-hours',
  requirePermission('attendance.approve'),
  async (req: AuthenticatedRequest, res: Response) => {
    const parsed = z
      .object({
        employeeId: z.number().int().positive(),
        date: z.string().date(),
        login: localTime,
        logout: localTime,
        reason: z.string().trim().min(3).max(500),
      })
      .refine((d) => d.login < d.logout, { message: 'Check-out must be after check-in' })
      .safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    const d = parsed.data;
    const { tenantId: tid, timezone } = req.tenant!;
    if (!(await isInScope(req.tenant!, d.employeeId))) {
      res.status(404).json({ error: 'Employee not found' });
      return;
    }
    const login = localToUtc(d.login, timezone);
    const logout = localToUtc(d.logout, timezone);
    const hours = (logout.getTime() - login.getTime()) / 3_600_000;
    if (hours > 24 || d.login.slice(0, 10) !== d.date || logout > new Date()) {
      res.status(400).json({ error: 'Check the date and times' });
      return;
    }
    const [closed] = await queryRows<RowDataPacket[]>(
      `SELECT id FROM payroll_runs WHERE tenant_id = ? AND pay_month = ?`,
      [tid, `${d.date.slice(0, 7)}-01`]
    );
    if (closed) {
      res.status(400).json({ error: 'The payroll of this month is closed' });
      return;
    }

    const [before] = await queryRows<RowDataPacket[]>(
      `SELECT login_time, logout_time, working_hours FROM attendance_days
       WHERE tenant_id = ? AND employee_id = ? AND attendance_date = ?`,
      [tid, d.employeeId, d.date]
    );
    await withTransaction(async (conn) => {
      const [[employee]] = await conn.query<RowDataPacket[]>(
        `SELECT e.shift_id, COALESCE(s.half_day_minutes, 240) AS half_day_minutes
         FROM employees e LEFT JOIN shifts s ON s.id = e.shift_id
         WHERE e.id = ? FOR UPDATE`,
        [d.employeeId]
      );
      const times = [toMySqlUtcDatetime(login), toMySqlUtcDatetime(logout)];
      await conn.query(
        `INSERT INTO attendance_regularizations
           (tenant_id, employee_id, attendance_date, requested_login, requested_logout, reason,
            approval_status, approved_by, approved_at)
         VALUES (?, ?, ?, ?, ?, ?, 'APPROVED', ?, UTC_TIMESTAMP())`,
        [tid, d.employeeId, d.date, ...times, d.reason, req.user!.id]
      );
      await conn.query(
        `INSERT INTO attendance_days
           (tenant_id, employee_id, attendance_date, shift_id, login_time, logout_time,
            attendance_status, remarks)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE
           login_time = VALUES(login_time),
           logout_time = VALUES(logout_time),
           attendance_status = VALUES(attendance_status),
           remarks = VALUES(remarks)`,
        [
          tid, d.employeeId, d.date, employee.shift_id, ...times,
          hours * 60 < employee.half_day_minutes ? 'HALF_DAY' : 'PRESENT', d.reason,
        ]
      );
      await updateCorrectedDay(conn, tid, d.employeeId, d.date);
    });
    await recordAudit({
      tenantId: tid,
      userId: req.user!.id,
      moduleCode: 'attendance',
      action: 'WORKING_HOURS_SET',
      entityType: 'employees',
      entityId: d.employeeId,
      oldValues: before,
      newValues: { date: d.date, login: d.login, logout: d.logout, reason: d.reason },
      req,
    });
    await notify(tid, loginOf(tid, d.employeeId), {
      title: 'Working hours changed',
      message: '{name} changed your working hours of {date}. Reason: {reason}',
      values: { name: req.user!.fullName, date: d.date, reason: d.reason },
      about: 'hours',
      aboutId: d.employeeId,
    });
    res.status(201).json({ ok: true });
  }
);

// ===================== LEAVES & HOLIDAYS =====================
router.get('/leave-types', async (req: AuthenticatedRequest, res: Response) => {
  const rows = await queryRows<RowDataPacket[]>(
    `SELECT * FROM leave_types WHERE tenant_id = ? ORDER BY leave_name`,
    [req.tenant!.tenantId]
  );
  res.json(rows);
});

router.post(
  '/leave-types',
  requirePermission('attendance.configure'),
  async (req: AuthenticatedRequest, res: Response) => {
    const schema = z.object({
      leaveName: z.string().min(1).max(100),
      annualQuota: z.number().min(0).max(365),
      isPaid: z.boolean().default(true),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    const result = await execSql(
      `INSERT INTO leave_types (tenant_id, leave_name, annual_quota, is_paid) VALUES (?, ?, ?, ?)`,
      [req.tenant!.tenantId, parsed.data.leaveName, parsed.data.annualQuota, parsed.data.isPaid]
    );
    res.status(201).json({ id: result.insertId });
  }
);

router.get('/leave-balances', requirePermission('leave.apply', 'leave.approve', 'attendance.view'), async (req: AuthenticatedRequest, res: Response) => {
  const year = Number(req.query.year || new Date().getUTCFullYear());
  const scope = buildEmployeeScopeFilter(req.tenant!, 'e');
  const rows = await queryRows<RowDataPacket[]>(
    `SELECT lb.*, lt.leave_name, lt.is_paid, e.full_name, e.employee_code
     FROM leave_balances lb
     JOIN leave_types lt ON lt.tenant_id = lb.tenant_id AND lt.id = lb.leave_type_id
     JOIN employees e ON e.tenant_id = lb.tenant_id AND e.id = lb.employee_id
     WHERE lb.tenant_id = ? AND lb.leave_year = ? AND ${scope.clause}
     ORDER BY e.full_name, lt.leave_name`,
    [req.tenant!.tenantId, year, ...scope.params]
  );
  res.json(rows);
});

router.post(
  '/leave-balances',
  requirePermission('attendance.configure', 'leave.approve'),
  async (req: AuthenticatedRequest, res: Response) => {
    const schema = z.object({
      employeeId: z.number().int().positive(),
      leaveTypeId: z.number().int().positive(),
      leaveYear: z.number().int().min(2000).max(2100),
      allotted: z.number().min(0),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    const d = parsed.data;
    await execSql(
      `INSERT INTO leave_balances (tenant_id, employee_id, leave_type_id, leave_year, allotted, used)
       VALUES (?, ?, ?, ?, ?, 0)
       ON DUPLICATE KEY UPDATE allotted = VALUES(allotted)`,
      [req.tenant!.tenantId, d.employeeId, d.leaveTypeId, d.leaveYear, d.allotted]
    );
    res.status(201).json({ ok: true });
  }
);

router.get('/leave-requests', requirePermission('leave.apply', 'leave.approve', 'attendance.view'), async (req: AuthenticatedRequest, res: Response) => {
  const scope = buildEmployeeScopeFilter(req.tenant!, 'e');
  const rows = await queryRows<RowDataPacket[]>(
    `SELECT lr.*, lt.leave_name, e.full_name, e.employee_code
     FROM leave_requests lr
     JOIN leave_types lt ON lt.tenant_id = lr.tenant_id AND lt.id = lr.leave_type_id
     JOIN employees e ON e.tenant_id = lr.tenant_id AND e.id = lr.employee_id
     WHERE lr.tenant_id = ? AND ${scope.clause}
     ORDER BY lr.created_at DESC`,
    [req.tenant!.tenantId, ...scope.params]
  );
  res.json(rows);
});

router.post(
  '/leave-requests',
  requirePermission('leave.apply'),
  async (req: AuthenticatedRequest, res: Response) => {
    const empId = req.tenant!.employeeId;
    if (!empId) {
      res.status(400).json({ error: 'Employee profile required' });
      return;
    }
    const schema = z.object({
      leaveTypeId: z.number().int().positive(),
      startDate: z.string(),
      endDate: z.string(),
      totalDays: z.number().positive(),
      reason: z.string().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    const d = parsed.data;
    const result = await execSql(
      `INSERT INTO leave_requests (tenant_id, employee_id, leave_type_id, start_date, end_date, total_days, reason)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [req.tenant!.tenantId, empId, d.leaveTypeId, d.startDate, d.endDate, d.totalDays, d.reason ?? null]
    );
    await notify(req.tenant!.tenantId, approversOf(req.tenant!.tenantId, empId, 'leave.approve'), {
      title: 'Leave request',
      message: '{name} asks for leave from {date}. Days: {n}',
      values: { name: req.user!.fullName, n: d.totalDays, date: d.startDate },
      about: 'leave',
      aboutId: result.insertId,
    });
    res.status(201).json({ id: result.insertId });
  }
);

router.patch(
  '/leave-requests/:id',
  requirePermission('leave.approve'),
  async (req: AuthenticatedRequest, res: Response) => {
    const id = Number(req.params.id);
    const status = String(req.body?.approvalStatus);
    if (!['APPROVED', 'REJECTED'].includes(status)) {
      res.status(400).json({ error: 'Invalid approvalStatus' });
      return;
    }

    const tid = req.tenant!.tenantId;
    const [lr] = await queryRows<RowDataPacket[]>(
      `SELECT * FROM leave_requests WHERE tenant_id = ? AND id = ?`,
      [tid, id]
    );
    if (!lr || !(await isInScope(req.tenant!, lr.employee_id))) {
      res.status(404).json({ error: 'Leave request not found' });
      return;
    }

    await withTransaction(async (conn) => {
      await conn.execute(
        `UPDATE leave_requests
         SET approval_status = ?, approved_by = ?, approved_at = UTC_TIMESTAMP()
         WHERE tenant_id = ? AND id = ?`,
        [status, req.user!.id, tid, id]
      );
      if (status === 'APPROVED' && lr.approval_status !== 'APPROVED') {
        const year = new Date(lr.start_date).getUTCFullYear();
        await conn.execute(
          `INSERT INTO leave_balances (tenant_id, employee_id, leave_type_id, leave_year, allotted, used)
           VALUES (?, ?, ?, ?, 0, ?)
           ON DUPLICATE KEY UPDATE used = used + VALUES(used)`,
          [tid, lr.employee_id, lr.leave_type_id, year, lr.total_days]
        );
      }
    });
    const approved = status === 'APPROVED';
    await notify(tid, loginOf(tid, lr.employee_id), {
      title: approved ? 'Leave approved' : 'Leave rejected',
      message: approved
        ? 'Your leave from {date} is approved.'
        : 'Your leave from {date} is not approved.',
      values: { date: new Date(lr.start_date).toISOString().slice(0, 10) },
      type: approved ? 'SUCCESS' : 'WARNING',
      about: 'leave',
      aboutId: id,
    });

    res.json({ ok: true });
  }
);

router.get('/holidays', async (req: AuthenticatedRequest, res: Response) => {
  const rows = await queryRows<RowDataPacket[]>(
    `SELECT h.*, b.branch_name
     FROM holidays h
     LEFT JOIN branches b ON b.tenant_id = h.tenant_id AND b.id = h.branch_id
     WHERE h.tenant_id = ?
     ORDER BY h.holiday_date ASC`,
    [req.tenant!.tenantId]
  );
  res.json(rows);
});

router.post(
  '/holidays',
  requirePermission('attendance.configure'),
  async (req: AuthenticatedRequest, res: Response) => {
    const schema = z.object({
      branchId: z.number().int().positive().nullable().optional(),
      holidayName: z.string().min(1).max(150),
      holidayDate: z.string(),
      description: z.string().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    const d = parsed.data;
    const result = await execSql(
      `INSERT INTO holidays (tenant_id, branch_id, holiday_name, holiday_date, description)
       VALUES (?, ?, ?, ?, ?)`,
      [req.tenant!.tenantId, d.branchId ?? null, d.holidayName, d.holidayDate, d.description ?? null]
    );
    res.status(201).json({ id: result.insertId });
  }
);

router.delete(
  '/holidays/:id',
  requirePermission('attendance.configure'),
  async (req: AuthenticatedRequest, res: Response) => {
    await execSql(
      `DELETE FROM holidays WHERE tenant_id = ? AND id = ?`,
      [req.tenant!.tenantId, Number(req.params.id)]
    );
    res.json({ ok: true });
  }
);

let empSettingsColsReady = false;
async function ensureEmployeeSettingsCols() {
  if (empSettingsColsReady) return;
  await execSql(`ALTER TABLE employee_attendance_settings ADD COLUMN IF NOT EXISTS live_tracking_enabled TINYINT(1) NOT NULL DEFAULT 1`).catch(() => {});
  empSettingsColsReady = true;
}

router.get(
  '/employee-settings',
  requirePermission('attendance.configure', 'attendance.geofence.manage'),
  async (req: AuthenticatedRequest, res: Response) => {
    await ensureEmployeeSettingsCols();
    const tid = req.tenant!.tenantId;
    const scope = buildEmployeeScopeFilter(req.tenant!, 'e');
    const rows = await queryRows<RowDataPacket[]>(
      `SELECT e.id AS employee_id, e.full_name, e.employee_code,
              b.branch_name, des.designation_name,
              COALESCE(s.allow_web, TRUE) AS allow_web,
              COALESCE(s.allow_gps, TRUE) AS allow_gps,
              COALESCE(s.allow_face, TRUE) AS allow_face,
              COALESCE(s.allow_biometric, TRUE) AS allow_biometric,
              COALESCE(s.require_geofence, FALSE) AS require_geofence,
              COALESCE(s.live_tracking_enabled, TRUE) AS live_tracking_enabled
       FROM employees e
       LEFT JOIN branches b ON b.id = e.branch_id
       LEFT JOIN designations des ON des.id = e.designation_id
       LEFT JOIN employee_attendance_settings s ON s.tenant_id = e.tenant_id AND s.employee_id = e.id
       WHERE e.tenant_id = ? AND e.employment_status NOT IN ('RESIGNED', 'TERMINATED') AND ${scope.clause}
       ORDER BY e.full_name ASC`,
      [tid, ...scope.params]
    );
    res.json(
      rows.map((r) => ({
        ...r,
        allow_web: Boolean(r.allow_web),
        allow_gps: Boolean(r.allow_gps),
        allow_face: Boolean(r.allow_face),
        allow_biometric: Boolean(r.allow_biometric),
        require_geofence: Boolean(r.require_geofence),
        live_tracking_enabled: Boolean(r.live_tracking_enabled),
      }))
    );
  }
);

router.put(
  '/settings/:employeeId',
  requirePermission('attendance.configure', 'attendance.geofence.manage'),
  async (req: AuthenticatedRequest, res: Response) => {
    await ensureEmployeeSettingsCols();
    const empId = Number(req.params.employeeId);
    const schema = z.object({
      allowWeb: z.boolean(),
      allowGps: z.boolean(),
      allowFace: z.boolean(),
      allowBiometric: z.boolean(),
      requireGeofence: z.boolean(),
      liveTrackingEnabled: z.boolean().optional().default(true),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    if (!(await isInScope(req.tenant!, empId))) {
      res.status(404).json({ error: 'Employee not found' });
      return;
    }
    const d = parsed.data;
    await execSql(
      `INSERT INTO employee_attendance_settings
       (employee_id, tenant_id, allow_web, allow_gps, allow_face, allow_biometric, require_geofence, live_tracking_enabled)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE
         allow_web = VALUES(allow_web),
         allow_gps = VALUES(allow_gps),
         allow_face = VALUES(allow_face),
         allow_biometric = VALUES(allow_biometric),
         require_geofence = VALUES(require_geofence),
         live_tracking_enabled = VALUES(live_tracking_enabled)`,
      [
        empId,
        req.tenant!.tenantId,
        d.allowWeb,
        d.allowGps,
        d.allowFace,
        d.allowBiometric,
        d.requireGeofence,
        d.liveTrackingEnabled,
      ]
    );
    res.json({ ok: true });
  }
);

router.put(
  '/employee-settings/bulk',
  requirePermission('attendance.configure', 'attendance.geofence.manage'),
  async (req: AuthenticatedRequest, res: Response) => {
    await ensureEmployeeSettingsCols();
    const tid = req.tenant!.tenantId;
    const schema = z.object({
      employeeIds: z.array(z.number().int().positive()).min(1).max(500),
      allowWeb: z.boolean(),
      allowGps: z.boolean(),
      allowFace: z.boolean(),
      allowBiometric: z.boolean(),
      requireGeofence: z.boolean(),
      liveTrackingEnabled: z.boolean().optional().default(true),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    const d = parsed.data;
    const scope = buildEmployeeScopeFilter(req.tenant!, 'e');
    const placeholders = d.employeeIds.map(() => '?').join(',');
    const validRows = await queryRows<RowDataPacket[]>(
      `SELECT e.id FROM employees e WHERE e.tenant_id = ? AND e.id IN (${placeholders}) AND ${scope.clause}`,
      [tid, ...d.employeeIds, ...scope.params]
    );
    const validIds = validRows.map((r) => Number(r.id));
    for (const empId of validIds) {
      await execSql(
        `INSERT INTO employee_attendance_settings
         (employee_id, tenant_id, allow_web, allow_gps, allow_face, allow_biometric, require_geofence, live_tracking_enabled)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE
           allow_web = VALUES(allow_web),
           allow_gps = VALUES(allow_gps),
           allow_face = VALUES(allow_face),
           allow_biometric = VALUES(allow_biometric),
           require_geofence = VALUES(require_geofence),
           live_tracking_enabled = VALUES(live_tracking_enabled)`,
        [
          empId,
          tid,
          d.allowWeb,
          d.allowGps,
          d.allowFace,
          d.allowBiometric,
          d.requireGeofence,
          d.liveTrackingEnabled,
        ]
      );
    }
    res.json({ ok: true, updated: validIds.length });
  }
);

export default router;
