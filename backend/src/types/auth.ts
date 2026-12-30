import { Request } from 'express';

export type DataScope = 'ALL' | 'BRANCH' | 'TEAM' | 'SELF';

export interface AuthJwtPayload {
  userId: number;
  email: string;
  isPlatformAdmin: boolean;
  tenantId: number | null;
}

export interface TenantContext {
  tenantId: number;
  tenantName: string;
  tenantSlug: string;
  tenantStatus: 'TRIAL' | 'ACTIVE' | 'SUSPENDED' | 'CLOSED';
  logoUrl: string | null;
  timezone: string;
  roleId: number;
  roleName: string;
  /** The main account of the client. */
  isOwner: boolean;
  dataScope: DataScope;
  permissions: string[];
  enabledModules: string[];
  employeeId: number | null;
  branchId: number | null;
  departmentId: number | null;
}

export interface AuthenticatedRequest extends Request {
  user?: {
    id: number;
    email: string;
    fullName: string;
    isPlatformAdmin: boolean;
  };
  tenant?: TenantContext;
}
