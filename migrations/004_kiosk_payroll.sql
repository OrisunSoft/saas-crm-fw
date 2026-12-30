-- Kiosk, business settings and payroll. Run once on databases made before 23 December 2026.
-- Shown on payslips and in the client's own workspace. No row = nothing filled in yet.
CREATE TABLE business_settings (
  tenant_id BIGINT UNSIGNED PRIMARY KEY,
  legal_name VARCHAR(200),
  address VARCHAR(500),
  phone VARCHAR(20),
  email VARCHAR(190),
  website VARCHAR(190),
  gstin VARCHAR(15),
  pan VARCHAR(10),
  tan VARCHAR(10),
  pf_code VARCHAR(30),
  esi_code VARCHAR(30),
  logo_path VARCHAR(500),
  logo_size INT UNSIGNED,
  -- Salary cuts for coming late and leaving early
  late_rule ENUM('NONE','BY_MINUTE','HALF_DAY') NOT NULL DEFAULT 'NONE',
  late_after_minutes SMALLINT UNSIGNED NOT NULL DEFAULT 15,
  early_rule ENUM('NONE','BY_MINUTE','HALF_DAY') NOT NULL DEFAULT 'NONE',
  early_after_minutes SMALLINT UNSIGNED NOT NULL DEFAULT 15,
  -- Statutory deductions. A wage limit of 0 means no limit.
  pf_percent DECIMAL(5,2) NOT NULL DEFAULT 0,
  pf_wage_limit DECIMAL(10,2) NOT NULL DEFAULT 25000,
  esi_percent DECIMAL(5,2) NOT NULL DEFAULT 0,
  esi_wage_limit DECIMAL(10,2) NOT NULL DEFAULT 21000,
  professional_tax DECIMAL(8,2) NOT NULL DEFAULT 0,
  professional_tax_from DECIMAL(10,2) NOT NULL DEFAULT 0,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  FOREIGN KEY (tenant_id) REFERENCES tenants(id)
);

-- Monthly salary parts of one employee
CREATE TABLE salaries (
  employee_id BIGINT UNSIGNED PRIMARY KEY,
  tenant_id BIGINT UNSIGNED NOT NULL,
  basic DECIMAL(12,2) NOT NULL,
  hra DECIMAL(12,2) NOT NULL DEFAULT 0,
  allowance DECIMAL(12,2) NOT NULL DEFAULT 0,
  income_tax DECIMAL(12,2) NOT NULL DEFAULT 0,   -- TDS per month
  professional_tax DECIMAL(8,2),                 -- NULL uses the business rule
  uan VARCHAR(12),                               -- PF account number
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CHECK (basic >= 0 AND hra >= 0 AND allowance >= 0 AND income_tax >= 0),
  FOREIGN KEY (tenant_id, employee_id) REFERENCES employees(tenant_id, id)
);

-- Money paid before salary day. Payroll takes it back month by month.
CREATE TABLE salary_advances (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  tenant_id BIGINT UNSIGNED NOT NULL,
  employee_id BIGINT UNSIGNED NOT NULL,
  amount DECIMAL(12,2) NOT NULL,
  monthly_deduction DECIMAL(12,2) NOT NULL,
  given_on DATE NOT NULL,
  note VARCHAR(255),
  created_by BIGINT UNSIGNED NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  CHECK (amount > 0 AND monthly_deduction > 0),
  FOREIGN KEY (tenant_id, employee_id) REFERENCES employees(tenant_id, id),
  FOREIGN KEY (tenant_id, created_by) REFERENCES memberships(tenant_id, user_id)
);

-- One-time extra pay (bonus) or cut (fine) in one month. A cut is negative.
CREATE TABLE salary_extras (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  tenant_id BIGINT UNSIGNED NOT NULL,
  employee_id BIGINT UNSIGNED NOT NULL,
  pay_month DATE NOT NULL,                       -- first day of the month
  label VARCHAR(100) NOT NULL,
  amount DECIMAL(12,2) NOT NULL,
  INDEX (tenant_id, pay_month),
  FOREIGN KEY (tenant_id, employee_id) REFERENCES employees(tenant_id, id)
);

