// Self-check for login limits, expiry dates and attendance status. Undoes everything it writes.
import assert from 'node:assert/strict';
import { PoolConnection, ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import { pool } from '../config/db.js';
import { getDayStatus } from '../utils/dayStatus.js';
import { LimitError, withLoginLimits } from '../utils/limits.js';
import { dayFigures, Punch, punchDate } from '../utils/register.js';
import { setOwnRole } from '../utils/tenants.js';
import { endOfLocalDay } from '../utils/time.js';

assert.equal(endOfLocalDay('2026-03-31', 'Asia/Kolkata').toISOString(), '2026-03-31T18:29:59.000Z');
assert.equal(endOfLocalDay('2026-03-31', 'America/New_York').toISOString(), '2026-04-01T03:59:59.000Z');

const dayShift = { start: '09:30:00', end: '18:30:00', graceMinutes: 15, weeklyOffs: 'SUN' };
const nightShift = { ...dayShift, start: '21:00:00', end: '06:00:00' };
const ist = (text: string) => new Date(`${text}:00+05:30`);
// Monday 2 March 2026, looked at the next evening unless a test says otherwise.
const statusOf = (change: Partial<Parameters<typeof getDayStatus>[0]>) =>
  getDayStatus({
    date: '2026-03-02',
    now: ist('2026-03-03T20:00'),
    timezone: 'Asia/Kolkata',
    shift: dayShift,
    day: null,
    stillWorking: false,
    onLeave: false,
    isHoliday: false,
    ...change,
  }).status;
const worked = (login: string, logout: string | null, isLate = false) => ({
  status: 'PRESENT',
  loginTime: ist(login),
  logoutTime: logout ? ist(logout) : null,
  isLate,
});
const fullDay = worked('2026-03-02T09:20', '2026-03-02T18:35');
const leftEarly = worked('2026-03-02T09:20', '2026-03-02T15:00', true);

assert.equal(statusOf({}), 'ABSENT');
assert.equal(statusOf({ now: ist('2026-03-02T09:40') }), 'NOT_DUE');
assert.equal(statusOf({ now: ist('2026-03-02T09:50') }), 'ABSENT');
assert.equal(statusOf({ date: '2026-03-01' }), 'NOT_DUE');
assert.equal(statusOf({ isHoliday: true }), 'NOT_DUE');
assert.equal(statusOf({ onLeave: true }), 'LEAVE');
assert.equal(statusOf({ day: fullDay, onLeave: true }), 'PRESENT');
assert.equal(statusOf({ day: worked('2026-03-02T10:20', null, true) }), 'LATE');
assert.equal(statusOf({ day: leftEarly }), 'EARLY');
assert.equal(statusOf({ day: leftEarly, stillWorking: true }), 'LATE');
assert.equal(statusOf({ day: leftEarly, shift: null }), 'LATE');
const night = (logout: string) =>
  statusOf({ shift: nightShift, day: worked('2026-03-02T21:00', logout) });
assert.equal(night('2026-03-03T06:05'), 'PRESENT');
assert.equal(night('2026-03-03T03:00'), 'EARLY');

// Machine punches turned into a register day.
const IST = 'Asia/Kolkata';
const day = { start: '09:30', end: '18:30', graceMinutes: 15, halfDayMinutes: 240 };
const nightly = { ...day, start: '21:00', end: '06:00' };
const punch = (text: string, type: Punch['type'] = 'UNKNOWN') => ({ at: ist(text), type });
const figures = (punches: Punch[], shift = day) => {
  const f = dayFigures(punches, '2026-03-02', IST, shift);
  return [f.status, f.hours, f.isLate, Boolean(f.login), Boolean(f.logout)];
};

assert.equal(punchDate(ist('2026-03-03T06:05'), IST, nightly), '2026-03-02');
assert.equal(punchDate(ist('2026-03-03T13:29'), IST, nightly), '2026-03-02');
assert.equal(punchDate(ist('2026-03-03T13:30'), IST, nightly), '2026-03-03');
assert.equal(punchDate(ist('2026-03-03T06:05'), IST, day), '2026-03-03');
assert.equal(punchDate(ist('2026-03-03T00:10'), IST, null), '2026-03-03');

const [nine, lunch, evening] = ['09:30', '13:00', '18:30'].map((t) => punch(`2026-03-02T${t}`));
assert.deepEqual(figures([nine]), ['PRESENT', 0, false, true, false]);
assert.deepEqual(figures([nine, punch('2026-03-02T09:33')]), ['PRESENT', 0, false, true, false]);
assert.deepEqual(figures([nine, lunch]), ['HALF_DAY', 3.5, false, true, true]);
assert.deepEqual(figures([nine, lunch, evening]), ['PRESENT', 9, false, true, true]);
assert.deepEqual(
  figures([nine, punch('2026-03-02T13:00', 'OUT'), punch('2026-03-02T14:00', 'IN')]),
  ['PRESENT', 0, false, true, false]
);
assert.deepEqual(figures([punch('2026-03-02T18:30', 'OUT')]), ['PRESENT', 0, false, false, true]);
assert.deepEqual(figures([punch('2026-03-02T09:46')]), ['PRESENT', 0, true, true, false]);
// Arriving after midnight for a 21:00 shift is late, though 00:30 looks early on the clock.
assert.deepEqual(
  figures([punch('2026-03-03T00:30'), punch('2026-03-03T06:00')], nightly),
  ['PRESENT', 5.5, true, true, true]
);

async function insert(conn: PoolConnection, sql: string, values: unknown[]) {
  const [result] = await conn.query<ResultSetHeader>(sql, values);
  return result.insertId;
}

const conn = await pool.getConnection();
try {
  await conn.beginTransaction();
  const tid = await insert(
    conn,
    `INSERT INTO tenants (business_name, slug, max_users, max_managers) VALUES ('Check', ?, 3, 1)`,
    [`check-${Date.now()}`]
  );
  const roleId = await insert(conn, `INSERT INTO roles (tenant_id, role_name) VALUES (?, 'Staff')`, [tid]);

  const addLogin = (scope: string) =>
    withLoginLimits(conn, tid, async () => {
      const email = `check-${Date.now()}-${Math.random()}@example.test`;
      const uid = await insert(
        conn,
        `INSERT INTO users (full_name, email, password_hash) VALUES ('Check', ?, 'x')`,
        [email]
      );
      await conn.query(
        `INSERT INTO memberships (tenant_id, user_id, role_id, data_scope, account_status)
         VALUES (?, ?, ?, ?, 'ACTIVE')`,
        [tid, uid, roleId, scope]
      );
      return uid;
    });
  const allowRole = (code: string) =>
    withLoginLimits(conn, tid, () =>
      conn.query(`INSERT INTO role_permissions VALUES (?, ?)`, [roleId, code])
    );
  // Undo only the refused change, the way a rolled back request would.
  const refused = async (change: () => Promise<unknown>) => {
    await conn.query('SAVEPOINT s');
    await assert.rejects(change, LimitError);
    await conn.query('ROLLBACK TO s');
  };

  await allowRole('attendance.kiosk');
  await addLogin('ALL'); // a kiosk tablet sees everyone but is not a manager
  await conn.query(`DELETE FROM memberships WHERE tenant_id = ?`, [tid]);
  await allowRole('attendance.view');
  await addLogin('ALL');
  await refused(() => addLogin('TEAM'));
  const staff = await addLogin('SELF');
  await allowRole('attendance.punch');
  await refused(() => allowRole('leave.approve'));
  await addLogin('SELF');
  await refused(() => addLogin('SELF'));

  // Over the limit after a downgrade: freeing a login must still work.
  await conn.query(`UPDATE tenants SET max_users = 1 WHERE id = ?`, [tid]);
  await withLoginLimits(conn, tid, () =>
    conn.query(`UPDATE memberships SET account_status = 'INACTIVE' WHERE tenant_id = ? AND user_id = ?`, [tid, staff])
  );

  // Two managers with the same name keep their own features, and a change leaves one role each.
  const [first, second] = [staff, staff + 1];
  const firstRole = await setOwnRole(conn, tid, first, ['crm.view', 'chat.use', 'chat.use']);
  const secondRole = await setOwnRole(conn, tid, second, ['chat.use']);
  assert.equal(await setOwnRole(conn, tid, first, ['people.view']), firstRole);
  const [features] = await conn.query<RowDataPacket[]>(
    `SELECT role_id, permission_code AS code FROM role_permissions WHERE role_id IN (?) ORDER BY role_id`,
    [[firstRole, secondRole]]
  );
  assert.deepEqual(features.map((f) => f.code), ['people.view', 'chat.use']);
  console.log('Limit, manager and attendance checks passed');
} finally {
  await conn.rollback();
  conn.release();
  await pool.end();
}
