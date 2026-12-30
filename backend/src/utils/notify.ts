import { RowDataPacket } from 'mysql2/promise';
import { execSql, pool, queryRows } from '../config/db.js';
import { getLocalBusinessDate } from './time.js';

/** Decides which page a click on the notification opens, see frontend/src/lib/notifications.ts. */
type About =
  | 'leave' | 'correction' | 'hours' | 'late' | 'punch' | 'payslip' | 'advance' | 'document'
  | 'lead' | 'deal' | 'task' | 'meeting' | 'employee_meeting' | 'ticket' | 'invoice' | 'login' | 'plan' | 'chat';

interface Notice {
  /** Title and message are English texts with {names}. The app translates them. */
  title: string;
  message: string;
  values?: Record<string, string | number>;
  type?: 'INFO' | 'SUCCESS' | 'WARNING' | 'ALERT';
  about: About;
  aboutId?: number;
}

/** Tells these logins something. Never throws, because the work it is about is already saved. */
export async function notify(
  tenantId: number,
  userIds: Promise<number[]> | number[],
  { title, message, values = {}, type = 'INFO', about, aboutId }: Notice
): Promise<void> {
  try {
    const rows = [...new Set(await userIds)].map((userId) => [
      tenantId, userId, title, message, JSON.stringify(values), type, about, aboutId ?? null,
    ]);
    if (rows.length === 0) return;
    await pool.query(
      `INSERT INTO notifications
         (tenant_id, user_id, title, message, message_values, notification_type,
          reference_type, reference_id)
       VALUES ?`,
      [rows]
    );
  } catch (err) {
    console.error('Notification error:', err);
  }
}

const ids = async (sql: string, params: unknown[]) =>
  (await queryRows<RowDataPacket[]>(sql, params)).map((row) => Number(row.user_id));

/** The login of an employee, if there is one. */
export const loginOf = (tenantId: number, employeeId: number) =>
  ids(`SELECT user_id FROM employees WHERE tenant_id = ? AND id = ? AND user_id IS NOT NULL`, [
    tenantId, employeeId,
  ]);

/** The logins with the owner role of a client. */
export const ownersOf = (tenantId: number) =>
  ids(
    `SELECT m.user_id FROM memberships m JOIN roles r ON r.id = m.role_id
     WHERE m.tenant_id = ? AND r.is_system AND m.account_status = 'ACTIVE'`,
    [tenantId]
  );

/** Everyone who got a payslip in this closed month (YYYY-MM). */
export const loginsOfPayroll = (tenantId: number, month: string) =>
  ids(
    `SELECT e.user_id
     FROM payslips p
     JOIN payroll_runs r ON r.id = p.run_id AND r.tenant_id = ? AND r.pay_month = ?
     JOIN employees e ON e.id = p.employee_id
     WHERE e.user_id IS NOT NULL`,
    [tenantId, `${month}-01`]
  );

/** Everyone who has this permission and may see this employee, but not the employee. */
export const approversOf = (tenantId: number, employeeId: number, permission: string) =>
  ids(
    `SELECT m.user_id
     FROM memberships m
     JOIN role_permissions rp ON rp.role_id = m.role_id AND rp.permission_code = ?
     JOIN employees e ON e.tenant_id = m.tenant_id AND e.id = ?
     LEFT JOIN employees own ON own.tenant_id = m.tenant_id AND own.user_id = m.user_id
     WHERE m.tenant_id = ? AND m.account_status = 'ACTIVE' AND NOT (m.user_id <=> e.user_id)
       AND (m.data_scope = 'ALL'
         OR (m.data_scope = 'BRANCH' AND own.branch_id = e.branch_id)
         OR (m.data_scope = 'TEAM' AND own.id = e.reporting_manager_id))`,
    [permission, employeeId, tenantId]
  );

/** Tells the direct manager once when someone came late today. */
export async function tellIfLate(tenantId: number, employeeId: number, date: string): Promise<void> {
  const [day] = await queryRows<RowDataPacket[]>(
    `SELECT a.id, e.full_name, boss.user_id
     FROM attendance_days a
     JOIN employees e ON e.id = a.employee_id
     JOIN employees boss ON boss.id = e.reporting_manager_id AND boss.user_id IS NOT NULL
     WHERE a.tenant_id = ? AND a.employee_id = ? AND a.attendance_date = ? AND a.is_late
       AND a.login_time > UTC_TIMESTAMP() - INTERVAL 12 HOUR
       AND NOT EXISTS (
         SELECT 1 FROM notifications n
         WHERE n.tenant_id = a.tenant_id AND n.reference_type = 'late' AND n.reference_id = a.id
       )`,
    [tenantId, employeeId, date]
  );
  if (!day) return;
  await notify(tenantId, [day.user_id], {
    title: 'Late arrival',
    message: '{name} came late on {date}.',
    values: { name: day.full_name, date },
    type: 'WARNING',
    about: 'late',
    aboutId: day.id,
  });
}

