import { RowDataPacket } from 'mysql2/promise';
import { execSql, queryRows } from '../config/db.js';
import { notify } from './notify.js';
import { purgeExpiredRecycleBin } from '../routes/recycleBin.routes.js';

let autoReady = false;
export async function ensureAutomationTable() {
  if (autoReady) return;
  await execSql(`
    CREATE TABLE IF NOT EXISTS automation_settings (
      tenant_id INT PRIMARY KEY,
      geofence_auto_checkout TINYINT(1) NOT NULL DEFAULT 0,
      geofence_outside_minutes INT NOT NULL DEFAULT 20,
      smart_late_deduction TINYINT(1) NOT NULL DEFAULT 0,
      late_threshold_count INT NOT NULL DEFAULT 3,
      leave_auto_escalation TINYINT(1) NOT NULL DEFAULT 0,
      auto_payroll_calc TINYINT(1) NOT NULL DEFAULT 0,
      proposal_auto_convert TINYINT(1) NOT NULL DEFAULT 0,
      crm_overdue_stalled_alerts TINYINT(1) NOT NULL DEFAULT 0,
      lead_round_robin_checked_in TINYINT(1) NOT NULL DEFAULT 0,
      gps_travel_allowance_alerts TINYINT(1) NOT NULL DEFAULT 0,
      travel_rate_per_km DECIMAL(8,2) NOT NULL DEFAULT 6.00,
      auto_onboard_offboard TINYINT(1) NOT NULL DEFAULT 0,
      daily_eod_digest TINYINT(1) NOT NULL DEFAULT 0,
      ai_action_commands TINYINT(1) NOT NULL DEFAULT 0,
      last_run_at DATETIME NULL,
      updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
    )
  `);
  autoReady = true;
}

export async function getTenantAutomations(tenantId: number) {
  await ensureAutomationTable();
  const [row] = await queryRows<RowDataPacket[]>(
    `SELECT * FROM automation_settings WHERE tenant_id = ? LIMIT 1`,
    [tenantId]
  );
  if (!row) {
    return {
      tenant_id: tenantId,
      geofence_auto_checkout: false,
      geofence_outside_minutes: 20,
      smart_late_deduction: false,
      late_threshold_count: 3,
      leave_auto_escalation: false,
      auto_payroll_calc: false,
      proposal_auto_convert: false,
      crm_overdue_stalled_alerts: false,
      lead_round_robin_checked_in: false,
      gps_travel_allowance_alerts: false,
      travel_rate_per_km: 6,
      auto_onboard_offboard: false,
      daily_eod_digest: false,
      ai_action_commands: false,
      last_run_at: null,
    };
  }
  return {
    tenant_id: tenantId,
    geofence_auto_checkout: Boolean(row.geofence_auto_checkout),
    geofence_outside_minutes: Number(row.geofence_outside_minutes || 20),
    smart_late_deduction: Boolean(row.smart_late_deduction),
    late_threshold_count: Number(row.late_threshold_count || 3),
    leave_auto_escalation: Boolean(row.leave_auto_escalation),
    auto_payroll_calc: Boolean(row.auto_payroll_calc),
    proposal_auto_convert: Boolean(row.proposal_auto_convert),
    crm_overdue_stalled_alerts: Boolean(row.crm_overdue_stalled_alerts),
    lead_round_robin_checked_in: Boolean(row.lead_round_robin_checked_in),
    gps_travel_allowance_alerts: Boolean(row.gps_travel_allowance_alerts),
    travel_rate_per_km: Number(row.travel_rate_per_km || 6),
    auto_onboard_offboard: Boolean(row.auto_onboard_offboard),
    daily_eod_digest: Boolean(row.daily_eod_digest),
    ai_action_commands: Boolean(row.ai_action_commands),
    last_run_at: row.last_run_at,
  };
}

async function getTenantModulesSet(tenantId: number): Promise<Set<string>> {
  const rows = await queryRows<RowDataPacket[]>(
    `SELECT module_code FROM tenant_modules WHERE tenant_id = ? AND is_enabled = TRUE`,
    [tenantId]
  );
  return new Set(rows.map((r) => String(r.module_code)));
}

async function getOwnerManagerIds(tenantId: number): Promise<number[]> {
  const rows = await queryRows<RowDataPacket[]>(
    `SELECT DISTINCT m.user_id
     FROM memberships m
     JOIN roles r ON r.id = m.role_id
     WHERE m.tenant_id = ? AND m.account_status = 'ACTIVE'
       AND LOWER(r.role_name) IN ('owner', 'admin', 'manager')`,
    [tenantId]
  );
  return rows.map((r) => Number(r.user_id));
}

