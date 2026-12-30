// Adds today's attendance to the demo clients: on time, late, left early, on leave and absent.
// Run it on any working day after 10:30. It skips clients that already have people in today.
import { PoolConnection, RowDataPacket } from 'mysql2/promise';
import { pool, queryRows, withTransaction } from '../config/db.js';
import { env } from '../config/env.js';
import { dayFigures, Punch, readShift } from '../utils/register.js';
import { getLocalBusinessDate, localToUtc, toMySqlUtcDatetime } from '../utils/time.js';

if (env.isProduction) {
  console.error('Demo data is for development only');
  process.exit(1);
}

const MINUTE = 60_000;
const now = new Date();
const later = (time: Date, minutes: number) => new Date(time.getTime() + minutes * MINUTE);

/** The first few people get a story of their own. Everyone after them is on time. */
const STORIES = ['ABSENT', 'ON_TIME', 'LATE', 'LEAVE', 'ON_TIME', 'VERY_LATE', 'LEFT_EARLY'];
const TEAM = 13;

const clients = await queryRows<RowDataPacket[]>(
  `SELECT id, business_name, timezone FROM tenants
   WHERE slug IN ('acme-precision', 'sahyadri', 'tapi', 'nilgiri', 'charminar', 'narmada')`
);

/** Saves one day, and its punches with the same machine or place as the person's last punch. */
async function saveDay(
  conn: PoolConnection,
  person: RowDataPacket,
  date: string,
  timezone: string,
  login: Date,
  logout: Date | null
) {
  const punches: Punch[] = [{ at: login, type: 'IN' }];
  if (logout) punches.push({ at: logout, type: 'OUT' });
  const day = dayFigures(punches, date, timezone, readShift(person));
  const who = [person.tenant_id, person.id];

  await conn.query(
    `INSERT INTO attendance_days
       (tenant_id, employee_id, attendance_date, shift_id, login_time, logout_time,
        working_hours, attendance_status, is_late)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE logout_time = VALUES(logout_time),
       working_hours = VALUES(working_hours), attendance_status = VALUES(attendance_status)`,
    [
      ...who, date, person.shift_id, toMySqlUtcDatetime(login), logout && toMySqlUtcDatetime(logout),
      day.hours, day.status, day.isLate,
    ]
  );
  for (const { at, type } of punches) {
    const time = toMySqlUtcDatetime(at);
    await conn.query(
      `INSERT INTO attendance_punches
         (tenant_id, employee_id, punched_at, punch_type, punch_method, latitude, longitude,
          geofence_id, distance_meters, within_geofence, device_id, device_pin)
       SELECT ?, ?, ?, ?, COALESCE(p.punch_method, 'WEB'), p.latitude, p.longitude,
              p.geofence_id, p.distance_meters, p.within_geofence, p.device_id, p.device_pin
       FROM (SELECT 1) AS one_row
       LEFT JOIN (SELECT * FROM attendance_punches
                  WHERE tenant_id = ? AND employee_id = ? AND punch_status = 'ACCEPTED'
                  ORDER BY punched_at DESC LIMIT 1) AS p ON TRUE
       WHERE NOT EXISTS (SELECT 1 FROM attendance_punches x
                         WHERE x.tenant_id = ? AND x.employee_id = ? AND x.punched_at = ?)`,
      [...who, time, type, ...who, ...who, time]
    );
  }
}

for (const { id: tid, business_name, timezone } of clients) {
  const today = getLocalBusinessDate(now, timezone);
  const [{ started }] = await queryRows<RowDataPacket[]>(
    `SELECT COUNT(*) AS started FROM attendance_days WHERE tenant_id = ? AND attendance_date = ?`,
    [tid, today]
  );
  if (started > 0) {
    console.log(`${business_name} already has attendance today`);
    continue;
  }
  // Night shifts are left out, their day has not started yet.
  const staff = await queryRows<RowDataPacket[]>(
    `SELECT e.id, e.tenant_id, e.shift_id, s.start_time, s.end_time, s.grace_minutes, s.half_day_minutes
     FROM employees e JOIN shifts s ON s.id = e.shift_id AND s.end_time > s.start_time
     WHERE e.tenant_id = ? AND e.employment_status = 'ACTIVE'
       AND NOT EXISTS (SELECT 1 FROM leave_requests l
                       WHERE l.tenant_id = e.tenant_id AND l.employee_id = e.id
                         AND l.approval_status = 'APPROVED' AND ? BETWEEN l.start_date AND l.end_date)
     ORDER BY e.id`,
    [tid, today]
  );
  const [leaveType] = await queryRows<RowDataPacket[]>(
    `SELECT id FROM leave_types WHERE tenant_id = ? ORDER BY id LIMIT 1`,
    [tid]
  );
  // People of the last working day who never checked out. Older ones stay, for a manager to correct.
  const open = await queryRows<RowDataPacket[]>(
    `SELECT employee_id, login_time, DATE_FORMAT(attendance_date, '%Y-%m-%d') AS date
     FROM attendance_days d
     WHERE tenant_id = ? AND login_time IS NOT NULL AND logout_time IS NULL
       AND attendance_date = (SELECT MAX(attendance_date) FROM attendance_days
                              WHERE tenant_id = ? AND attendance_date < ?)
       AND NOT EXISTS (SELECT 1 FROM attendance_sessions x WHERE x.attendance_day_id = d.id)`,
    [tid, tid, today]
  );
  // Another part of the team each day, so it is not always the same person who is late.
  const turn = Number(today.slice(8));

  await withTransaction(async (conn) => {
    for (const day of open) {
      const person = staff.find((p) => p.id === day.employee_id);
      if (!person) continue;
      const logout = later(localToUtc(`${day.date}T${person.end_time}`, timezone), person.id % 18);
      await saveDay(conn, person, day.date, timezone, day.login_time, logout);
    }

    for (const [n, person] of staff.entries()) {
      const story = STORIES[(n + turn) % TEAM] ?? 'ON_TIME';
      if (story === 'ABSENT') continue;
      if (story === 'LEAVE') {
        const reason = ['Family function', 'Not feeling well', 'Personal work'][n % 3];
        await conn.query(
          `INSERT INTO leave_requests
             (tenant_id, employee_id, leave_type_id, start_date, end_date, total_days, reason, approval_status)
           VALUES (?, ?, ?, ?, ?, 1, ?, 'APPROVED')`,
          [tid, person.id, leaveType.id, today, today, reason]
        );
        await conn.query(
          `UPDATE leave_balances SET used = used + 1
           WHERE tenant_id = ? AND employee_id = ? AND leave_type_id = ? AND leave_year = ?`,
          [tid, person.id, leaveType.id, today.slice(0, 4)]
        );
        continue;
      }
      const start = localToUtc(`${today}T${person.start_time}`, timezone);
      const minutes = { LATE: 22 + (n % 9), VERY_LATE: 58 + (n % 12) }[story] ?? ((n * 5) % 19) - 10;
      const login = later(start, minutes);
      if (login > now) continue;
      // Went home a few minutes ago, but after at least half an hour of work.
      const left = later(now, -4 - (n % 20));
      const hasLeft = story === 'LEFT_EARLY' && left > later(login, 30);
      await saveDay(conn, person, today, timezone, login, hasLeft ? left : null);
    }
    await conn.query(`UPDATE biometric_devices SET last_seen_at = UTC_TIMESTAMP() WHERE tenant_id = ?`, [tid]);
  });
  console.log(`Added today for ${business_name}. Closed ${open.length} open days`);
}
await pool.end();