/** Reminders that depend on the date. Each one is sent once per day for the same record. */
export async function sendReminders(): Promise<void> {
  const clients = await queryRows<RowDataPacket[]>(
    `SELECT t.id, t.timezone FROM tenants t WHERE t.status IN ('TRIAL', 'ACTIVE')`
  );
  for (const { id, timezone } of clients) {
    const today = getLocalBusinessDate(new Date(), timezone);
    const modRows = await queryRows<RowDataPacket[]>(
      `SELECT module_code FROM tenant_modules
       WHERE tenant_id = ? AND is_enabled = TRUE
         AND (expires_at IS NULL OR expires_at > UTC_TIMESTAMP())`,
      [id]
    );
    const mods = new Set(modRows.map((m) => String(m.module_code)));

    const remind = (
      about: About,
      title: string,
      message: string,
      type: string,
      source: string,
      extraParams: unknown[] = []
    ) =>
      execSql(
        `INSERT INTO notifications
           (tenant_id, user_id, title, message, message_values, notification_type,
            reference_type, reference_id)
         SELECT ?, x.user_id, ?, ?, JSON_OBJECT('name', x.name, 'date', x.day), ?, ?, x.id
         FROM (${source}) x
         WHERE x.user_id IS NOT NULL AND NOT EXISTS (
           SELECT 1 FROM notifications n
           WHERE n.tenant_id = ? AND n.user_id = x.user_id AND n.title = ?
             AND n.reference_type = ? AND n.reference_id = x.id
             AND n.message_values ->> '$.date' = x.day)`,
        [id, title, message, type, about, ...extraParams, id, title, about]
      );

    if (mods.has('crm')) {
      await remind(
        'meeting',
        'Meeting today',
        'Meeting "{name}" is scheduled for {date}.',
        'INFO',
        `SELECT id, organizer_id AS user_id,
                CONCAT(meeting_title, ' (', TIME_FORMAT(start_time, '%H:%i'), ')') AS name,
                DATE_FORMAT(meeting_date, '%Y-%m-%d') AS day
         FROM crm_meetings
         WHERE tenant_id = ? AND meeting_date = ? AND status = 'SCHEDULED'`,
        [id, today]
      );
      await remind(
        'invoice', 'Invoice overdue', 'Invoice {name} should have been paid by {date}.', 'ALERT',
        `SELECT id, created_by AS user_id, invoice_number AS name,
                DATE_FORMAT(due_date, '%Y-%m-%d') AS day
         FROM crm_invoices
         WHERE tenant_id = ? AND due_date < ? AND status IN ('SENT', 'PARTIALLY_PAID', 'OVERDUE')`,
        [id, today]
      );
      await remind(
        'lead', 'Follow-up due', 'Contact {name}. The follow-up was planned for {date}.', 'WARNING',
        `SELECT id, assigned_to AS user_id, company_name AS name,
                DATE_FORMAT(next_followup, '%Y-%m-%d') AS day
         FROM crm_leads
         WHERE tenant_id = ? AND DATE(next_followup) <= ?
           AND status NOT IN ('CLOSED_WON', 'NOT_CONVERTED')`,
        [id, today]
      );
      await remind(
        'task', 'Task due', 'The task "{name}" must be done by {date}.', 'WARNING',
        `SELECT id, assigned_to AS user_id, task_title AS name,
                DATE_FORMAT(due_date, '%Y-%m-%d') AS day
         FROM crm_project_tasks
         WHERE tenant_id = ? AND due_date <= ? + INTERVAL 1 DAY
           AND status NOT IN ('COMPLETED', 'CANCELLED')`,
        [id, today]
      );
      await remind(
        'ticket',
        'Urgent ticket open',
        'Ticket "{name}" needs attention (open as of {date}).',
        'ALERT',
        `SELECT id, assigned_to AS user_id, CONCAT(ticket_number, ': ', subject) AS name, ? AS day
         FROM crm_support_tickets
         WHERE tenant_id = ? AND priority IN ('HIGH', 'URGENT')
           AND status IN ('OPEN', 'IN_PROGRESS')`,
        [today, id]
      );
    }

    const owners = await ownersOf(id);

    if (mods.has('attendance')) {
      for (const uid of owners) {
        await remind(
          'leave',
          'Leave approval pending',
          'Leave request for {name} is waiting for review ({date}).',
          'INFO',
          `SELECT lr.id, ? AS user_id, e.full_name AS name, ? AS day
           FROM leave_requests lr
           JOIN employees e ON e.tenant_id = lr.tenant_id AND e.id = lr.employee_id
           WHERE lr.tenant_id = ? AND lr.approval_status = 'PENDING'`,
          [uid, today, id]
        );
        await remind(
          'correction',
          'Regularization pending',
          'Attendance correction from {name} is waiting ({date}).',
          'INFO',
          `SELECT ar.id, ? AS user_id, e.full_name AS name, ? AS day
           FROM attendance_regularizations ar
           JOIN employees e ON e.tenant_id = ar.tenant_id AND e.id = ar.employee_id
           WHERE ar.tenant_id = ? AND ar.approval_status = 'PENDING'`,
          [uid, today, id]
        );
      }
    }

    for (const uid of owners) {
      await remind(
        'plan',
        'Module expiring soon',
        'Module "{name}" expires on {date}.',
        'WARNING',
        `SELECT t.id, ? AS user_id, tm.module_code AS name,
                DATE_FORMAT(tm.expires_at, '%Y-%m-%d') AS day
         FROM tenant_modules tm
         JOIN tenants t ON t.id = tm.tenant_id
         WHERE tm.tenant_id = ? AND tm.is_enabled = TRUE
           AND tm.expires_at IS NOT NULL
           AND tm.expires_at BETWEEN UTC_TIMESTAMP() AND UTC_TIMESTAMP() + INTERVAL 7 DAY`,
        [uid, id]
      );
    }
  }
}
