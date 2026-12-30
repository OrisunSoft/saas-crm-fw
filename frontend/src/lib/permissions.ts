import { t } from './i18n';

/** What each permission allows, in plain words. */
export const PERMISSION_LABELS: Record<string, string> = {
  'chat.use': t('Use the team chat'),
  'users.manage': t('Create logins and set passwords'),
  'roles.manage': t('Create roles and choose what they may do'),
  'people.view': t('See staff and the organisation'),
  'people.manage': t('Change branches, departments and shifts'),
  'audit.view': t('See the change log'),
  'settings.manage': t('Change the logo and business information'),
  'attendance.punch': t('Check in and out for themselves'),
  'attendance.view': t('See attendance'),
  'attendance.approve': t('Approve corrections and add working hours'),
  'attendance.configure': t('Change attendance settings and shifts'),
  'attendance.devices.manage': t('Manage attendance machines'),
  'attendance.geofence.manage': t('Manage allowed places for check-in'),
  'attendance.face.enroll': t('Register faces and take them again'),
  'attendance.kiosk': t('Open the kiosk screen'),
  'leave.apply': t('Ask for leave'),
  'leave.approve': t('Approve leave'),
  'employee.view': t('See employee details'),
  'employee.manage': t('Add and change employees'),
  'employee.documents.verify': t('Check employee documents'),
  'payroll.manage': t('Run payroll, salaries and advances'),
  'crm.view': t('See sales records'),
  'crm.manage': t('Add and change sales records'),
  'crm.billing': t('Make invoices and take payments'),
};

export const MODULE_NAMES: Record<string, string> = {
  core: t('Workspace'),
  attendance: t('Attendance Management'),
  employee: t('Employee Management'),
  crm: t('CRM'),
};

export const SCOPES = {
  SELF: t('Only their own records'),
  TEAM: t('Their own team'),
  BRANCH: t('Their branch'),
  ALL: t('The whole business'),
};

/** To change records, a person must also see them. */
const NEEDS: Record<string, string> = {
  'people.manage': 'people.view',
  'attendance.approve': 'attendance.view',
  'attendance.configure': 'attendance.view',
  'employee.manage': 'employee.view',
  'employee.documents.verify': 'employee.view',
  'crm.manage': 'crm.view',
  'crm.billing': 'crm.view',
};

/** Ticks or unticks one permission, together with the ones that make no sense apart. */
export function togglePermission(chosen: string[], code: string): string[] {
  if (chosen.includes(code)) return chosen.filter((c) => c !== code && NEEDS[c] !== code);
  return [...new Set([...chosen, code, ...(NEEDS[code] ? [NEEDS[code]] : [])])];
}
