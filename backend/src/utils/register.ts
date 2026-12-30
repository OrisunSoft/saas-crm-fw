import { PoolConnection, RowDataPacket } from 'mysql2/promise';
import { localMinutes } from './dayStatus.js';
import { getLocalBusinessDate, getLocalTimeString, toMySqlUtcDatetime } from './time.js';

const DAY_MINUTES = 24 * 60;
// People often touch the machine twice on arrival. The second touch is not a logout.
const REPEAT_MINUTES = 5;

export const NOT_ALLOWED = 'Machine punches are off for this employee';

export interface Shift {
  start: string;
  end: string;
  graceMinutes: number;
  halfDayMinutes: number;
}

export interface Punch {
  at: Date;
  type: 'IN' | 'OUT' | 'UNKNOWN';
}

const shiftDay = (date: string, days: number) => {
  const day = new Date(`${date}T00:00Z`);
  day.setUTCDate(day.getUTCDate() + days);
  return day.toISOString().slice(0, 10);
};

/** Reads the shift columns of a joined row. Null when the employee has no shift. */
export const readShift = (row: RowDataPacket): Shift | null =>
  row.start_time && {
    start: row.start_time,
    end: row.end_time,
    graceMinutes: row.grace_minutes,
    halfDayMinutes: row.half_day_minutes,
  };

/**
 * The working date of a punch. On a night shift the morning belongs to the day before,
 * up to halfway between the end of one shift and the start of the next.
 * shortcut: day shift overtime past midnight counts for the new date, add a cut-off time if needed
 */
export function punchDate(at: Date, timezone: string, shift: Shift | null): string {
  const date = getLocalBusinessDate(at, timezone);
  if (!shift || shift.end > shift.start) return date;
  const minutes = (time: string) => localMinutes(date, time) - localMinutes(date, '00:00');
  const cutOff = (minutes(shift.end) + minutes(shift.start)) / 2;
  return minutes(getLocalTimeString(at, timezone)) < cutOff ? shiftDay(date, -1) : date;
}

export function isLateLogin(login: Date, date: string, timezone: string, shift: Shift | null) {
  if (!shift) return false;
  const loginAt = localMinutes(
    getLocalBusinessDate(login, timezone),
    getLocalTimeString(login, timezone)
  );
  return loginAt > localMinutes(date, shift.start) + shift.graceMinutes;
}

/**
 * Turns one day's punches, oldest first, into the figures of the attendance register.
 * shortcut: hours run from first to last punch, pair IN and OUT if breaks must be unpaid
 */
export function dayFigures(punches: Punch[], date: string, timezone: string, shift: Shift | null) {
  const login = punches.find((p) => p.type !== 'OUT')?.at ?? null;
  const last = punches[punches.length - 1];
  const minutes = login ? (last.at.getTime() - login.getTime()) / 60_000 : 0;
  const isRepeat = last.type === 'UNKNOWN' && minutes < REPEAT_MINUTES;
  const logout = last.type === 'IN' || isRepeat ? null : last.at;
  const halfDay = login && logout && minutes < (shift?.halfDayMinutes ?? 240);

  return {
    login,
    logout,
    hours: logout ? Math.round((minutes / 60) * 100) / 100 : 0,
    status: halfDay ? 'HALF_DAY' : 'PRESENT',
    isLate: Boolean(login && isLateLogin(login, date, timezone, shift)),
  };
}

/**
 * Rebuilds one register day from its stored punches, so late, repeated or
 * out-of-order machine data always ends with the same result.
 * Days without a machine or kiosk punch, and days a manager corrected, stay as they are.
 * shortcut: a new punch for an old day uses today's shift, keep shift history if that matters
 */
export async function recalcDay(
  conn: PoolConnection,
  tenantId: number,
  employeeId: number,
  date: string
): Promise<void> {
  const [[employee]] = await conn.query<RowDataPacket[]>(
    `SELECT e.shift_id, t.timezone, s.start_time, s.end_time, s.grace_minutes, s.half_day_minutes,
            EXISTS (
              SELECT 1 FROM attendance_regularizations r
              WHERE r.tenant_id = e.tenant_id AND r.employee_id = e.id
                AND r.attendance_date = ? AND r.approval_status = 'APPROVED'
            ) AS corrected
     FROM employees e
     JOIN tenants t ON t.id = e.tenant_id
     LEFT JOIN shifts s ON s.tenant_id = e.tenant_id AND s.id = e.shift_id
     WHERE e.tenant_id = ? AND e.id = ?`,
    [date, tenantId, employeeId]
  );
  if (employee.corrected) return;

  const shift = readShift(employee);
  const [rows] = await conn.query<RowDataPacket[]>(
    `SELECT punched_at, punch_type, punch_method FROM attendance_punches
     WHERE tenant_id = ? AND employee_id = ? AND punch_status <> 'REJECTED'
       AND punched_at >= ? AND punched_at < ?
     ORDER BY punched_at, id`,
    // Two extra days cover every timezone and night shift.
    [tenantId, employeeId, shiftDay(date, -1), shiftDay(date, 3)]
  );
  const punches = rows.filter((p) => punchDate(p.punched_at, employee.timezone, shift) === date);
  if (!punches.some((p) => ['BIOMETRIC', 'FACE'].includes(p.punch_method))) return;

  const day = dayFigures(
    punches.map((p) => ({ at: p.punched_at, type: p.punch_type })),
    date,
    employee.timezone,
    shift
  );
  const login = day.login && toMySqlUtcDatetime(day.login);
  const logout = day.logout && toMySqlUtcDatetime(day.logout);
  await conn.query(
    `INSERT INTO attendance_days
       (tenant_id, employee_id, attendance_date, shift_id,
        login_time, logout_time, working_hours, attendance_status, is_late)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE
       login_time = VALUES(login_time),
       logout_time = VALUES(logout_time),
       working_hours = VALUES(working_hours),
       attendance_status = VALUES(attendance_status),
       is_late = VALUES(is_late)`,
    [
      tenantId, employeeId, date, employee.shift_id,
      login, logout, day.hours, day.status, day.isLate,
    ]
  );

  // Someone who signed in on the web and left through the machine is no longer working.
  if (!logout) return;
  await conn.query(
    `UPDATE attendance_sessions x
     JOIN attendance_days d ON d.id = x.attendance_day_id
     SET x.session_status = 'CLOSED', x.logout_time = ?,
         x.duration_seconds = TIMESTAMPDIFF(SECOND, x.login_time, ?)
     WHERE x.tenant_id = ? AND x.employee_id = ? AND d.attendance_date = ?
       AND x.session_status = 'ACTIVE' AND x.login_time <= ?`,
    [logout, logout, tenantId, employeeId, date, logout]
  );
}

