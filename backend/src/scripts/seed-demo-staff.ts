// Adds made-up staff and 14 days of attendance to the demo client "acme". Safe to run again.
import { ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import { pool, queryRows, withTransaction } from '../config/db.js';
import { encryptValue } from '../utils/crypto.js';
import { getLocalBusinessDate, toMySqlUtcDatetime } from '../utils/time.js';

const DEPARTMENTS: Record<string, string[]> = {
  Accounts: ['Meera Iyer', 'Suresh Nair', 'Kavita Joshi', 'Deepak Rao'],
  Design: ['Ananya Sen', 'Farhan Ali', 'Pooja Desai', 'Nikhil Bose', 'Ritu Malhotra'],
  Production: [
    'Vikram Patil', 'Sunil Yadav', 'Lakshmi Reddy', 'Imran Shaikh', 'Gita Kulkarni',
    'Mohan Das', 'Prakash Jha', 'Sana Khan', 'Arjun Pillai', 'Neha Gupta', 'Ravi Shetty',
  ],
  Sales: ['Karan Mehta', 'Divya Menon', 'Rohit Verma', 'Tara Fernandes', 'Aditya Singh'],
};
const DAYS = 14;

const [tenant] = await queryRows<RowDataPacket[]>(
  `SELECT t.id, t.timezone,
          (SELECT id FROM branches WHERE tenant_id = t.id LIMIT 1) AS branch_id,
          (SELECT id FROM shifts WHERE tenant_id = t.id LIMIT 1) AS shift_id,
          (SELECT id FROM leave_types WHERE tenant_id = t.id LIMIT 1) AS leave_type_id
   FROM tenants t WHERE t.business_name LIKE 'Acme%'`
);
const existing = await queryRows<RowDataPacket[]>(
  `SELECT id FROM employees WHERE tenant_id = ? AND employee_code = 'DEMO-01'`,
  [tenant.id]
);

if (existing.length > 0) {
  console.log('Demo staff are already there');
} else {
  const now = new Date();
  await withTransaction(async (conn) => {
    const insert = async (sql: string, values: unknown[]) =>
      (await conn.query<ResultSetHeader>(sql, values))[0].insertId;
    const tid = tenant.id;
    let n = 0;

    for (const [department, names] of Object.entries(DEPARTMENTS)) {
      const departmentId = await insert(
        `INSERT INTO departments (tenant_id, department_name, department_code) VALUES (?, ?, ?)
         ON DUPLICATE KEY UPDATE id = LAST_INSERT_ID(id)`,
        [tid, department, `DEMO-${department.slice(0, 3).toUpperCase()}`]
      );
      for (const name of names) {
        n++;
        const code = String(n).padStart(2, '0');
        const empId = await insert(
          `INSERT INTO employees
           (tenant_id, employee_code, full_name, phone, branch_id, department_id, shift_id, joining_date)
           VALUES (?, ?, ?, ?, ?, ?, ?, '2025-04-01')`,
          [tid, `DEMO-${code}`, name, `00000 000${code}`, tenant.branch_id, departmentId, tenant.shift_id]
        );
        // Real Aadhaar numbers never start with 0, so these belong to nobody.
        await conn.query(
          `INSERT INTO employee_profiles
           (employee_id, tenant_id, alternate_email, address, aadhaar_encrypted, pan_encrypted)
           VALUES (?, ?, ?, ?, ?, ?)`,
          [
            empId, tid,
            `${name.toLowerCase().replace(' ', '.')}@example.test`,
            `${n} Demo Street, Pune`,
            encryptValue(Buffer.from(`0000000000${code}`)),
            encryptValue(Buffer.from(`AAAAA00${code}A`)),
          ]
        );
        await conn.query(
          `INSERT INTO employee_emergency_contacts
           (tenant_id, employee_id, contact_name, relationship, phone) VALUES (?, ?, ?, 'Family', ?)`,
          [tid, empId, `Demo contact ${code}`, `00000 111${code}`]
        );

        for (let ago = 0; ago < DAYS; ago++) {
          const date = getLocalBusinessDate(new Date(now.getTime() - ago * 86_400_000), tenant.timezone);
          if (new Date(`${date}T00:00Z`).getUTCDay() === 0) continue;

          const pick = (n * 7 + ago * 11 + ((n * ago) % 7)) % 20;
          if (pick === 0) continue; // absent
          if (pick === 1) {
            await conn.query(
              `INSERT INTO leave_requests
               (tenant_id, employee_id, leave_type_id, start_date, end_date, total_days, reason, approval_status)
               VALUES (?, ?, ?, ?, ?, 1, 'Demo leave', 'APPROVED')`,
              [tid, empId, tenant.leave_type_id, date, date]
            );
            continue;
          }
          const isLate = pick >= 2 && pick <= 4;
          const leftEarly = pick === 5 || pick === 6;
          const minute = String(10 + (n % 15)).padStart(2, '0');
          const login = new Date(`${date}T${isLate ? '10' : '09'}:${minute}:00+05:30`);
          const logout = new Date(`${date}T${leftEarly ? '11' : '18'}:4${n % 10}:00+05:30`);
          if (login > now) continue;
          const hasLeft = logout <= now;
          const hours = hasLeft ? (logout.getTime() - login.getTime()) / 3_600_000 : 0;
          await conn.query(
            `INSERT INTO attendance_days
             (tenant_id, employee_id, attendance_date, shift_id, login_time, logout_time,
              working_hours, attendance_status, is_late)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
              tid, empId, date, tenant.shift_id,
              toMySqlUtcDatetime(login), hasLeft ? toMySqlUtcDatetime(logout) : null,
              hours.toFixed(2), hasLeft && hours < 4 ? 'HALF_DAY' : 'PRESENT', isLate,
            ]
          );
        }
      }
    }
    console.log(`Added ${n} demo staff`);
  });
}
await pool.end();
