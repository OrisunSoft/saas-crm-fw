import crypto from 'crypto';
import fs from 'fs/promises';
import path from 'path';
import sharp from 'sharp';
import { NextFunction, Router, Response } from 'express';
import { z } from 'zod';
import { RowDataPacket, ResultSetHeader } from 'mysql2/promise';
import { execSql, queryRows, withTransaction } from '../config/db.js';
import { env } from '../config/env.js';
import {
  requireAuth,
  requireModule,
  requirePermission,
  requireTenant,
} from '../middleware/auth.js';
import { upload } from '../middleware/upload.js';
import { AuthenticatedRequest } from '../types/auth.js';
import { changedFields, recordAudit } from '../utils/audit.js';
import { decryptValue, encryptValue, maskId } from '../utils/crypto.js';
import { saveFileToDb, signedFileUrl } from '../utils/files.js';
import { enforceStorageLimit } from '../utils/limits.js';
import { loginOf, notify } from '../utils/notify.js';
import { buildEmployeeScopeFilter, isInScope } from '../utils/scope.js';

const router = Router();
router.use(requireAuth, requireTenant, requireModule('employee', 'attendance'));

// Staff records are shared by both modules. Documents and status need this one.
const employeeModule = requireModule('employee');

/** Stops people from opening or changing staff outside their data scope. */
async function requireInScope(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  if (!(await isInScope(req.tenant!, Number(req.params.id)))) {
    res.status(404).json({ error: 'Employee not found' });
    return;
  }
  next();
}

const idNumber = (pattern: RegExp, message: string) =>
  z
    .string()
    .transform((value) => value.replace(/\s/g, '').toUpperCase())
    .pipe(z.string().regex(pattern, message))
    .optional();

router.get(
  '/',
  requirePermission('employee.view', 'people.view'),
  async (req: AuthenticatedRequest, res: Response) => {
    const tid = req.tenant!.tenantId;
    const scope = buildEmployeeScopeFilter(req.tenant!, 'e');
    const conditions: string[] = ['e.tenant_id = ?', scope.clause];
    const params: unknown[] = [tid, ...scope.params];

    if (req.query.branchId) {
      conditions.push('e.branch_id = ?');
      params.push(Number(req.query.branchId));
    }
    if (req.query.departmentId) {
      conditions.push('e.department_id = ?');
      params.push(Number(req.query.departmentId));
    }
    if (req.query.designationId) {
      conditions.push('e.designation_id = ?');
      params.push(Number(req.query.designationId));
    }
    if (req.query.employmentType) {
      conditions.push('e.employment_type = ?');
      params.push(String(req.query.employmentType));
    }
    if (req.query.employmentStatus) {
      conditions.push('e.employment_status = ?');
      params.push(String(req.query.employmentStatus));
    }
    if (req.query.q) {
      const like = `%${String(req.query.q).trim()}%`;
      conditions.push('(e.full_name LIKE ? OR e.employee_code LIKE ? OR e.phone LIKE ?)');
      params.push(like, like, like);
    }

    const rows = await queryRows<RowDataPacket[]>(
      `SELECT e.*,
              b.branch_name,
              d.department_name,
              des.designation_name,
              s.shift_name,
              mgr.full_name AS reporting_manager_name,
              u.email AS user_email,
              p.profile_photo
       FROM employees e
       LEFT JOIN branches b ON b.tenant_id = e.tenant_id AND b.id = e.branch_id
       LEFT JOIN departments d ON d.tenant_id = e.tenant_id AND d.id = e.department_id
       LEFT JOIN designations des ON des.tenant_id = e.tenant_id AND des.id = e.designation_id
       LEFT JOIN shifts s ON s.tenant_id = e.tenant_id AND s.id = e.shift_id
       LEFT JOIN employees mgr ON mgr.tenant_id = e.tenant_id AND mgr.id = e.reporting_manager_id
       LEFT JOIN users u ON u.id = e.user_id
       LEFT JOIN employee_profiles p ON p.employee_id = e.id
       WHERE ${conditions.join(' AND ')}
       ORDER BY e.full_name ASC`,
      params
    );

    res.json(rows.map((e) => ({ ...e, profile_photo: signedFileUrl(e.profile_photo) })));
  }
);