-- A row here means the month is closed. An open month is worked out fresh each time.
CREATE TABLE payroll_runs (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  tenant_id BIGINT UNSIGNED NOT NULL,
  pay_month DATE NOT NULL,                       -- first day of the month
  closed_by BIGINT UNSIGNED NOT NULL,
  closed_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY (tenant_id, pay_month),
  FOREIGN KEY (tenant_id, closed_by) REFERENCES memberships(tenant_id, user_id)
);

CREATE TABLE payslips (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  tenant_id BIGINT UNSIGNED NOT NULL,
  run_id BIGINT UNSIGNED NOT NULL,
  employee_id BIGINT UNSIGNED NOT NULL,
  net_pay DECIMAL(12,2) NOT NULL,
  details JSON NOT NULL,                         -- the whole payslip as it was on closing day
  UNIQUE KEY (run_id, employee_id),
  INDEX (tenant_id, employee_id),
  FOREIGN KEY (run_id) REFERENCES payroll_runs(id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, employee_id) REFERENCES employees(tenant_id, id)
);

CREATE TABLE advance_repayments (
  advance_id BIGINT UNSIGNED NOT NULL,
  payslip_id BIGINT UNSIGNED NOT NULL,
  amount DECIMAL(12,2) NOT NULL,
  PRIMARY KEY (advance_id, payslip_id),
  FOREIGN KEY (advance_id) REFERENCES salary_advances(id),
  FOREIGN KEY (payslip_id) REFERENCES payslips(id) ON DELETE CASCADE
);

INSERT INTO permissions (code, module_code) VALUES
  ('attendance.kiosk','attendance'),
  ('payroll.manage','employee'),
  ('settings.manage','core');

-- Clients from before this version get the two roles that new clients start with.
INSERT IGNORE INTO roles (tenant_id, role_name, description)
SELECT id, 'Manager', 'Manages staff and approvals' FROM tenants;
INSERT IGNORE INTO roles (tenant_id, role_name, description)
SELECT id, 'Kiosk', 'A tablet at the door for face check-in, and nothing else' FROM tenants;
INSERT IGNORE INTO role_permissions (role_id, permission_code)
SELECT id, 'attendance.kiosk' FROM roles WHERE role_name = 'Kiosk';
-- Only a Manager role that was just made is still empty.
INSERT INTO role_permissions (role_id, permission_code)
SELECT r.id, p.code FROM roles r
JOIN permissions p ON p.code IN (
  'people.view', 'people.manage', 'attendance.punch', 'attendance.view', 'attendance.approve',
  'leave.apply', 'leave.approve', 'employee.view', 'employee.manage', 'employee.documents.verify',
  'crm.view', 'crm.manage', 'crm.billing')
WHERE r.role_name = 'Manager'
  AND NOT EXISTS (SELECT 1 FROM (SELECT role_id FROM role_permissions) x WHERE x.role_id = r.id);

-- Owners get every new permission. Roles named Manager may register faces and run the kiosk.
INSERT IGNORE INTO role_permissions (role_id, permission_code)
SELECT r.id, p.code FROM roles r
JOIN permissions p ON p.code IN ('attendance.kiosk', 'payroll.manage', 'settings.manage')
WHERE r.is_system = TRUE;

INSERT IGNORE INTO role_permissions (role_id, permission_code)
SELECT r.id, p.code FROM roles r
JOIN permissions p ON p.code IN ('attendance.kiosk', 'attendance.face.enroll')
WHERE r.role_name = 'Manager';

-- The punch log shows the newest punches of a client first.
ALTER TABLE attendance_punches ADD INDEX (tenant_id, punched_at);

-- Names and dates are kept apart from the text, so that notifications can be translated.
ALTER TABLE notifications
  ADD COLUMN message_values JSON AFTER message,
  ADD INDEX (tenant_id, reference_type, reference_id);
