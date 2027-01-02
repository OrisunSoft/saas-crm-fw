import { ComponentType } from 'react';
import {
  Armchair, Bell, Briefcase, Building2, CalendarCheck, CalendarClock, CalendarDays, ClipboardList,
  Clock, CreditCard, FileText, FolderKanban, FolderOpen, Globe, Handshake, HardDrive, History,
  IndianRupee, KeyRound, Layers, LayoutDashboard, Lock, Mail, MapPin, MessageCircle, Monitor, MonitorSmartphone,
  ScanFace, Settings, Shield, Ticket, Trash2, UserCheck, UserCog, Users, Video, Zap,
} from 'lucide-react';
import { TenantContextData } from '../context/AuthContext';
import { t } from './i18n';

interface NavItem {
  to: string;
  label: string;
  icon: ComponentType<{ className?: string }>;
  /** Shown if the workspace has any one of these. */
  module?: string | string[];
  permission?: string[];
}

export interface NavGroup {
  title: string;
  items: NavItem[];
}

export const PLATFORM_MENU: NavGroup[] = [
  {
    title: t('Platform'),
    items: [
      { to: '/super-admin', label: t('Dashboard'), icon: LayoutDashboard },
      { to: '/super-admin/clients', label: t('Clients'), icon: Building2 },
      { to: '/super-admin/storage', label: t('Storage'), icon: HardDrive },
      { to: '/super-admin/renewals', label: t('Renewals'), icon: CalendarClock },
    ],
  },
  {
    title: t('Logs'),
    items: [
      { to: '/super-admin/client-logs', label: t('Client Login Logs'), icon: ClipboardList },
      { to: '/super-admin/logs', label: t('Super Admin Logs'), icon: History },
    ],
  },
  {
    title: t('Security'),
    items: [
      { to: '/super-admin/passwords', label: t('Client Passwords'), icon: KeyRound },
      { to: '/super-admin/my-password', label: t('My Password'), icon: Lock },
    ],
  },
];

type Access = Pick<TenantContextData, 'enabledModules' | 'permissions' | 'dataScope' | 'employeeId'>;