/** After a manager corrects a day, its hours and late flag must follow the corrected times. */
export async function updateCorrectedDay(
  conn: PoolConnection,
  tenantId: number,
  employeeId: number,
  date: string
): Promise<void> {
  const [[day]] = await conn.query<RowDataPacket[]>(
    `SELECT d.id, d.login_time, t.timezone,
            s.start_time, s.end_time, s.grace_minutes, s.half_day_minutes
     FROM attendance_days d
     JOIN tenants t ON t.id = d.tenant_id
     JOIN employees e ON e.tenant_id = d.tenant_id AND e.id = d.employee_id
     LEFT JOIN shifts s ON s.tenant_id = e.tenant_id AND s.id = e.shift_id
     WHERE d.tenant_id = ? AND d.employee_id = ? AND d.attendance_date = ?`,
    [tenantId, employeeId, date]
  );
  const isLate =
    day.login_time !== null && isLateLogin(day.login_time, date, day.timezone, readShift(day));
  await conn.query(
    `UPDATE attendance_days
     SET working_hours = COALESCE(TIMESTAMPDIFF(MINUTE, login_time, logout_time) / 60, 0),
         is_late = ?
     WHERE id = ?`,
    [isLate, day.id]
  );
}

/**
 * Links a machine's user number to an employee and adds the punches that were waiting for it.
 * Returns false when this client has no such machine or employee.
 */
export async function mapDevicePin(
  conn: PoolConnection,
  tenantId: number,
  deviceId: number,
  pin: string,
  employeeId: number
): Promise<boolean> {
  // Locks the machine, so no punch arrives between linking the number and collecting its punches.
  const [[device]] = await conn.query<RowDataPacket[]>(
    `SELECT id FROM biometric_devices WHERE tenant_id = ? AND id = ? FOR UPDATE`,
    [tenantId, deviceId]
  );
  const [[employee]] = await conn.query<RowDataPacket[]>(
    `SELECT t.timezone, s.start_time, s.end_time, s.grace_minutes, s.half_day_minutes,
            COALESCE(a.allow_biometric, TRUE) AS allowed
     FROM employees e
     JOIN tenants t ON t.id = e.tenant_id
     LEFT JOIN shifts s ON s.tenant_id = e.tenant_id AND s.id = e.shift_id
     LEFT JOIN employee_attendance_settings a ON a.employee_id = e.id
     WHERE e.tenant_id = ? AND e.id = ?
     FOR UPDATE`,
    [tenantId, employeeId]
  );
  if (!device || !employee) return false;

  // A person has one number per machine, so a new number replaces the old one.
  await conn.query(
    `DELETE FROM device_employee_map WHERE tenant_id = ? AND device_id = ? AND employee_id = ?`,
    [tenantId, deviceId, employeeId]
  );
  await conn.query(
    `INSERT INTO device_employee_map (tenant_id, device_id, device_pin, employee_id)
     VALUES (?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE employee_id = VALUES(employee_id)`,
    [tenantId, deviceId, pin, employeeId]
  );

  const waiting = 'tenant_id = ? AND device_id = ? AND device_pin = ? AND employee_id IS NULL';
  const [punches] = await conn.query<RowDataPacket[]>(
    `SELECT punched_at FROM attendance_punches WHERE ${waiting}`,
    [tenantId, deviceId, pin]
  );
  await conn.query(
    `UPDATE attendance_punches
     SET employee_id = ?,
         status_reason = IF(punch_status = 'REJECTED', status_reason, ?),
         punch_status = IF(punch_status = 'REJECTED', punch_status, ?)
     WHERE ${waiting}`,
    [
      employeeId,
      employee.allowed ? 'Mapped from unmapped queue' : NOT_ALLOWED,
      employee.allowed ? 'ACCEPTED' : 'REJECTED',
      tenantId, deviceId, pin,
    ]
  );
  const shift = readShift(employee);
  const dates = new Set(punches.map((p) => punchDate(p.punched_at, employee.timezone, shift)));
  for (const date of dates) await recalcDay(conn, tenantId, employeeId, date);
  return true;
}
