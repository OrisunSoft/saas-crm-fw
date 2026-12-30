import { NextFunction, Router, Response } from 'express';
import { z } from 'zod';
import { RowDataPacket } from 'mysql2/promise';
import { execSql, queryRows, withTransaction } from '../config/db.js';
import {
  requireAuth,
  requireModule,
  requirePermission,
  requireTenant,
} from '../middleware/auth.js';
import { AuthenticatedRequest } from '../types/auth.js';
import { changedFields, recordAudit } from '../utils/audit.js';
import { loginOf, loginsOfPayroll, notify } from '../utils/notify.js';
import { ADVANCE_BALANCE_SQL, calculateMonth, closeMonth } from '../utils/payrollMonth.js';
import { isInScope } from '../utils/scope.js';

// Salaries come from staff records and attendance, so a client needs both modules.
const router = Router();
router.use(requireAuth, requireTenant, requireModule('employee'), requireModule('attendance'));

const monthSchema = z.string().regex(/^20\d{2}-(0[1-9]|1[0-2])$/);
const money = z.number().min(0).max(99_999_999);

const log = (
  req: AuthenticatedRequest,
  action: string,
  entityId: number | null,
  newValues: unknown,
  oldValues?: unknown
) =>
  recordAudit({
    tenantId: req.tenant!.tenantId,
    userId: req.user!.id,
    moduleCode: 'payroll',
    action,
    entityType: 'employees',
    entityId,
    oldValues,
    newValues,
    req,
  });

/** The person's own payslips. Only closed months, because open ones still change. */
router.get('/mine', async (req: AuthenticatedRequest, res: Response) => {
  const rows = await queryRows<RowDataPacket[]>(
    `SELECT DATE_FORMAT(r.pay_month, '%Y-%m') AS month, p.details
     FROM payslips p JOIN payroll_runs r ON r.id = p.run_id
     WHERE p.tenant_id = ? AND p.employee_id = ?
     ORDER BY r.pay_month DESC`,
    [req.tenant!.tenantId, req.tenant!.employeeId]
  );
  res.json(rows);
});

// ===================== FROM HERE ON: EVERYONE'S SALARY =====================
router.use(
  requirePermission('payroll.manage'),
  (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    if (req.tenant!.dataScope === 'ALL') return next();
    res.status(403).json({ error: 'Payroll needs a login that can see all employees' });
  }
);

router.param('employeeId', async (req: AuthenticatedRequest, res, next, id) => {
  if (await isInScope(req.tenant!, Number(id))) return next();
  res.status(404).json({ error: 'Employee not found' });
});

router.get('/salaries', async (req: AuthenticatedRequest, res: Response) => {
  const rows = await queryRows<RowDataPacket[]>(
    `SELECT e.id, e.full_name, e.employee_code, des.designation_name, sh.shift_name,
            s.basic, s.hra, s.allowance, s.income_tax, s.professional_tax, s.uan
     FROM employees e
     LEFT JOIN salaries s ON s.employee_id = e.id
     LEFT JOIN designations des ON des.id = e.designation_id
     LEFT JOIN shifts sh ON sh.id = e.shift_id
     WHERE e.tenant_id = ? AND e.employment_status NOT IN ('RESIGNED', 'TERMINATED')
     ORDER BY s.employee_id IS NOT NULL, e.full_name`,
    [req.tenant!.tenantId]
  );
  res.json(rows);
});

router.put('/salaries/:employeeId', async (req: AuthenticatedRequest, res: Response) => {
  const parsed = z
    .object({
      basic: money,
      hra: money,
      allowance: money,
      income_tax: money,
      professional_tax: z.number().min(0).max(2500).nullable(),
      uan: z.string().trim().regex(/^\d{12}$/, 'A UAN has 12 digits').nullable(),
    })
    .safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.flatten() });
    return;
  }
  const employeeId = Number(req.params.employeeId);
  const d = parsed.data;
  const [before] = await queryRows<RowDataPacket[]>(
    `SELECT basic, hra, allowance, income_tax, professional_tax, uan
     FROM salaries WHERE employee_id = ?`,
    [employeeId]
  );
  await execSql(
    `INSERT INTO salaries
       (employee_id, tenant_id, basic, hra, allowance, income_tax, professional_tax, uan)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE
       basic = VALUES(basic), hra = VALUES(hra), allowance = VALUES(allowance),
       income_tax = VALUES(income_tax), professional_tax = VALUES(professional_tax),
       uan = VALUES(uan)`,
    [
      employeeId, req.tenant!.tenantId,
      d.basic, d.hra, d.allowance, d.income_tax, d.professional_tax, d.uan,
    ]
  );
  const changes = changedFields(before ?? {}, d);
  await log(req, 'SALARY_SET', employeeId, changes.newValues, changes.oldValues);
  res.json({ ok: true });
});