router.post(
  '/',
  requirePermission('employee.manage'),
  async (req: AuthenticatedRequest, res: Response) => {
    const schema = z.object({
      userId: z.number().int().positive().nullable().optional(),
      employeeCode: z.string().min(1).max(30),
      fullName: z.string().min(2).max(150),
      phone: z.string().max(20).optional(),
      branchId: z.number().int().positive().nullable().optional(),
      departmentId: z.number().int().positive().nullable().optional(),
      designationId: z.number().int().positive().nullable().optional(),
      shiftId: z.number().int().positive().nullable().optional(),
      reportingManagerId: z.number().int().positive().nullable().optional(),
      joiningDate: z.string().optional(),
      employmentType: z
        .enum(['FULL_TIME', 'PART_TIME', 'CONTRACT', 'INTERN'])
        .default('FULL_TIME'),
      employmentStatus: z
        .enum(['ACTIVE', 'PROBATION', 'NOTICE_PERIOD', 'RESIGNED', 'TERMINATED'])
        .default('ACTIVE'),
      alternateEmail: z.string().email().optional().or(z.literal('')),
      dateOfBirth: z.string().optional(),
      gender: z.string().optional(),
      address: z.string().optional(),
      workLocation: z.string().optional(),
    });

    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }

    const d = parsed.data;
    const tid = req.tenant!.tenantId;

    const empId = await withTransaction(async (conn) => {
      const [eRes] = await conn.execute<ResultSetHeader>(
        `INSERT INTO employees
         (tenant_id, user_id, employee_code, full_name, phone, branch_id, department_id,
          designation_id, shift_id, reporting_manager_id, joining_date, employment_type, employment_status)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          tid,
          d.userId ?? null,
          d.employeeCode,
          d.fullName,
          d.phone ?? null,
          d.branchId ?? null,
          d.departmentId ?? null,
          d.designationId ?? null,
          d.shiftId ?? null,
          d.reportingManagerId ?? null,
          d.joiningDate || null,
          d.employmentType,
          d.employmentStatus,
        ]
      );
      const id = eRes.insertId;

      await conn.execute(
        `INSERT INTO employee_profiles
         (employee_id, tenant_id, alternate_email, date_of_birth, gender, address, work_location)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [
          id,
          tid,
          d.alternateEmail || null,
          d.dateOfBirth || null,
          d.gender || null,
          d.address || null,
          d.workLocation || null,
        ]
      );

      await conn.execute(
        `INSERT INTO employee_attendance_settings
         (employee_id, tenant_id, allow_web, allow_gps, allow_face, allow_biometric, require_geofence)
         VALUES (?, ?, TRUE, TRUE, FALSE, TRUE, TRUE)`,
        [id, tid]
      );

      await conn.execute(
        `INSERT INTO employee_status_history
         (tenant_id, employee_id, previous_status, new_status, reason, changed_by)
         VALUES (?, ?, NULL, ?, 'Initial onboarding', ?)`,
        [tid, id, d.employmentStatus, req.user!.id]
      );

      return id;
    });

    await recordAudit({
      tenantId: tid,
      userId: req.user!.id,
      moduleCode: 'employee',
      action: 'EMPLOYEE_CREATE',
      entityType: 'employees',
      entityId: empId,
      newValues: d,
      req,
    });

    res.status(201).json({ id: empId });
  }
);

