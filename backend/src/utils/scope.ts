import { RowDataPacket } from 'mysql2/promise';
import { queryRows } from '../config/db.js';
import { TenantContext } from '../types/auth.js';

/**
 * Generates an employee-scoped SQL filter respecting memberships.data_scope:
 * ALL    -> all rows in tenant
 * BRANCH -> rows for employees in the same branch
 * TEAM   -> rows for employees reporting to the current employee (or self)
 * SELF   -> rows for the current employee only
 */
export function buildEmployeeScopeFilter(
  tenant: TenantContext,
  empAlias = 'e'
): { clause: string; params: unknown[] } {
  if (tenant.dataScope === 'ALL') {
    return { clause: '1=1', params: [] };
  }
  if (tenant.dataScope === 'BRANCH') {
    if (!tenant.branchId) return { clause: '1=0', params: [] };
    return { clause: `${empAlias}.branch_id = ?`, params: [tenant.branchId] };
  }
  if (tenant.dataScope === 'TEAM') {
    if (!tenant.employeeId) return { clause: '1=0', params: [] };
    return {
      clause: `(${empAlias}.id = ? OR ${empAlias}.reporting_manager_id = ?)`,
      params: [tenant.employeeId, tenant.employeeId],
    };
  }
  // SELF
  if (!tenant.employeeId) return { clause: '1=0', params: [] };
  return { clause: `${empAlias}.id = ?`, params: [tenant.employeeId] };
}

/** True if this employee belongs to the client and to the people this login may see. */
export async function isInScope(tenant: TenantContext, employeeId: number): Promise<boolean> {
  const scope = buildEmployeeScopeFilter(tenant, 'e');
  const rows = await queryRows<RowDataPacket[]>(
    `SELECT e.id FROM employees e WHERE e.tenant_id = ? AND e.id = ? AND ${scope.clause}`,
    [tenant.tenantId, employeeId, ...scope.params]
  );
  return rows.length > 0;
}
