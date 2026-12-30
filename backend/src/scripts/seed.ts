import { addDefaultRoles } from '../utils/tenants.js';
import bcrypt from 'bcryptjs';
import { ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import { pool, withTransaction } from '../config/db.js';
import { env } from '../config/env.js';

async function seed() {
  // The demo passwords are public, so a real server gets only its own Super Admin.
  const adminEmail = env.isProduction
    ? (process.env.ADMIN_EMAIL ?? '').toLowerCase()
    : 'superadmin@nexusops.in';
  const adminPassword = env.isProduction ? process.env.ADMIN_PASSWORD ?? '' : 'SuperAdmin@123';
  if (!adminEmail || adminPassword.length < 12) {
    throw new Error('Set ADMIN_EMAIL, and ADMIN_PASSWORD with 12 characters or more');
  }
  console.log('Seeding...');

  await withTransaction(async (conn) => {
    // 1. Platform Super Admin
    const [existingSuper] = await conn.query<RowDataPacket[]>(
      `SELECT id FROM users WHERE email = ?`,
      [adminEmail]
    );
    let superAdminId: number;
    if (existingSuper.length === 0) {
      const hash = await bcrypt.hash(adminPassword, 10);
      const [uRes] = await conn.execute<ResultSetHeader>(
        `INSERT INTO users (full_name, email, password_hash, phone, is_platform_admin)
         VALUES (?, ?, ?, ?, TRUE)`,
        ['Platform Super Admin', adminEmail, hash, '+91-9800000001']
      );
      superAdminId = uRes.insertId;
    } else {
      superAdminId = Number(existingSuper[0].id);
    }

    if (env.isProduction) {
      console.log('Super Admin is ready.');
      return;
    }

    // 2. Demo Tenant ("Acme Precision Pvt Ltd")
    const [existingTenant] = await conn.query<RowDataPacket[]>(
      `SELECT id FROM tenants WHERE slug = 'acme-precision'`
    );
    if (existingTenant.length > 0) {
      console.log('Demo tenant already exists. Skipping duplicate seed.');
      return;
    }

    const [tRes] = await conn.execute<ResultSetHeader>(
      `INSERT INTO tenants (business_name, slug, status, timezone, max_users)
       VALUES ('Acme Precision Pvt Ltd', 'acme-precision', 'ACTIVE', 'Asia/Kolkata', 50)`
    );
    const tenantId = tRes.insertId;

    // Enable all 4 modules
    for (const code of ['core', 'attendance', 'employee', 'crm']) {
      await conn.execute(
        `INSERT INTO tenant_modules (tenant_id, module_code, is_enabled, assigned_by)
         VALUES (?, ?, TRUE, ?)`,
        [tenantId, code, superAdminId]
      );
    }

    // Roles
    const [adminRoleRes] = await conn.execute<ResultSetHeader>(
      `INSERT INTO roles (tenant_id, role_name, description, is_system)
       VALUES (?, 'Owner / Admin', 'Full access across all modules', TRUE)`,
      [tenantId]
    );
    const adminRoleId = adminRoleRes.insertId;
    await conn.execute(
      `INSERT INTO role_permissions (role_id, permission_code) SELECT ?, code FROM permissions`,
      [adminRoleId]
    );

    const { Employee: empRoleId } = await addDefaultRoles(conn, tenantId);

    // Demo Owner User
    const ownerHash = await bcrypt.hash('Demo@1234', 10);
    const [ownerRes] = await conn.execute<ResultSetHeader>(
      `INSERT INTO users (full_name, email, password_hash, phone, is_platform_admin)
       VALUES ('Rajesh Sharma', 'owner@acmeprecision.in', ?, '+91-9820012345', FALSE)`,
      [ownerHash]
    );
    const ownerId = ownerRes.insertId;

    await conn.execute(
      `INSERT INTO memberships (tenant_id, user_id, role_id, data_scope, account_status)
       VALUES (?, ?, ?, 'ALL', 'ACTIVE')`,
      [tenantId, ownerId, adminRoleId]
    );

    // Branches, Departments, Designations, Shifts
    const [bRes] = await conn.execute<ResultSetHeader>(
      `INSERT INTO branches (tenant_id, branch_name, address)
       VALUES (?, 'Pune HQ & Plant', 'MIDC Bhosari, Pune, Maharashtra 411026')`,
      [tenantId]
    );
    const branchId = bRes.insertId;

    const [dRes] = await conn.execute<ResultSetHeader>(
      `INSERT INTO departments (tenant_id, department_name, department_code, description)
       VALUES (?, 'Operations & Sales', 'OPS', 'Core operations and B2B sales')`,
      [tenantId]
    );
    const deptId = dRes.insertId;

    const [desRes] = await conn.execute<ResultSetHeader>(
      `INSERT INTO designations (tenant_id, department_id, designation_name)
       VALUES (?, ?, 'Managing Director')`,
      [tenantId, deptId]
    );
    const desId = desRes.insertId;

    const [shiftRes] = await conn.execute<ResultSetHeader>(
      `INSERT INTO shifts (tenant_id, shift_name, start_time, end_time, grace_minutes, half_day_minutes, full_day_minutes, weekly_offs)
       VALUES (?, 'General Day Shift', '09:30:00', '18:30:00', 15, 240, 480, 'SUN')`,
      [tenantId]
    );
    const shiftId = shiftRes.insertId;

    // Owner Employee Record
    const [empRes] = await conn.execute<ResultSetHeader>(
      `INSERT INTO employees
       (tenant_id, user_id, employee_code, full_name, phone, branch_id, department_id, designation_id, shift_id, joining_date, employment_type, employment_status)
       VALUES (?, ?, 'EMP-001', 'Rajesh Sharma', '+91-9820012345', ?, ?, ?, ?, '2024-01-15', 'FULL_TIME', 'ACTIVE')`,
      [tenantId, ownerId, branchId, deptId, desId, shiftId]
    );
    const empId = empRes.insertId;

    await conn.execute(
      `INSERT INTO employee_attendance_settings
       (employee_id, tenant_id, allow_web, allow_gps, allow_face, allow_biometric, require_geofence)
       VALUES (?, ?, TRUE, TRUE, TRUE, TRUE, FALSE)`,
      [empId, tenantId]
    );

    // Geofence & eSSL Device
    await conn.execute(
      `INSERT INTO geofences (tenant_id, branch_id, fence_name, latitude, longitude, radius_meters)
       VALUES (?, ?, 'Pune HQ Gate', 18.6298000, 73.8422000, 200)`,
      [tenantId, branchId]
    );

    await conn.execute(
      `INSERT INTO biometric_devices (tenant_id, branch_id, serial_number, device_name, model, direction)
       VALUES (?, ?, 'ESSL-PUNE-001', 'Main Gate Biometric', 'eSSL X990', 'BOTH')`,
      [tenantId, branchId]
    );

    // Leave Types
    await conn.execute(
      `INSERT INTO leave_types (tenant_id, leave_name, annual_quota, is_paid)
       VALUES (?, 'Casual Leave', 12.0, TRUE), (?, 'Sick Leave', 8.0, TRUE)`,
      [tenantId, tenantId]
    );

    // Sample CRM Lead & Service
    await conn.execute(
      `INSERT INTO crm_leads (tenant_id, company_name, contact_person, email, phone, source, estimated_value, status, priority, assigned_to)
       VALUES (?, 'Bharat Auto Components', 'Vikram Mehta', 'vikram@bharatauto.in', '+91-9811122334', 'Referral', 450000, 'PROPOSAL_SENT', 'HIGH', ?)`,
      [tenantId, ownerId]
    );

    await conn.execute(
      `INSERT INTO crm_services (tenant_id, service_name, category, base_price, billing_type)
       VALUES (?, 'Annual Maintenance Contract', 'Support', 120000, 'YEARLY')`,
      [tenantId]
    );

    await conn.execute(
      `INSERT INTO notifications (tenant_id, user_id, title, message, notification_type)
       VALUES (?, ?, 'Welcome to NexusOps', 'Your Acme Precision workspace is ready with Attendance, Employee, and CRM modules.', 'SUCCESS')`,
      [tenantId, ownerId]
    );

    // 3. Second Demo Business ("Kiran Logistics & Services") — Core + Attendance + CRM (no Employee module)
    const [existingTenant2] = await conn.query<RowDataPacket[]>(
      `SELECT id FROM tenants WHERE slug = 'kiran-logistics'`
    );
    if (existingTenant2.length === 0) {
      const [t2Res] = await conn.execute<ResultSetHeader>(
        `INSERT INTO tenants (business_name, slug, status, timezone, max_users)
         VALUES ('Kiran Logistics & Services', 'kiran-logistics', 'ACTIVE', 'Asia/Kolkata', 30)`
      );
      const t2Id = t2Res.insertId;

      for (const code of ['core', 'attendance', 'crm']) {
        await conn.execute(
          `INSERT INTO tenant_modules (tenant_id, module_code, is_enabled, assigned_by)
           VALUES (?, ?, TRUE, ?)`,
          [t2Id, code, superAdminId]
        );
      }
      await conn.execute(
        `INSERT INTO tenant_modules (tenant_id, module_code, is_enabled, assigned_by)
         VALUES (?, 'employee', FALSE, ?)`,
        [t2Id, superAdminId]
      );

      const [r2Res] = await conn.execute<ResultSetHeader>(
        `INSERT INTO roles (tenant_id, role_name, description, is_system)
         VALUES (?, 'Owner / Admin', 'Full access to enabled modules', TRUE)`,
        [t2Id]
      );
      const r2Id = r2Res.insertId;
      await conn.execute(
        `INSERT INTO role_permissions (role_id, permission_code) SELECT ?, code FROM permissions`,
        [r2Id]
      );

      // Link the owner to the second business for workspace switching
      await conn.execute(
        `INSERT INTO memberships (tenant_id, user_id, role_id, data_scope, account_status)
         VALUES (?, ?, ?, 'ALL', 'ACTIVE')`,
        [t2Id, ownerId, r2Id]
      );

      const [b2Res] = await conn.execute<ResultSetHeader>(
        `INSERT INTO branches (tenant_id, branch_name, address)
         VALUES (?, 'Mumbai Hub', 'Andheri East, Mumbai 400069')`,
        [t2Id]
      );
      const b2Id = b2Res.insertId;

      const [s2Res] = await conn.execute<ResultSetHeader>(
        `INSERT INTO shifts (tenant_id, shift_name, start_time, end_time, grace_minutes, half_day_minutes, full_day_minutes, weekly_offs)
         VALUES (?, 'Night Dispatch Shift', '21:00:00', '06:00:00', 15, 240, 480, 'SUN')`,
        [t2Id]
      );
      const s2Id = s2Res.insertId;

      const [emp2Res] = await conn.execute<ResultSetHeader>(
        `INSERT INTO employees
         (tenant_id, user_id, employee_code, full_name, phone, branch_id, shift_id, joining_date, employment_type, employment_status)
         VALUES (?, ?, 'KL-001', 'Rajesh Sharma', '+91-9820012345', ?, ?, '2025-02-01', 'FULL_TIME', 'ACTIVE')`,
        [t2Id, ownerId, b2Id, s2Id]
      );
      await conn.execute(
        `INSERT INTO employee_attendance_settings
         (employee_id, tenant_id, allow_web, allow_gps, allow_face, allow_biometric, require_geofence)
         VALUES (?, ?, TRUE, TRUE, FALSE, TRUE, FALSE)`,
        [emp2Res.insertId, t2Id]
      );

      await conn.execute(
        `INSERT INTO crm_leads (tenant_id, company_name, contact_person, email, phone, source, estimated_value, status, priority, assigned_to)
         VALUES (?, 'Western Freight Corp', 'Sneha Patel', 'sneha@westernfreight.in', '+91-9833011223', 'Cold Call', 780000, 'NEGOTIATION', 'HIGH', ?)`,
        [t2Id, ownerId]
      );
    }

    console.log('Seed complete!');
    console.log('Businesses: 1) Acme Precision Pvt Ltd (all modules), 2) Kiran Logistics & Services (core, attendance, crm)');
    console.log('Super Admin: superadmin@nexusops.in / SuperAdmin@123');
    console.log('Demo Owner:  owner@acmeprecision.in / Demo@1234');
  });

  await pool.end();
}

seed().catch((err) => {
  console.error('Seed failed:', err);
  process.exit(1);
});
