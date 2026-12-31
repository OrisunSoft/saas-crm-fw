import { Router, Response } from 'express';
import { z } from 'zod';
import { execSql } from '../config/db.js';
import { requireAuth, requirePermission, requireTenant } from '../middleware/auth.js';
import { AuthenticatedRequest } from '../types/auth.js';
import {
  ensureAutomationTable,
  getTenantAutomations,
  runAutomationsForTenant,
} from '../utils/automationEngine.js';

const router = Router();
router.use(requireAuth, requireTenant);

router.get('/', async (req: AuthenticatedRequest, res: Response) => {
  const tid = req.tenant!.tenantId;
  const settings = await getTenantAutomations(tid);
  res.json({
    settings,
    enabledModules: req.tenant!.enabledModules,
  });
});

router.put(
  '/',
  requirePermission('core.manage', 'attendance.configure', 'people.manage'),
  async (req: AuthenticatedRequest, res: Response) => {
    await ensureAutomationTable();
    const tid = req.tenant!.tenantId;
    const schema = z.object({
      geofence_auto_checkout: z.boolean().optional(),
      geofence_outside_minutes: z.number().int().min(5).max(240).optional(),
      smart_late_deduction: z.boolean().optional(),
      late_threshold_count: z.number().int().min(1).max(30).optional(),
      leave_auto_escalation: z.boolean().optional(),
      auto_payroll_calc: z.boolean().optional(),
      proposal_auto_convert: z.boolean().optional(),
      crm_overdue_stalled_alerts: z.boolean().optional(),
      lead_round_robin_checked_in: z.boolean().optional(),
      gps_travel_allowance_alerts: z.boolean().optional(),
      travel_rate_per_km: z.number().min(0).max(500).optional(),
      auto_onboard_offboard: z.boolean().optional(),
      daily_eod_digest: z.boolean().optional(),
      ai_action_commands: z.boolean().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    const cur = await getTenantAutomations(tid);
    const next = { ...cur, ...parsed.data };

    await execSql(
      `INSERT INTO automation_settings (
        tenant_id, geofence_auto_checkout, geofence_outside_minutes, smart_late_deduction,
        late_threshold_count, leave_auto_escalation, auto_payroll_calc, proposal_auto_convert,
        crm_overdue_stalled_alerts, lead_round_robin_checked_in, gps_travel_allowance_alerts,
        travel_rate_per_km, auto_onboard_offboard, daily_eod_digest, ai_action_commands
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON DUPLICATE KEY UPDATE
        geofence_auto_checkout = VALUES(geofence_auto_checkout),
        geofence_outside_minutes = VALUES(geofence_outside_minutes),
        smart_late_deduction = VALUES(smart_late_deduction),
        late_threshold_count = VALUES(late_threshold_count),
        leave_auto_escalation = VALUES(leave_auto_escalation),
        auto_payroll_calc = VALUES(auto_payroll_calc),
        proposal_auto_convert = VALUES(proposal_auto_convert),
        crm_overdue_stalled_alerts = VALUES(crm_overdue_stalled_alerts),
        lead_round_robin_checked_in = VALUES(lead_round_robin_checked_in),
        gps_travel_allowance_alerts = VALUES(gps_travel_allowance_alerts),
        travel_rate_per_km = VALUES(travel_rate_per_km),
        auto_onboard_offboard = VALUES(auto_onboard_offboard),
        daily_eod_digest = VALUES(daily_eod_digest),
        ai_action_commands = VALUES(ai_action_commands)`,
      [
        tid,
        next.geofence_auto_checkout ? 1 : 0,
        next.geofence_outside_minutes,
        next.smart_late_deduction ? 1 : 0,
        next.late_threshold_count,
        next.leave_auto_escalation ? 1 : 0,
        next.auto_payroll_calc ? 1 : 0,
        next.proposal_auto_convert ? 1 : 0,
        next.crm_overdue_stalled_alerts ? 1 : 0,
        next.lead_round_robin_checked_in ? 1 : 0,
        next.gps_travel_allowance_alerts ? 1 : 0,
        next.travel_rate_per_km,
        next.auto_onboard_offboard ? 1 : 0,
        next.daily_eod_digest ? 1 : 0,
        next.ai_action_commands ? 1 : 0,
      ]
    );

    res.json({ ok: true, settings: next });
  }
);

router.post(
  '/run-now',
  requirePermission('core.manage', 'attendance.configure', 'people.manage'),
  async (req: AuthenticatedRequest, res: Response) => {
    const summary = await runAutomationsForTenant(req.tenant!.tenantId);
    res.json({ ok: true, summary });
  }
);

export default router;