router.get(
  '/:id',
  requirePermission('employee.view', 'people.view'),
  async (req: AuthenticatedRequest, res: Response) => {
    const tid = req.tenant!.tenantId;
    const empId = Number(req.params.id);
    const scope = buildEmployeeScopeFilter(req.tenant!, 'e');

    const rows = await queryRows<RowDataPacket[]>(
      `SELECT e.*,
              b.branch_name, d.department_name, des.designation_name, s.shift_name,
              mgr.full_name AS reporting_manager_name,
              u.email AS user_email,
              p.alternate_email, p.date_of_birth, p.gender, p.address, p.work_location, p.profile_photo,
              p.aadhaar_encrypted, p.pan_encrypted
       FROM employees e
       LEFT JOIN branches b ON b.tenant_id = e.tenant_id AND b.id = e.branch_id
       LEFT JOIN departments d ON d.tenant_id = e.tenant_id AND d.id = e.department_id
       LEFT JOIN designations des ON des.tenant_id = e.tenant_id AND des.id = e.designation_id
       LEFT JOIN shifts s ON s.tenant_id = e.tenant_id AND s.id = e.shift_id
       LEFT JOIN employees mgr ON mgr.tenant_id = e.tenant_id AND mgr.id = e.reporting_manager_id
       LEFT JOIN users u ON u.id = e.user_id
       LEFT JOIN employee_profiles p ON p.tenant_id = e.tenant_id AND p.employee_id = e.id
       WHERE e.tenant_id = ? AND e.id = ? AND ${scope.clause}`,
      [tid, empId, ...scope.params]
    );

    if (rows.length === 0) {
      res.status(404).json({ error: 'Employee not found' });
      return;
    }

    const { aadhaar_encrypted, pan_encrypted, ...employee } = rows[0];
    employee.profile_photo = signedFileUrl(employee.profile_photo);
    if (req.tenant!.permissions.includes('employee.manage')) {
      employee.aadhaar_masked = maskId(aadhaar_encrypted);
      employee.pan_masked = maskId(pan_encrypted);
    }

    const contacts = await queryRows<RowDataPacket[]>(
      `SELECT * FROM employee_emergency_contacts WHERE tenant_id = ? AND employee_id = ?`,
      [tid, empId]
    );

    if (!req.tenant!.enabledModules.includes('employee')) {
      res.json({ employee, documents: [], emergencyContacts: contacts, statusHistory: [] });
      return;
    }

    const documents = await queryRows<RowDataPacket[]>(
      `SELECT doc.*, u1.full_name AS uploaded_by_name, u2.full_name AS verified_by_name
       FROM employee_documents doc
       LEFT JOIN users u1 ON u1.id = doc.uploaded_by
       LEFT JOIN users u2 ON u2.id = doc.verified_by
       WHERE doc.tenant_id = ? AND doc.employee_id = ?
       ORDER BY doc.uploaded_at DESC`,
      [tid, empId]
    );

    const statusHistory = await queryRows<RowDataPacket[]>(
      `SELECT h.*, u.full_name AS changed_by_name
       FROM employee_status_history h
       LEFT JOIN users u ON u.id = h.changed_by
       WHERE h.tenant_id = ? AND h.employee_id = ?
       ORDER BY h.changed_at DESC`,
      [tid, empId]
    );

    res.json({
      employee,
      documents: documents.map((d) => ({ ...d, file_path: signedFileUrl(d.file_path) })),
      emergencyContacts: contacts,
      statusHistory,
    });
  }
);

async function getEditableFields(tenantId: number, employeeId: number) {
  const [row] = await queryRows<RowDataPacket[]>(
    `SELECT e.full_name AS fullName, e.phone, u.email AS login,
            b.branch_name AS branch, d.department_name AS department,
            des.designation_name AS designation, s.shift_name AS shift,
            m.full_name AS manager, e.employment_type AS employmentType,
            p.alternate_email AS alternateEmail, p.date_of_birth AS dateOfBirth,
            p.gender, p.address, p.work_location AS workLocation
     FROM employees e
     LEFT JOIN users u ON u.id = e.user_id
     LEFT JOIN branches b ON b.id = e.branch_id
     LEFT JOIN departments d ON d.id = e.department_id
     LEFT JOIN designations des ON des.id = e.designation_id
     LEFT JOIN shifts s ON s.id = e.shift_id
     LEFT JOIN employees m ON m.id = e.reporting_manager_id
     LEFT JOIN employee_profiles p ON p.employee_id = e.id
     WHERE e.tenant_id = ? AND e.id = ?`,
    [tenantId, employeeId]
  );
  return row;
}

