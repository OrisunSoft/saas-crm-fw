import { PoolConnection, ResultSetHeader, RowDataPacket } from 'mysql2/promise';

const MANAGER_PERMISSIONS = [
  'people.view', 'people.manage',
  'attendance.punch', 'attendance.view', 'attendance.approve',
  'attendance.face.enroll', 'attendance.kiosk',
  'leave.apply', 'leave.approve',
  'employee.view', 'employee.manage', 'employee.documents.verify',
  'crm.view', 'crm.manage', 'crm.billing',
  'chat.use',
];

/** Roles every new client starts with. The owner gets Admin and can change the rest. */
const DEFAULT_ROLES = [
  { name: 'Manager', description: 'Manages staff and approvals', permissions: MANAGER_PERMISSIONS },
  {
    name: 'Employee',
    description: 'Own attendance, leave, payslips, and chat',
    permissions: ['attendance.punch', 'attendance.view', 'leave.apply', 'chat.use'],
  },
  { name: 'Sales', description: 'Works on CRM records', permissions: ['crm.view', 'crm.manage'] },
  {
    name: 'Kiosk',
    description: 'A tablet at the door for face check-in, and nothing else',
    permissions: ['attendance.kiosk'],
  },
];

export interface NewTenant {
  businessName: string;
  slug: string;
  status: 'TRIAL' | 'ACTIVE';
  timezone: string;
  maxUsers: number;
  maxManagers: number;
  storageLimitMb: number;
}

/** Gives back the id of each role by its name. */
export async function addDefaultRoles(conn: PoolConnection, tenantId: number) {
  const ids: Record<string, number> = {};
  for (const role of DEFAULT_ROLES) {
    const [added] = await conn.query<ResultSetHeader>(
      `INSERT INTO roles (tenant_id, role_name, description) VALUES (?, ?, ?)`,
      [tenantId, role.name, role.description]
    );
    ids[role.name] = added.insertId;
    await conn.query(`INSERT INTO role_permissions (role_id, permission_code) VALUES ?`, [
      role.permissions.map((code) => [added.insertId, code]),
    ]);
  }
  return ids;
}

/** Gives one manager a role of their own with these permissions. Gives back the id of the role. */
export async function setOwnRole(
  conn: PoolConnection,
  tenantId: number,
  userId: number,
  permissions: string[]
): Promise<number> {
  const [[own]] = await conn.query<RowDataPacket[]>(
    `SELECT id FROM roles WHERE tenant_id = ? AND user_id = ?`,
    [tenantId, userId]
  );
  let roleId = Number(own?.id);
  if (own) {
    await conn.query(`DELETE FROM role_permissions WHERE role_id = ?`, [roleId]);
  } else {
    // The number keeps two managers with the same name apart.
    const [added] = await conn.query<ResultSetHeader>(
      `INSERT INTO roles (tenant_id, user_id, role_name, description)
       SELECT ?, id, CONCAT('Manager: ', LEFT(full_name, 60), ' #', id), 'Features of one manager'
       FROM users WHERE id = ?`,
      [tenantId, userId]
    );
    roleId = added.insertId;
  }
  await conn.query(`INSERT INTO role_permissions (role_id, permission_code) VALUES ?`, [
    [...new Set(permissions)].map((code) => [roleId, code]),
  ]);
  return roleId;
}

/** Adds a client with its first roles and leave types. Gives back its id and each role's id. */
export async function createTenant(conn: PoolConnection, data: NewTenant, adminId: number) {
  const insert = async (sql: string, values: unknown[]) =>
    (await conn.query<ResultSetHeader>(sql, values))[0].insertId;

  const tenantId = await insert(
    `INSERT INTO tenants
     (business_name, slug, status, timezone, max_users, max_managers, storage_limit_mb)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [
      data.businessName, data.slug, data.status, data.timezone,
      data.maxUsers, data.maxManagers, data.storageLimitMb,
    ]
  );
  await conn.query(
    `INSERT INTO tenant_modules (tenant_id, module_code, is_enabled, assigned_by)
     VALUES (?, 'core', TRUE, ?)`,
    [tenantId, adminId]
  );

  const roles: Record<string, number> = {};
  roles.Admin = await insert(
    `INSERT INTO roles (tenant_id, role_name, description, is_system)
     VALUES (?, 'Admin', 'Full workspace administrator', TRUE)`,
    [tenantId]
  );
  await conn.query(
    `INSERT INTO role_permissions (role_id, permission_code) SELECT ?, code FROM permissions`,
    [roles.Admin]
  );
  Object.assign(roles, await addDefaultRoles(conn, tenantId));

  await conn.query(
    `INSERT INTO leave_types (tenant_id, leave_name, annual_quota, is_paid)
     VALUES (?, 'Casual Leave', 12, TRUE), (?, 'Sick Leave', 8, TRUE), (?, 'Unpaid Leave', 0, FALSE)`,
    [tenantId, tenantId, tenantId]
  );
  return { tenantId, roles };
}
