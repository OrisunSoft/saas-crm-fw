import { Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import { RowDataPacket } from 'mysql2/promise';
import { env } from '../config/env.js';
import { queryRows } from '../config/db.js';
import { AuthenticatedRequest, AuthJwtPayload, DataScope } from '../types/auth.js';
import { signedFileUrl } from '../utils/files.js';

export function signAccessToken(payload: AuthJwtPayload): string {
  return jwt.sign(payload, env.jwt.accessSecret, {
    expiresIn: env.jwt.accessExpiresIn as jwt.SignOptions['expiresIn'],
  });
}

/** Everything a request needs to know about a login in one workspace, in one trip to the database. */
export async function loadTenantContext(userId: number, tenantId: number) {
  const [m] = await queryRows<RowDataPacket[]>(
    `SELECT t.id AS tenant_id, t.business_name, t.slug, t.status AS tenant_status, t.timezone,
            m.role_id, m.data_scope, r.is_system, b.logo_path,
            IF(r.user_id IS NULL, r.role_name, 'Manager') AS role_name,
            e.id AS employee_id, e.branch_id, e.department_id,
            (SELECT JSON_ARRAYAGG(p.permission_code) FROM role_permissions p
             WHERE p.role_id = m.role_id) AS permissions,
            (SELECT JSON_ARRAYAGG(x.module_code) FROM tenant_modules x
             WHERE x.tenant_id = t.id AND x.is_enabled = TRUE
               AND (x.expires_at IS NULL OR x.expires_at > UTC_TIMESTAMP())) AS modules
     FROM memberships m
     JOIN tenants t ON t.id = m.tenant_id
     JOIN roles r ON r.tenant_id = m.tenant_id AND r.id = m.role_id
     JOIN users u ON u.id = m.user_id AND u.is_platform_admin = FALSE
     LEFT JOIN business_settings b ON b.tenant_id = t.id
     LEFT JOIN employees e ON e.tenant_id = m.tenant_id AND e.user_id = m.user_id
     WHERE m.user_id = ? AND m.tenant_id = ? AND m.account_status = 'ACTIVE'`,
    [userId, tenantId]
  );
  if (!m) return null;

  return {
    tenantId: Number(m.tenant_id),
    tenantName: String(m.business_name),
    tenantSlug: String(m.slug),
    tenantStatus: m.tenant_status as 'TRIAL' | 'ACTIVE' | 'SUSPENDED' | 'CLOSED',
    logoUrl: signedFileUrl(m.logo_path),
    timezone: String(m.timezone || 'Asia/Kolkata'),
    roleId: Number(m.role_id),
    roleName: String(m.role_name),
    isOwner: Boolean(m.is_system),
    dataScope: m.data_scope as DataScope,
    permissions: (m.permissions ?? []) as string[],
    enabledModules: (m.modules ?? []) as string[],
    employeeId: m.employee_id as number | null,
    branchId: m.branch_id as number | null,
    departmentId: m.department_id as number | null,
  };
}

export async function requireAuth(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }

  const token = authHeader.slice(7);
  try {
    const decoded = jwt.verify(token, env.jwt.accessSecret) as AuthJwtPayload;
    const [[u], tenant] = await Promise.all([
      queryRows<RowDataPacket[]>(
        `SELECT id, full_name, email, is_platform_admin FROM users WHERE id = ?`,
        [decoded.userId]
      ),
      decoded.tenantId ? loadTenantContext(decoded.userId, decoded.tenantId) : null,
    ]);
    if (!u) {
      res.status(401).json({ error: 'User not found' });
      return;
    }
    req.user = {
      id: Number(u.id),
      email: String(u.email),
      fullName: String(u.full_name),
      isPlatformAdmin: Boolean(u.is_platform_admin),
    };
    if (tenant) req.tenant = tenant;

    next();
  } catch {
    res.status(401).json({ error: 'Invalid or expired access token' });
  }
}

export function requirePlatformAdmin(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): void {
  if (!req.user?.isPlatformAdmin) {
    res.status(403).json({ error: 'Platform Super Admin access required' });
    return;
  }
  next();
}

export function requireTenant(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): void {
  if (!req.tenant) {
    res.status(403).json({ error: 'Active workspace membership required' });
    return;
  }
  if (req.tenant.tenantStatus === 'SUSPENDED' || req.tenant.tenantStatus === 'CLOSED') {
    res.status(403).json({ error: `Workspace is ${req.tenant.tenantStatus}` });
    return;
  }
  next();
}

/** Passes if the workspace has any one of the given modules. */
export function requireModule(...moduleCodes: string[]) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction): void => {
    if (!req.tenant) {
      res.status(403).json({ error: 'Active workspace membership required' });
      return;
    }
    if (!moduleCodes.some((code) => req.tenant!.enabledModules.includes(code))) {
      res.status(403).json({
        error: `Module '${moduleCodes.join("' or '")}' is not enabled or has expired for this workspace`,
      });
      return;
    }
    next();
  };
}

export function requirePermission(...requiredPermissions: string[]) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction): void => {
    if (!req.tenant) {
      res.status(403).json({ error: 'Active workspace membership required' });
      return;
    }
    const hasAny = requiredPermissions.some((p) => req.tenant!.permissions.includes(p));
    if (!hasAny) {
      res.status(403).json({
        error: `Missing required permission: ${requiredPermissions.join(' or ')}`,
      });
      return;
    }
    next();
  };
}
