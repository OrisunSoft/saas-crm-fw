import { useOutletContext } from 'react-router-dom';
import { t } from './i18n';

export const MODULES = [
  { code: 'attendance', name: t('HRMS — Attendance, Shift & Kiosk') },
  { code: 'employee', name: t('HRMS — Employee, KYC & Payroll') },
  { code: 'crm', name: t('CRM — Leads, Pipeline & Mail') },
] as const;

export type ModuleCode = (typeof MODULES)[number]['code'];
export type Status = 'TRIAL' | 'ACTIVE' | 'SUSPENDED' | 'CLOSED';

export interface ClientModule {
  module_code: ModuleCode;
  is_enabled: boolean;
  expires_on: string | null;
  is_expired: boolean;
}

/** A client as the Super Admin sees it. */
export interface Client {
  id: number;
  business_name: string;
  slug: string;
  status: Status;
  timezone: string;
  max_users: number;
  max_managers: number;
  max_employees?: number | null;
  max_kiosks?: number | null;
  storage_limit_mb: number;
  allow_live_tracking?: boolean;
  allow_face_kiosk?: boolean;
  allow_ai_chatbot?: boolean;
  allow_crm_mail?: boolean;
  allow_automations?: boolean;
  allow_recycle_bin?: boolean;
  allow_website_lead_api?: boolean;
  allow_employee_signup?: boolean;
  total_logins: number;
  active_logins: number;
  manager_logins: number;
  employee_logins?: number;
  kiosk_logins?: number;
  file_bytes: number;
  database: {
    records: number;
    bytes: number;
    groups: Record<'attendance' | 'employee' | 'crm' | 'workspace', number>;
  };
  modules: ClientModule[];
}

export const STATUS_COLORS = {
  TRIAL: 'blue',
  ACTIVE: 'emerald',
  SUSPENDED: 'amber',
  CLOSED: 'rose',
} as const;

export const moduleName = (code: ModuleCode) => MODULES.find((m) => m.code === code)!.name;

export const isStopped = (c: Client) => c.status === 'SUSPENDED' || c.status === 'CLOSED';

export function daysLeft(date: string) {
  return Math.ceil((new Date(`${date}T23:59:59`).getTime() - Date.now()) / 86_400_000);
}

/** Every module that a client has, the ones that end first on top. */
export function getRenewals(clients: Client[]) {
  const renewals = clients.flatMap((client) =>
    client.modules
      .filter((m) => m.is_enabled)
      .map((module) => ({
        client,
        module,
        isDue: !isStopped(client) && !!module.expires_on && daysLeft(module.expires_on) <= 30,
      }))
  );
  const end = (r: (typeof renewals)[number]) => r.module.expires_on ?? '9999';
  return renewals.sort((a, b) => end(a).localeCompare(end(b)));
}

/** The client list that SuperAdminLayout loads for all its pages. */
export const useClients = () =>
  useOutletContext<{ clients: Client[]; reload: () => Promise<void> }>();