export async function runAutomationsForTenant(tenantId: number) {
  const cfg = await getTenantAutomations(tenantId);
  const modules = await getTenantModulesSet(tenantId);
  const admins = await getOwnerManagerIds(tenantId);

  const summary = {
    escalatedLeaves: 0,
    overdueInvoicesFlagged: 0,
    stalledDealsFlagged: 0,
    lowBatteryAlerts: 0,
    eodDigestSent: false,
    purgedRecycleItems: 0,
  };

  summary.purgedRecycleItems = await purgeExpiredRecycleBin().catch(() => 0);

  // 1. Leave Auto-Escalation (if attendance enabled)
  if (cfg.leave_auto_escalation && modules.has('attendance') && admins.length > 0) {
    const staleLeaves = await queryRows<RowDataPacket[]>(
      `SELECT l.id, e.full_name
       FROM leave_requests l
       JOIN employees e ON e.id = l.employee_id
       WHERE l.tenant_id = ? AND l.status = 'PENDING'
         AND l.created_at <= DATE_SUB(UTC_TIMESTAMP(), INTERVAL 24 HOUR)
       LIMIT 15`,
      [tenantId]
    ).catch(() => []);
    if (staleLeaves.length > 0) {
      summary.escalatedLeaves = staleLeaves.length;
      await notify(tenantId, admins, {
        title: `Leave Escalation (${staleLeaves.length} pending > 24h)`,
        message: `Pending leave requests from ${staleLeaves.map((l) => l.full_name).slice(0, 4).join(', ')} need review.`,
        type: 'WARNING',
        about: 'leave',
      });
    }
  }

  // 2. CRM Overdue Invoices & Stalled Deals Alerts (if crm enabled)
  if (cfg.crm_overdue_stalled_alerts && modules.has('crm') && admins.length > 0) {
    const overdue = await queryRows<RowDataPacket[]>(
      `SELECT id, invoice_number FROM crm_invoices
       WHERE tenant_id = ? AND status NOT IN ('PAID', 'CANCELLED') AND due_date < CURDATE()
       LIMIT 10`,
      [tenantId]
    ).catch(() => []);
    if (overdue.length > 0) {
      summary.overdueInvoicesFlagged = overdue.length;
      await notify(tenantId, admins, {
        title: `Overdue Invoices (${overdue.length})`,
        message: `Invoices past due date: ${overdue.map((i) => i.invoice_number).slice(0, 4).join(', ')}`,
        type: 'WARNING',
        about: 'invoice',
      });
    }

    const stalled = await queryRows<RowDataPacket[]>(
      `SELECT id, deal_title FROM crm_deals
       WHERE tenant_id = ? AND stage NOT IN ('WON', 'LOST')
         AND updated_at <= DATE_SUB(UTC_TIMESTAMP(), INTERVAL 48 HOUR)
       LIMIT 10`,
      [tenantId]
    ).catch(() => []);
    if (stalled.length > 0) {
      summary.stalledDealsFlagged = stalled.length;
      await notify(tenantId, admins, {
        title: `Stalled Deals (${stalled.length})`,
        message: `No update in 48h: ${stalled.map((d) => d.deal_title).slice(0, 3).join(', ')}`,
        type: 'INFO',
        about: 'deal',
      });
    }
  }

  // 3. Field GPS Low Battery / Offline Alerts (if attendance enabled)
  if (cfg.gps_travel_allowance_alerts && modules.has('attendance') && admins.length > 0) {
    const lowBat = await queryRows<RowDataPacket[]>(
      `SELECT l.employee_id, e.full_name, l.battery_level
       FROM employee_live_locations l
       JOIN employees e ON e.id = l.employee_id
       WHERE l.tenant_id = ? AND l.battery_level IS NOT NULL AND l.battery_level <= 15
         AND l.recorded_at >= DATE_SUB(UTC_TIMESTAMP(), INTERVAL 30 MINUTE)
       GROUP BY l.employee_id, e.full_name, l.battery_level`,
      [tenantId]
    ).catch(() => []);
    if (lowBat.length > 0) {
      summary.lowBatteryAlerts = lowBat.length;
      await notify(tenantId, admins, {
        title: `Field GPS Low Battery Alert`,
        message: `${lowBat.map((b) => `${b.full_name} (${b.battery_level}%)`).join(', ')}`,
        type: 'WARNING',
        about: 'punch',
      });
    }
  }

  // 4. Daily EOD Owner Digest
  if (cfg.daily_eod_digest && admins.length > 0) {
    const [attRow] = await queryRows<RowDataPacket[]>(
      `SELECT COUNT(*) AS present_cnt FROM attendance_days
       WHERE tenant_id = ? AND attendance_date = CURDATE() AND attendance_status IN ('PRESENT', 'LATE')`,
      [tenantId]
    ).catch(() => [{ present_cnt: 0 }]);
    const [leadRow] = await queryRows<RowDataPacket[]>(
      `SELECT COUNT(*) AS new_leads FROM crm_leads
       WHERE tenant_id = ? AND DATE(created_at) = CURDATE()`,
      [tenantId]
    ).catch(() => [{ new_leads: 0 }]);
    await notify(tenantId, admins, {
      title: 'Daily EOD Business Digest',
      message: `Present today: ${Number(attRow?.present_cnt || 0)} | New CRM Leads today: ${Number(leadRow?.new_leads || 0)}`,
      type: 'INFO',
      about: 'hours',
    });
    summary.eodDigestSent = true;
  }

  await execSql(`UPDATE automation_settings SET last_run_at = UTC_TIMESTAMP() WHERE tenant_id = ?`, [
    tenantId,
  ]).catch(() => {});

  return summary;
}

export async function runAllEnabledAutomations() {
  await ensureAutomationTable();
  const tenants = await queryRows<RowDataPacket[]>(
    `SELECT tenant_id FROM automation_settings`
  ).catch(() => []);
  for (const t of tenants) {
    await runAutomationsForTenant(Number(t.tenant_id)).catch(() => {});
  }
}