// ===================== ADVANCES =====================
router.get('/advances', async (req: AuthenticatedRequest, res: Response) => {
  const rows = await queryRows<RowDataPacket[]>(
    `SELECT x.id, x.employee_id, x.amount, x.monthly_deduction, x.balance, x.note,
            DATE_FORMAT(x.given_on, '%Y-%m-%d') AS given_on, e.full_name, e.employee_code
     FROM (${ADVANCE_BALANCE_SQL} WHERE a.tenant_id = ?) x
     JOIN employees e ON e.id = x.employee_id
     ORDER BY x.balance = 0, x.given_on DESC, x.id DESC`,
    [req.tenant!.tenantId]
  );
  res.json(rows);
});

router.post('/advances/:employeeId', async (req: AuthenticatedRequest, res: Response) => {
  const parsed = z
    .object({
      amount: money.positive(),
      monthlyDeduction: money.positive(),
      givenOn: z.string().date(),
      note: z.string().trim().max(255).optional(),
    })
    .refine((d) => d.monthlyDeduction <= d.amount, {
      message: 'The monthly part cannot be more than the advance',
    })
    .safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.flatten() });
    return;
  }
  const d = parsed.data;
  const employeeId = Number(req.params.employeeId);
  await execSql(
    `INSERT INTO salary_advances
       (tenant_id, employee_id, amount, monthly_deduction, given_on, note, created_by)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [
      req.tenant!.tenantId, employeeId, d.amount, d.monthlyDeduction,
      d.givenOn, d.note || null, req.user!.id,
    ]
  );
  await log(req, 'ADVANCE_GIVEN', employeeId, d);
  await notify(req.tenant!.tenantId, loginOf(req.tenant!.tenantId, employeeId), {
    title: 'Advance paid',
    message: 'You got an advance of ₹{amount}. ₹{part} is taken back every month.',
    values: { amount: d.amount, part: d.monthlyDeduction },
    about: 'advance',
  });
  res.status(201).json({ ok: true });
});

router.delete('/advances/:id', async (req: AuthenticatedRequest, res: Response) => {
  const id = Number(req.params.id);
  const [advance] = await queryRows<RowDataPacket[]>(
    `SELECT * FROM (${ADVANCE_BALANCE_SQL} WHERE a.tenant_id = ? AND a.id = ?) x`,
    [req.tenant!.tenantId, id]
  );
  if (!advance) {
    res.status(404).json({ error: 'Advance not found' });
    return;
  }
  if (advance.balance < advance.amount) {
    res.status(400).json({ error: 'Part of this advance is already paid back' });
    return;
  }
  await execSql(`DELETE FROM salary_advances WHERE id = ?`, [id]);
  await log(req, 'ADVANCE_DELETED', advance.employee_id, null, { amount: advance.amount });
  res.json({ ok: true });
});

// ===================== BONUS AND FINES =====================
router.post('/extras/:employeeId', async (req: AuthenticatedRequest, res: Response) => {
  const parsed = z
    .object({
      month: monthSchema,
      label: z.string().trim().min(2).max(100),
      amount: z.number().min(-9_999_999).max(9_999_999).refine((n) => n !== 0),
    })
    .safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.flatten() });
    return;
  }
  const { month, label, amount } = parsed.data;
  if (await isClosed(req.tenant!.tenantId, month)) {
    res.status(400).json({ error: 'The payroll of this month is closed' });
    return;
  }
  const employeeId = Number(req.params.employeeId);
  await execSql(
    `INSERT INTO salary_extras (tenant_id, employee_id, pay_month, label, amount)
     VALUES (?, ?, ?, ?, ?)`,
    [req.tenant!.tenantId, employeeId, `${month}-01`, label, amount]
  );
  await log(req, 'SALARY_EXTRA_ADDED', employeeId, parsed.data);
  res.status(201).json({ ok: true });
});

router.delete('/extras/:id', async (req: AuthenticatedRequest, res: Response) => {
  const [extra] = await queryRows<RowDataPacket[]>(
    `SELECT employee_id, label, amount, DATE_FORMAT(pay_month, '%Y-%m') AS month
     FROM salary_extras WHERE tenant_id = ? AND id = ?`,
    [req.tenant!.tenantId, Number(req.params.id)]
  );
  if (!extra) {
    res.status(404).json({ error: 'Entry not found' });
    return;
  }
  if (await isClosed(req.tenant!.tenantId, extra.month)) {
    res.status(400).json({ error: 'The payroll of this month is closed' });
    return;
  }
  await execSql(`DELETE FROM salary_extras WHERE id = ?`, [Number(req.params.id)]);
  await log(req, 'SALARY_EXTRA_DELETED', extra.employee_id, null, extra);
  res.json({ ok: true });
});

// ===================== THE MONTH =====================
async function isClosed(tenantId: number, month: string): Promise<boolean> {
  const rows = await queryRows<RowDataPacket[]>(
    `SELECT id FROM payroll_runs WHERE tenant_id = ? AND pay_month = ?`,
    [tenantId, `${month}-01`]
  );
  return rows.length > 0;
}

router.param('month', (_req, res, next, month) => {
  if (monthSchema.safeParse(month).success) return next();
  res.status(400).json({ error: 'Choose a month' });
});

router.get('/months/:month', async (req: AuthenticatedRequest, res: Response) => {
  const { tenantId, timezone } = req.tenant!;
  const month = String(req.params.month);
  const [saved, extras, [latest], [missing]] = await Promise.all([
    queryRows<RowDataPacket[]>(
      `SELECT p.details, r.closed_at, u.full_name AS closed_by
       FROM payroll_runs r
       JOIN payslips p ON p.run_id = r.id
       LEFT JOIN users u ON u.id = r.closed_by
       WHERE r.tenant_id = ? AND r.pay_month = ?
       ORDER BY p.id`,
      [tenantId, `${month}-01`]
    ),
    queryRows<RowDataPacket[]>(
      `SELECT id, employee_id, label, amount FROM salary_extras
       WHERE tenant_id = ? AND pay_month = ?`,
      [tenantId, `${month}-01`]
    ),
    queryRows<RowDataPacket[]>(
      `SELECT DATE_FORMAT(MAX(pay_month), '%Y-%m') AS month FROM payroll_runs WHERE tenant_id = ?`,
      [tenantId]
    ),
    queryRows<RowDataPacket[]>(
      `SELECT COUNT(*) AS people FROM employees e
       WHERE e.tenant_id = ? AND e.employment_status NOT IN ('RESIGNED', 'TERMINATED')
         AND NOT EXISTS (SELECT 1 FROM salaries s WHERE s.employee_id = e.id)`,
      [tenantId]
    ),
  ]);
  res.json({
    month,
    closedAt: saved[0]?.closed_at ?? null,
    closedBy: saved[0]?.closed_by ?? null,
    latestClosed: latest.month,
    withoutSalary: missing.people,
    extras,
    payslips: saved.length
      ? saved.map((row) => row.details)
      : await calculateMonth(tenantId, timezone, month),
  });
});

router.post('/months/:month/close', async (req: AuthenticatedRequest, res: Response) => {
  const slips = await withTransaction((conn) =>
    closeMonth(conn, req.tenant!, req.user!.id, String(req.params.month))
  );
  const net = slips.reduce((sum, slip) => sum + slip.net, 0);
  await log(req, 'PAYROLL_CLOSED', null, { month: req.params.month, employees: slips.length, net });
  await notify(req.tenant!.tenantId, loginsOfPayroll(req.tenant!.tenantId, String(req.params.month)), {
    title: 'Payslip ready',
    message: 'Your payslip for {month} is ready.',
    values: { month: String(req.params.month) },
    type: 'SUCCESS',
    about: 'payslip',
  });
  res.status(201).json({ ok: true });
});

/** Opens the newest closed month again. Its payslips and advance repayments are undone. */
router.post('/months/:month/reopen', async (req: AuthenticatedRequest, res: Response) => {
  const { tenantId } = req.tenant!;
  const opened = await withTransaction(async (conn) => {
    await conn.query(`SELECT id FROM tenants WHERE id = ? FOR UPDATE`, [tenantId]);
    const [[latest]] = await conn.query<RowDataPacket[]>(
      `SELECT id, DATE_FORMAT(pay_month, '%Y-%m') AS month FROM payroll_runs
       WHERE tenant_id = ? ORDER BY pay_month DESC LIMIT 1`,
      [tenantId]
    );
    if (latest?.month !== req.params.month) return false;
    await conn.query(`DELETE FROM payroll_runs WHERE id = ?`, [latest.id]);
    return true;
  });
  if (!opened) {
    res.status(400).json({ error: 'Only the newest closed month can be opened again' });
    return;
  }
  await log(req, 'PAYROLL_REOPENED', null, { month: req.params.month });
  res.json({ ok: true });
});

export default router;
