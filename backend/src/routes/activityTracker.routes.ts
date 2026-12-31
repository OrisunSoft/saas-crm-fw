import { Router, Response } from 'express';
import { z } from 'zod';
import { RowDataPacket } from 'mysql2/promise';
import { execSql, queryRows } from '../config/db.js';
import {
  requireAuth,
  requireModule,
  requirePermission,
  requireTenant,
} from '../middleware/auth.js';
import { buildEmployeeScopeFilter } from '../utils/scope.js';
import { AuthenticatedRequest } from '../types/auth.js';

const router = Router();
router.use(requireAuth, requireTenant, requireModule('attendance'));

let tablesReady = false;
async function ensureTrackerTables() {
  if (tablesReady) return;
  await execSql(`
    CREATE TABLE IF NOT EXISTS employee_tracking_consent (
      id INT AUTO_INCREMENT PRIMARY KEY,
      tenant_id INT NOT NULL,
      employee_id INT NOT NULL,
      consent_given TINYINT(1) NOT NULL DEFAULT 0,
      app_usage_allowed TINYINT(1) NOT NULL DEFAULT 0,
      call_recording_allowed TINYINT(1) NOT NULL DEFAULT 0,
      tracking_active TINYINT(1) NOT NULL DEFAULT 0,
      disclosure_version VARCHAR(32) NOT NULL DEFAULT 'v1',
      consented_at DATETIME NULL,
      stopped_at DATETIME NULL,
      updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      UNIQUE KEY uq_tracker_consent (tenant_id, employee_id)
    )
  `);
  tablesReady = true;
}

/** Employee: get own screen-sharing consent status */
router.get('/my-status', async (req: AuthenticatedRequest, res: Response) => {
  await ensureTrackerTables();
  const tid = req.tenant!.tenantId;
  const empId = req.tenant!.employeeId;
  if (!empId) {
    res.json({ consent: null });
    return;
  }

  const [consent] = await queryRows<RowDataPacket[]>(
    `SELECT * FROM employee_tracking_consent WHERE tenant_id = ? AND employee_id = ? LIMIT 1`,
    [tid, empId]
  );

  res.json({
    consent: consent
      ? {
          consentGiven: Boolean(consent.consent_given),
          trackingActive: Boolean(consent.tracking_active),
          consentedAt: consent.consented_at,
          stoppedAt: consent.stopped_at,
        }
      : {
          consentGiven: false,
          trackingActive: false,
          consentedAt: null,
          stoppedAt: null,
        },
  });
});

/** Employee: explicitly Start or Stop consent-based live screen sharing */
router.post('/consent', async (req: AuthenticatedRequest, res: Response) => {
  await ensureTrackerTables();
  const tid = req.tenant!.tenantId;
  const empId = req.tenant!.employeeId;
  if (!empId) {
    res.status(400).json({ error: 'Employee profile required to enable screen sharing' });
    return;
  }

  const schema = z.object({
    trackingActive: z.boolean(),
    consentGiven: z.boolean(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.flatten() });
    return;
  }
  const d = parsed.data;
  if (d.trackingActive && !d.consentGiven) {
    res.status(400).json({ error: 'Explicit employee consent is required before starting screen share' });
    return;
  }

  await execSql(
    `INSERT INTO employee_tracking_consent
     (tenant_id, employee_id, consent_given, app_usage_allowed, call_recording_allowed, tracking_active, consented_at, stopped_at)
     VALUES (?, ?, ?, 0, 0, ?, IF(? = 1, UTC_TIMESTAMP(), NULL), IF(? = 0, UTC_TIMESTAMP(), NULL))
     ON DUPLICATE KEY UPDATE
       consent_given = VALUES(consent_given),
       tracking_active = VALUES(tracking_active),
       consented_at = IF(VALUES(tracking_active) = 1, UTC_TIMESTAMP(), consented_at),
       stopped_at = IF(VALUES(tracking_active) = 0, UTC_TIMESTAMP(), NULL)`,
    [
      tid,
      empId,
      d.consentGiven ? 1 : 0,
      d.trackingActive ? 1 : 0,
      d.trackingActive ? 1 : 0,
      d.trackingActive ? 1 : 0,
    ]
  );

  res.json({ ok: true, trackingActive: d.trackingActive });
});

/** Admin-Isolated Overview: Consented Staff for Live Laptop Screen Sharing */
router.get(
  '/admin/overview',
  requirePermission('attendance.configure', 'people.manage', 'attendance.approve'),
  async (req: AuthenticatedRequest, res: Response) => {
    await ensureTrackerTables();
    const tid = req.tenant!.tenantId;
    const scope = buildEmployeeScopeFilter(req.tenant!, 'e');

    const staff = await queryRows<RowDataPacket[]>(
      `SELECT e.id AS employee_id, e.full_name, e.employee_code, b.branch_name, d.department_name,
              c.consent_given, c.tracking_active, c.consented_at, c.stopped_at
       FROM employees e
       LEFT JOIN branches b ON b.id = e.branch_id
       LEFT JOIN departments d ON d.id = e.department_id
       LEFT JOIN employee_tracking_consent c ON c.tenant_id = e.tenant_id AND c.employee_id = e.id
       WHERE e.tenant_id = ? AND e.employment_status NOT IN ('RESIGNED', 'TERMINATED') AND ${scope.clause}
       ORDER BY COALESCE(c.tracking_active, 0) DESC, e.full_name ASC`,
      [tid, ...scope.params]
    );

    const employees = staff.map((s) => ({
      employee_id: Number(s.employee_id),
      full_name: s.full_name,
      employee_code: s.employee_code,
      branch_name: s.branch_name,
      department_name: s.department_name,
      consent_given: Boolean(s.consent_given),
      tracking_active: Boolean(s.tracking_active),
      consented_at: s.consented_at,
      stopped_at: s.stopped_at,
    }));

    res.json({ employees });
  }
);

export default router;
