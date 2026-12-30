import React, { createContext, useContext, useEffect, useState, useCallback } from 'react';
import { api, getRefreshToken, setAccessToken, setRefreshToken } from '../lib/api';
import { leaveKiosk } from '../lib/kiosk';

export interface Workspace {
  tenantId: number;
  businessName: string;
  slug: string;
  status: string;
  timezone: string;
  roleName: string;
  dataScope: 'ALL' | 'BRANCH' | 'TEAM' | 'SELF';
}

export interface TenantContextData {
  tenantId: number;
  tenantName: string;
  tenantSlug: string;
  tenantStatus: string;
  logoUrl: string | null;
  timezone: string;
  roleId: number;
  roleName: string;
  /** The main account of the client. */
  isOwner: boolean;
  dataScope: 'ALL' | 'BRANCH' | 'TEAM' | 'SELF';
  permissions: string[];
  enabledModules: string[];
  employeeId: number | null;
  branchId: number | null;
  departmentId: number | null;
}

export interface UserData {
  id: number;
  fullName: string;
  email: string;
  isPlatformAdmin: boolean;
}

interface AuthContextValue {
  user: UserData | null;
  workspaces: Workspace[];
  tenant: TenantContextData | null;
  loading: boolean;
  login: (
    email: string,
    password: string,
    portal?: 'auto' | 'client' | 'admin' | 'kiosk'
  ) => Promise<{ redirectTo: string }>;
  logout: () => Promise<void>;
  switchTenant: (tenantId: number) => Promise<void>;
  refreshMe: () => Promise<void>;
  hasModule: (...codes: string[]) => boolean;
  hasPermission: (...codes: string[]) => boolean;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<UserData | null>(null);
  const [workspaces, setWorkspaces] = useState<Workspace[]>([]);
  const [tenant, setTenant] = useState<TenantContextData | null>(null);
  const [loading, setLoading] = useState(true);

  const refreshMe = useCallback(async () => {
    try {
      const res = await api.get('/auth/me');
      setUser(res.data.user);
      setWorkspaces(res.data.workspaces || []);
      setTenant(res.data.tenant || null);
      if (res.data.tenant?.tenantId) {
        localStorage.setItem('nexus_tenant_id', String(res.data.tenant.tenantId));
      }
    } catch (err: unknown) {
      const status = (err as { response?: { status?: number } })?.response?.status;
      if (status === 401 || status === 403) {
        setUser(null);
        setWorkspaces([]);
        setTenant(null);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const token = localStorage.getItem('nexus_access_token');
    if (token) {
      refreshMe();
    } else {
      setLoading(false);
    }
  }, [refreshMe]);

  const login = async (
    email: string,
    password: string,
    portal: 'auto' | 'client' | 'admin' | 'kiosk' = 'auto'
  ): Promise<{ redirectTo: string }> => {
    const res = await api.post('/auth/login', { email, password, portal });
    setAccessToken(res.data.accessToken);
    if (res.data.refreshToken) setRefreshToken(res.data.refreshToken);
    setUser(res.data.user);
    setWorkspaces(res.data.workspaces || []);
    setTenant(res.data.tenant || null);
    if (res.data.tenant?.tenantId) {
      localStorage.setItem('nexus_tenant_id', String(res.data.tenant.tenantId));
    }
    const isAdmin = Boolean(res.data.user?.isPlatformAdmin);
    const isKioskRole =
      !isAdmin &&
      (String(res.data.tenant?.roleName || '').toLowerCase() === 'kiosk' ||
        portal === 'kiosk');
    if (isAdmin) return { redirectTo: '/super-admin' };
    if (isKioskRole) return { redirectTo: '/kiosk' };
    return { redirectTo: '/' };
  };

  const logout = async () => {
    try {
      await api.post('/auth/logout', {
        refreshToken: getRefreshToken() || undefined,
      });
    } finally {
      setAccessToken(null);
      setRefreshToken(null);
      leaveKiosk();
      localStorage.removeItem('nexus_tenant_id');
      setUser(null);
      setWorkspaces([]);
      setTenant(null);
    }
  };

  const switchTenant = async (tenantId: number) => {
    const res = await api.post('/auth/switch-tenant', { tenantId });
    setAccessToken(res.data.accessToken);
    setTenant(res.data.tenant);
    localStorage.setItem('nexus_tenant_id', String(tenantId));
  };

  /** True if the workspace has any one of the modules. */
  const hasModule = (...codes: string[]) =>
    Boolean(tenant && codes.some((c) => tenant.enabledModules.includes(c)));

  const hasPermission = (...codes: string[]) =>
    Boolean(tenant && codes.some((c) => tenant.permissions.includes(c)));

  return (
    <AuthContext.Provider
      value={{
        user,
        workspaces,
        tenant,
        loading,
        login,
        logout,
        switchTenant,
        refreshMe,
        hasModule,
        hasPermission,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