/** The menu that a login with this access sees. */
export function clientMenu({ enabledModules: modules, permissions, dataScope, employeeId }: Access): NavGroup[] {
  const hasPayroll = modules.includes('employee') && modules.includes('attendance');
  const isEmployeeSelf =
    dataScope === 'SELF' &&
    !permissions.includes('attendance.approve') &&
    !permissions.includes('people.manage') &&
    !permissions.includes('employee.manage');
  const att = { module: 'attendance' };
  const crm = { module: 'crm', permission: ['crm.view'] };
  const groups: NavGroup[] = [
    {
      title: t('Workspace'),
      items: [
        { to: '/', label: t('Dashboard'), icon: LayoutDashboard },
        { to: '/chat', label: t('Team Chat'), icon: MessageCircle, permission: ['chat.use'] },
        ...(permissions.includes('users.manage')
          ? [{ to: '/core/managers', label: t('Managers'), icon: UserCog, permission: ['roles.manage'] }]
          : []),
        {
          to: '/core/organization',
          label: t('Organization & Shifts'),
          icon: Building2,
          permission: ['people.manage', 'people.view'],
        },
        {
          to: '/core/business',
          label: t('Business Settings'),
          icon: Settings,
          permission: ['settings.manage', 'payroll.manage'],
        },
        {
          to: '/core/users-roles',
          label: t('Logins & Access'),
          icon: Shield,
          permission: ['users.manage', 'roles.manage'],
        },
        {
          to: '/core/requests',
          label: t('Requests'),
          icon: UserCheck,
          permission: ['core.manage', 'people.manage'],
        },
        { to: '/core/automations', label: t('Automation Center'), icon: Zap, permission: ['core.manage', 'settings.manage', 'attendance.configure'] },
        { to: '/core/recycle-bin', label: t('7-Day Recycle Bin'), icon: Trash2, permission: ['people.manage', 'crm.manage', 'core.manage'] },
        { to: '/core/change-log', label: t('Change Log'), icon: History, permission: ['audit.view'] },
        { to: '/core/notifications', label: t('Notifications'), icon: Bell },
      ],
    },
    {
      title: t('HRMS'),
      items: isEmployeeSelf
        ? [
            { ...att, to: '/attendance/check-in', label: t('Check-In'), icon: Clock, permission: ['attendance.punch'] },
            { ...att, to: '/attendance/overview', label: t('My Calendar & Attendance'), icon: CalendarCheck, permission: ['attendance.view'] },
            { ...att, to: '/attendance/tracker', label: t('Live Screen Share'), icon: Monitor, permission: ['attendance.punch', 'attendance.view'] },
            { ...att, to: '/attendance/leaves', label: t('Apply Leave'), icon: CalendarDays, permission: ['leave.apply'] },
            { ...att, to: '/kiosk', label: t('Kiosk Screen'), icon: MonitorSmartphone, permission: ['attendance.kiosk'] },
          ]
        : [
            { ...att, to: '/attendance/overview', label: t('Theatre View'), icon: Armchair, permission: ['attendance.view'] },
            { ...att, to: '/attendance/map', label: t('Live Map'), icon: Globe, permission: ['attendance.view', 'attendance.approve'] },
            { ...att, to: '/attendance/check-in', label: t('Check-In'), icon: Clock, permission: ['attendance.punch'] },
            { ...att, to: '/kiosk', label: t('Kiosk Screen'), icon: MonitorSmartphone, permission: ['attendance.kiosk'] },
            { ...att, to: '/attendance/face', label: t('Face Registration'), icon: ScanFace, permission: ['attendance.face.enroll'] },
            { ...att, to: '/attendance/board', label: t('Muster Roll'), icon: CalendarCheck, permission: ['attendance.view'] },
            { ...att, to: '/attendance/punches', label: t('Punch Logs'), icon: ClipboardList, permission: ['attendance.view'] },
            {
              ...att,
              to: '/attendance/leaves',
              label: t('Leaves & Holidays'),
              icon: CalendarDays,
              permission: ['leave.apply', 'leave.approve', 'attendance.view'],
            },
            {
              ...att,
              to: '/attendance/devices',
              label: t('Geofences & ADMS'),
              icon: MapPin,
              permission: ['attendance.devices.manage', 'attendance.geofence.manage'],
            },
            {
              ...att,
              to: '/attendance/activity-monitor',
              label: t('Live Screen Monitor'),
              icon: MonitorSmartphone,
              permission: ['attendance.configure', 'people.manage', 'attendance.approve'],
            },
            {
              to: '/employees',
              label: t('Employee Directory'),
              icon: Users,
              module: ['employee', 'attendance'],
              permission: ['employee.view', 'people.view'],
            },
            ...(hasPayroll && dataScope === 'ALL'
              ? [{ to: '/payroll', label: t('Payroll'), icon: IndianRupee, permission: ['payroll.manage'] }]
              : []),
            ...(hasPayroll && employeeId
              ? [{ to: '/payroll/mine', label: t('My Payslips'), icon: FileText }]
              : []),
          ],
    },
    {
      title: t('CRM'),
      items: [
        { ...crm, to: '/crm/leads', label: t('Leads'), icon: UserCheck },
        { ...crm, to: '/crm/clients', label: t('Clients'), icon: Briefcase },
        { ...crm, to: '/crm/deals', label: t('Deals Pipeline'), icon: Handshake },
        { ...crm, to: '/crm/proposals', label: t('Services & Proposals'), icon: Layers },
        { ...crm, to: '/crm/projects', label: t('Projects & Tasks'), icon: FolderKanban },
        { ...crm, to: '/crm/calendar', label: 'Calendar & Tasks', icon: CalendarDays },
        { ...crm, to: '/crm/mail', label: t('CRM Mail'), icon: Mail },
        { ...crm, to: '/crm/meetings', label: t('Meetings'), icon: Video },
        { ...crm, to: '/crm/tickets', label: t('Support Tickets'), icon: Ticket },
        {
          to: '/crm/invoices',
          label: t('GST Invoices'),
          icon: CreditCard,
          module: 'crm',
          permission: ['crm.view', 'crm.billing'],
        },
        { ...crm, to: '/crm/documents', label: t('Documents'), icon: FolderOpen },
      ],
    },
  ];
  const isShown = ({ module, permission }: NavItem) =>
    (!module || [module].flat().some((code) => modules.includes(code))) &&
    (!permission || permission.some((code) => permissions.includes(code)));
  return groups
    .map((group) => ({ ...group, items: group.items.filter(isShown) }))
    .filter((group) => group.items.length > 0);
}