router.patch(
  '/:id',
  requireSelfOrManage,
  requireInScope,
  async (req: AuthenticatedRequest, res: Response) => {
    const tid = req.tenant!.tenantId;
    const empId = Number(req.params.id);

    const schema = z.object({
      userId: z.number().int().positive().optional(),
      fullName: z.string().min(2).max(150).optional(),
      phone: z.string().max(20).nullable().optional(),
      branchId: z.number().int().positive().nullable().optional(),
      departmentId: z.number().int().positive().nullable().optional(),
      designationId: z.number().int().positive().nullable().optional(),
      shiftId: z.number().int().positive().nullable().optional(),
      reportingManagerId: z.number().int().positive().nullable().optional(),
      employmentType: z.enum(['FULL_TIME', 'PART_TIME', 'CONTRACT', 'INTERN']).optional(),
      alternateEmail: z.string().nullable().optional(),
      dateOfBirth: z.string().nullable().optional(),
      gender: z.string().nullable().optional(),
      address: z.string().nullable().optional(),
      workLocation: z.string().nullable().optional(),
      aadhaar: idNumber(/^\d{12}$/, 'Aadhaar must have 12 digits'),
      pan: idNumber(/^[A-Z]{5}\d{4}[A-Z]$/, 'PAN must look like ABCDE1234F'),
    });

    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }

    const d = parsed.data;
    const before = await getEditableFields(tid, empId);
    await withTransaction(async (conn) => {
      await conn.execute(
        `UPDATE employees
         SET user_id = COALESCE(?, user_id),
             full_name = COALESCE(?, full_name),
             phone = COALESCE(?, phone),
             branch_id = COALESCE(?, branch_id),
             department_id = COALESCE(?, department_id),
             designation_id = COALESCE(?, designation_id),
             shift_id = COALESCE(?, shift_id),
             reporting_manager_id = COALESCE(?, reporting_manager_id),
             employment_type = COALESCE(?, employment_type)
         WHERE tenant_id = ? AND id = ?`,
        [
          d.userId ?? null,
          d.fullName ?? null,
          d.phone ?? null,
          d.branchId ?? null,
          d.departmentId ?? null,
          d.designationId ?? null,
          d.shiftId ?? null,
          d.reportingManagerId ?? null,
          d.employmentType ?? null,
          tid,
          empId,
        ]
      );

      await conn.execute(
        `INSERT INTO employee_profiles
         (employee_id, tenant_id, alternate_email, date_of_birth, gender, address, work_location)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE
           alternate_email = COALESCE(VALUES(alternate_email), alternate_email),
           date_of_birth = COALESCE(VALUES(date_of_birth), date_of_birth),
           gender = COALESCE(VALUES(gender), gender),
           address = COALESCE(VALUES(address), address),
           work_location = COALESCE(VALUES(work_location), work_location)`,
        [
          empId,
          tid,
          d.alternateEmail ?? null,
          d.dateOfBirth ?? null,
          d.gender ?? null,
          d.address ?? null,
          d.workLocation ?? null,
        ]
      );

      await conn.execute(
        `UPDATE employee_profiles
         SET aadhaar_encrypted = COALESCE(?, aadhaar_encrypted),
             pan_encrypted = COALESCE(?, pan_encrypted)
         WHERE tenant_id = ? AND employee_id = ?`,
        [
          d.aadhaar ? encryptValue(Buffer.from(d.aadhaar)) : null,
          d.pan ? encryptValue(Buffer.from(d.pan)) : null,
          tid,
          empId,
        ]
      );
    });

    const changes = changedFields(before, await getEditableFields(tid, empId));
    await recordAudit({
      tenantId: tid,
      userId: req.user!.id,
      moduleCode: 'employee',
      action: 'EMPLOYEE_UPDATE',
      entityType: 'employees',
      entityId: empId,
      oldValues: changes.oldValues,
      newValues: {
        ...changes.newValues,
        // The numbers themselves never go into a log.
        ...(d.aadhaar ? { aadhaar: 'changed' } : {}),
        ...(d.pan ? { pan: 'changed' } : {}),
      },
      req,
    });

    res.json({ ok: true });
  }
);

