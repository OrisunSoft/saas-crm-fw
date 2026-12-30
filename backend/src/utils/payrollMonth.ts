import { PoolConnection, ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import { pool } from '../config/db.js';
import { maskId } from './crypto.js';
import { localMinutes } from './dayStatus.js';
import { calculatePayslip, PayRules, PayShift, Payslip } from './payroll.js';
import { getLocalBusinessDate, getLocalTimeString } from './time.js';

/** Used until a client saves its own rules: nothing is cut that nobody asked for. */
const NO_RULES: PayRules = {
  late_rule: 'NONE', late_after_minutes: 15, early_rule: 'NONE', early_after_minutes: 15,
  pf_percent: 0, pf_wage_limit: 25000, esi_percent: 0, esi_wage_limit: 21000,
  professional_tax: 0, professional_tax_from: 0,
};

export interface MonthlyPayslip extends Payslip {
  employee: {
    id: number;
    name: string;
    code: string;
    designation: string | null;
    department: string | null;
    joinedOn: string | null;
    pan: string | null;
    uan: string | null;
  };
}

/** A problem with closing a month that the user can fix. The text is shown to them. */
export class PayrollError extends Error {}

/** Every date of a YYYY-MM month. */
export function monthDates(month: string): string[] {
  const [year, number] = month.split('-').map(Number);
  const count = new Date(Date.UTC(year, number, 0)).getUTCDate();
  return Array.from({ length: count }, (_, i) => `${month}-${String(i + 1).padStart(2, '0')}`);
}

/** What is still to be paid back of each advance, oldest first. */
export const ADVANCE_BALANCE_SQL = `
  SELECT a.*, a.amount - COALESCE((
    SELECT SUM(r.amount) FROM advance_repayments r WHERE r.advance_id = a.id
  ), 0) AS balance
  FROM salary_advances a`;

/**
 * Works out the payslips of a whole month from attendance, leave and salaries.
 * shortcut: uses today's salary and shift for every month that is still open
 */
export async function calculateMonth(
  tenantId: number,
  timezone: string,
  month: string,
  db: Pick<PoolConnection, 'query'> = pool
): Promise<MonthlyPayslip[]> {
  const dates = monthDates(month);
  const [first, last] = [dates[0], dates[dates.length - 1]];
  const read = async (sql: string, params: unknown[]) =>
    (await db.query<RowDataPacket[]>(sql, params))[0];

  const [people, days, leaves, holidays, shiftRows, rules, extras, advances] = await Promise.all([
    read(
      `SELECT e.id, e.full_name, e.employee_code, e.branch_id, e.shift_id, e.employment_status,
              DATE_FORMAT(e.joining_date, '%Y-%m-%d') AS joined_on,
              des.designation_name, d.department_name, p.pan_encrypted, s.*,
              (SELECT MAX(h.changed_at) FROM employee_status_history h
               WHERE h.employee_id = e.id AND h.new_status IN ('RESIGNED', 'TERMINATED')) AS left_at
       FROM salaries s
       JOIN employees e ON e.id = s.employee_id
       LEFT JOIN designations des ON des.id = e.designation_id
       LEFT JOIN departments d ON d.id = e.department_id
       LEFT JOIN employee_profiles p ON p.employee_id = e.id
       WHERE s.tenant_id = ? AND (e.joining_date IS NULL OR e.joining_date <= ?)
       ORDER BY e.full_name, e.id`,
      [tenantId, last]
    ),
    read(
      `SELECT employee_id, shift_id, login_time, logout_time, attendance_status,
              DATE_FORMAT(attendance_date, '%Y-%m-%d') AS date
       FROM attendance_days WHERE tenant_id = ? AND attendance_date BETWEEN ? AND ?`,
      [tenantId, first, last]
    ),
    read(
      `SELECT l.employee_id, l.total_days, lt.is_paid,
              DATE_FORMAT(l.start_date, '%Y-%m-%d') AS start, DATE_FORMAT(l.end_date, '%Y-%m-%d') AS end
       FROM leave_requests l JOIN leave_types lt ON lt.id = l.leave_type_id
       WHERE l.tenant_id = ? AND l.approval_status = 'APPROVED' AND l.end_date >= ? AND l.start_date <= ?`,
      [tenantId, first, last]
    ),
    read(
      `SELECT branch_id, DATE_FORMAT(holiday_date, '%Y-%m-%d') AS date
       FROM holidays WHERE tenant_id = ? AND holiday_date BETWEEN ? AND ?`,
      [tenantId, first, last]
    ),
    read(`SELECT * FROM shifts WHERE tenant_id = ?`, [tenantId]),
    read(`SELECT * FROM business_settings WHERE tenant_id = ?`, [tenantId]),
    read(`SELECT * FROM salary_extras WHERE tenant_id = ? AND pay_month = ? ORDER BY id`, [
      tenantId,
      first,
    ]),
    read(`${ADVANCE_BALANCE_SQL} WHERE a.tenant_id = ? AND a.given_on <= ? ORDER BY a.given_on, a.id`, [
      tenantId,
      last,
    ]),
  ]);

  const minutes = (time: string) => localMinutes(first, time) - localMinutes(first, '00:00');
  const shifts = new Map<number, PayShift>(
    shiftRows.map((s) => {
      const [start, end] = [minutes(s.start_time), minutes(s.end_time)];
      return [
        s.id,
        { start, end: end > start ? end : end + 24 * 60, weeklyOffs: s.weekly_offs.split(',') },
      ];
    })
  );
  const minutesOn = (date: string, at: Date | null) =>
    at &&
    localMinutes(getLocalBusinessDate(at, timezone), getLocalTimeString(at, timezone)) -
      localMinutes(date, '00:00');

  const byPerson = <T extends RowDataPacket>(rows: T[]) => {
    const groups = new Map<number, T[]>();
    for (const row of rows) {
      const own = groups.get(row.employee_id);
      if (own) own.push(row);
      else groups.set(row.employee_id, [row]);
    }
    return (id: number) => groups.get(id) ?? [];
  };
  const [daysOf, leavesOf, extrasOf, advancesOf] = [days, leaves, extras, advances].map(byPerson);

  return people.flatMap((person) => {
    const hasLeft = ['RESIGNED', 'TERMINATED'].includes(person.employment_status);
    const leftOn = hasLeft && person.left_at ? getLocalBusinessDate(person.left_at, timezone) : null;
    if (hasLeft && (!leftOn || leftOn < first)) return [];

    const slip = calculatePayslip({
      dates,
      today: getLocalBusinessDate(new Date(), timezone),
      joinedOn: person.joined_on,
      leftOn,
      shift: shifts.get(person.shift_id) ?? null,
      days: new Map(
        daysOf(person.id).map((d) => [
          d.date,
          {
            status: d.attendance_status,
            login: minutesOn(d.date, d.login_time),
            logout: minutesOn(d.date, d.logout_time),
            shift: shifts.get(d.shift_id) ?? null,
          },
        ])
      ),
      leaves: leavesOf(person.id).map((l) => ({
        start: l.start, end: l.end, days: l.total_days, isPaid: Boolean(l.is_paid),
      })),
      holidays: new Set(
        holidays
          .filter((h) => h.branch_id === null || h.branch_id === person.branch_id)
          .map((h) => h.date)
      ),
      salary: {
        basic: person.basic, hra: person.hra, allowance: person.allowance,
        income_tax: person.income_tax, professional_tax: person.professional_tax,
      },
      rules: (rules[0] as unknown as PayRules) ?? NO_RULES,
      extras: extrasOf(person.id).map((e) => ({ label: e.label, amount: e.amount })),
      advances: advancesOf(person.id).map((a) => ({
        id: a.id, balance: a.balance, monthly: a.monthly_deduction,
      })),
    });
    if (!person.shift_id) slip.problems.unshift({ date: first, text: 'No shift is set' });
    return {
      employee: {
        id: person.id,
        name: person.full_name,
        code: person.employee_code,
        designation: person.designation_name,
        department: person.department_name,
        joinedOn: person.joined_on,
        pan: maskId(person.pan_encrypted),
        uan: person.uan,
      },
      ...slip,
    };
  });
}

/** Saves a finished month. After this its payslips no longer change. */
export async function closeMonth(
  conn: PoolConnection,
  tenant: { tenantId: number; timezone: string },
  userId: number,
  month: string
): Promise<MonthlyPayslip[]> {
  const { tenantId, timezone } = tenant;
  const dates = monthDates(month);
  if (dates[dates.length - 1] >= getLocalBusinessDate(new Date(), timezone)) {
    throw new PayrollError('This month is not over yet');
  }
  // The lock keeps two people from closing the same month together.
  await conn.query(`SELECT id FROM tenants WHERE id = ? FOR UPDATE`, [tenantId]);
  const [later] = await conn.query<RowDataPacket[]>(
    `SELECT id FROM payroll_runs WHERE tenant_id = ? AND pay_month >= ?`,
    [tenantId, dates[0]]
  );
  if (later.length > 0) throw new PayrollError('This month or a later one is already closed');

  const slips = await calculateMonth(tenantId, timezone, month, conn);
  if (slips.length === 0) throw new PayrollError('Set the salary of at least one employee first');

  const [run] = await conn.query<ResultSetHeader>(
    `INSERT INTO payroll_runs (tenant_id, pay_month, closed_by) VALUES (?, ?, ?)`,
    [tenantId, dates[0], userId]
  );
  for (const slip of slips) {
    const [saved] = await conn.query<ResultSetHeader>(
      `INSERT INTO payslips (tenant_id, run_id, employee_id, net_pay, details) VALUES (?, ?, ?, ?, ?)`,
      [tenantId, run.insertId, slip.employee.id, slip.net, JSON.stringify(slip)]
    );
    for (const advance of slip.advances) {
      await conn.query(
        `INSERT INTO advance_repayments (advance_id, payslip_id, amount) VALUES (?, ?, ?)`,
        [advance.id, saved.insertId, advance.amount]
      );
    }
  }
  return slips;
}