router.post(
  '/:id/status',
  employeeModule,
  requirePermission('employee.manage'),
  requireInScope,
  async (req: AuthenticatedRequest, res: Response) => {
    const tid = req.tenant!.tenantId;
    const empId = Number(req.params.id);
    const schema = z.object({
      newStatus: z.enum(['ACTIVE', 'PROBATION', 'NOTICE_PERIOD', 'RESIGNED', 'TERMINATED']),
      reason: z.string().min(2),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'newStatus and reason are required' });
      return;
    }

    const existing = await queryRows<RowDataPacket[]>(
      `SELECT employment_status FROM employees WHERE tenant_id = ? AND id = ?`,
      [tid, empId]
    );
    if (existing.length === 0) {
      res.status(404).json({ error: 'Employee not found' });
      return;
    }

    const prevStatus = String(existing[0].employment_status);
    await withTransaction(async (conn) => {
      await conn.execute(
        `UPDATE employees SET employment_status = ? WHERE tenant_id = ? AND id = ?`,
        [parsed.data.newStatus, tid, empId]
      );
      await conn.execute(
        `INSERT INTO employee_status_history
         (tenant_id, employee_id, previous_status, new_status, reason, changed_by)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [tid, empId, prevStatus, parsed.data.newStatus, parsed.data.reason, req.user!.id]
      );
    });

    await recordAudit({
      tenantId: tid,
      userId: req.user!.id,
      moduleCode: 'employee',
      action: 'EMPLOYEE_STATUS_CHANGE',
      entityType: 'employees',
      entityId: empId,
      oldValues: { employment_status: prevStatus },
      newValues: parsed.data,
      req,
    });

    res.json({ ok: true });
  }
);

function requireSelfOrManage(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  const empId = Number(req.params.id);
  const isSelf = Boolean(req.tenant?.employeeId && req.tenant.employeeId === empId);
  const canManage = req.tenant?.permissions.includes('employee.manage') || req.tenant?.roleName === 'Admin';
  if (!isSelf && !canManage) {
    res.status(403).json({ error: 'You do not have permission to modify this employee' });
    return;
  }
  next();
}

router.post(
  '/:id/documents',
  employeeModule,
  requireSelfOrManage,
  requireInScope,
  upload.single('file'),
  enforceStorageLimit,
  async (req: AuthenticatedRequest, res: Response) => {
    const tid = req.tenant!.tenantId;
    const empId = Number(req.params.id);
    if (!req.file) {
      res.status(400).json({ error: 'File is required' });
      return;
    }

    const documentType = String(req.body.documentType || 'KYC');
    const documentName = String(req.body.documentName || req.file.originalname);

    const result = await execSql(
      `INSERT INTO employee_documents
       (tenant_id, employee_id, document_type, document_name, file_path, file_type, file_size, uploaded_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        tid,
        empId,
        documentType,
        documentName,
        `/uploads/${req.file.filename}`,
        req.file.mimetype,
        req.file.size,
        req.user!.id,
      ]
    );

    const docBuf = req.file ? await fs.readFile(req.file.path).catch(() => null) : null;
    if (docBuf && req.file) {
      await saveFileToDb(req.file.filename, req.file.mimetype, docBuf);
    }
    res.status(201).json({ id: result.insertId });
  }
);

router.delete(
  '/:id/documents/:docId',
  employeeModule,
  requireSelfOrManage,
  requireInScope,
  async (req: AuthenticatedRequest, res: Response) => {
    const tid = req.tenant!.tenantId;
    const empId = Number(req.params.id);
    const docId = Number(req.params.docId);
    const [doc] = await queryRows<RowDataPacket[]>(
      `SELECT id, file_path FROM employee_documents WHERE tenant_id = ? AND employee_id = ? AND id = ?`,
      [tid, empId, docId]
    );
    if (!doc) {
      res.status(404).json({ error: 'Document not found' });
      return;
    }
    await execSql(
      `DELETE FROM employee_documents WHERE tenant_id = ? AND employee_id = ? AND id = ?`,
      [tid, empId, docId]
    );
    if (doc.file_path) {
      await fs.rm(path.join(env.uploadDir, path.basename(String(doc.file_path))), { force: true }).catch(() => {});
    }
    res.json({ ok: true });
  }
);

router.patch(
  '/:id/documents/:docId/verify',
  employeeModule,
  requirePermission('employee.documents.verify'),
  requireInScope,
  async (req: AuthenticatedRequest, res: Response) => {
    const tid = req.tenant!.tenantId;
    const empId = Number(req.params.id);
    const docId = Number(req.params.docId);
    const status = String(req.body?.verificationStatus);

    if (!['VERIFIED', 'REJECTED', 'PENDING'].includes(status)) {
      res.status(400).json({ error: 'Invalid verificationStatus' });
      return;
    }

    await execSql(
      `UPDATE employee_documents
       SET verification_status = ?, verified_by = ?
       WHERE tenant_id = ? AND employee_id = ? AND id = ?`,
      [status, req.user!.id, tid, empId, docId]
    );
    if (status !== 'PENDING') {
      const [doc] = await queryRows<RowDataPacket[]>(
        `SELECT document_name FROM employee_documents
         WHERE tenant_id = ? AND employee_id = ? AND id = ?`,
        [tid, empId, docId]
      );
      const isGood = status === 'VERIFIED';
      await notify(tid, loginOf(tid, empId), {
        title: isGood ? 'Document verified' : 'Document rejected',
        message: isGood
          ? 'Your document "{name}" was checked.'
          : 'Your document "{name}" was not accepted. Please give a new one.',
        values: { name: doc?.document_name ?? '' },
        type: isGood ? 'SUCCESS' : 'WARNING',
        about: 'document',
        aboutId: docId,
      });
    }

    res.json({ ok: true });
  }
);

router.post(
  '/:id/emergency-contacts',
  requirePermission('employee.manage'),
  requireInScope,
  async (req: AuthenticatedRequest, res: Response) => {
    const tid = req.tenant!.tenantId;
    const empId = Number(req.params.id);
    const schema = z.object({
      contactName: z.string().min(1).max(100),
      relationship: z.string().min(1).max(50),
      phone: z.string().min(5).max(20),
      alternatePhone: z.string().max(20).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    const d = parsed.data;
    const result = await execSql(
      `INSERT INTO employee_emergency_contacts
       (tenant_id, employee_id, contact_name, relationship, phone, alternate_phone)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [tid, empId, d.contactName, d.relationship, d.phone, d.alternatePhone ?? null]
    );
    const docBuf = req.file ? await fs.readFile(req.file.path).catch(() => null) : null;
    if (docBuf && req.file) {
      await saveFileToDb(req.file.filename, req.file.mimetype, docBuf);
    }
    res.status(201).json({ id: result.insertId });
  }
);

router.delete(
  '/:id/documents/:docId',
  employeeModule,
  requireSelfOrManage,
  requireInScope,
  async (req: AuthenticatedRequest, res: Response) => {
    const tid = req.tenant!.tenantId;
    const empId = Number(req.params.id);
    const docId = Number(req.params.docId);
    const [doc] = await queryRows<RowDataPacket[]>(
      `SELECT id, file_path FROM employee_documents WHERE tenant_id = ? AND employee_id = ? AND id = ?`,
      [tid, empId, docId]
    );
    if (!doc) {
      res.status(404).json({ error: 'Document not found' });
      return;
    }
    await execSql(
      `DELETE FROM employee_documents WHERE tenant_id = ? AND employee_id = ? AND id = ?`,
      [tid, empId, docId]
    );
    if (doc.file_path) {
      await fs.rm(path.join(env.uploadDir, path.basename(String(doc.file_path))), { force: true }).catch(() => {});
    }
    res.json({ ok: true });
  }
);

router.delete(
  '/:id/emergency-contacts/:contactId',
  requirePermission('employee.manage'),
  requireInScope,
  async (req: AuthenticatedRequest, res: Response) => {
    await execSql(
      `DELETE FROM employee_emergency_contacts WHERE tenant_id = ? AND employee_id = ? AND id = ?`,
      [req.tenant!.tenantId, Number(req.params.id), Number(req.params.contactId)]
    );
    res.json({ ok: true });
  }
);

router.post(
  '/:id/photo',
  requireSelfOrManage,
  requireInScope,
  upload.single('file'),
  enforceStorageLimit,
  async (req: AuthenticatedRequest, res: Response) => {
    if (!req.file) {
      res.status(400).json({ error: 'Choose a photo' });
      return;
    }
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(req.file.mimetype)) {
      await fs.unlink(req.file.path);
      res.status(400).json({ error: 'Use a JPG, PNG or WebP photo' });
      return;
    }

    // Phone photos are several MB and can hold the place where they were taken. This drops both.
    const fileName = `${crypto.randomUUID()}.webp`;
    const outPath = path.join(env.uploadDir, fileName);
    const saved = await sharp(req.file.path)
      .rotate()
      .resize(600, 600, { fit: 'inside', withoutEnlargement: true })
      .webp()
      .toFile(outPath)
      .catch(() => null);
    await fs.unlink(req.file.path);
    if (!saved) {
      res.status(400).json({ error: 'This photo could not be read' });
      return;
    }
    await saveFileToDb(fileName, 'image/webp', await fs.readFile(outPath));

    const tid = req.tenant!.tenantId;
    const empId = Number(req.params.id);
    const [old] = await queryRows<RowDataPacket[]>(
      `SELECT profile_photo FROM employee_profiles WHERE tenant_id = ? AND employee_id = ?`,
      [tid, empId]
    );
    const photo = `/uploads/${fileName}`;
    await execSql(
      `INSERT INTO employee_profiles (employee_id, tenant_id, profile_photo, profile_photo_size)
       VALUES (?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE
         profile_photo = VALUES(profile_photo),
         profile_photo_size = VALUES(profile_photo_size)`,
      [empId, tid, photo, saved.size]
    );
    if (old?.profile_photo) {
      await fs.rm(path.join(env.uploadDir, path.basename(old.profile_photo)), { force: true });
    }
    res.status(201).json({ profile_photo: signedFileUrl(photo) });
  }
);

/** Full ID numbers. Each view goes into the audit log. */
router.get(
  '/:id/identity',
  requirePermission('employee.manage'),
  requireInScope,
  async (req: AuthenticatedRequest, res: Response) => {
    const tid = req.tenant!.tenantId;
    const empId = Number(req.params.id);
    const [row] = await queryRows<RowDataPacket[]>(
      `SELECT aadhaar_encrypted, pan_encrypted FROM employee_profiles
       WHERE tenant_id = ? AND employee_id = ?`,
      [tid, empId]
    );
    await recordAudit({
      tenantId: tid,
      userId: req.user!.id,
      moduleCode: 'employee',
      action: 'EMPLOYEE_ID_VIEW',
      entityType: 'employees',
      entityId: empId,
      req,
    });
    const show = (value?: Buffer | null) => (value ? decryptValue(value).toString() : null);
    res.set('Cache-Control', 'no-store');
    res.json({ aadhaar: show(row?.aadhaar_encrypted), pan: show(row?.pan_encrypted) });
  }
);

export default router;
