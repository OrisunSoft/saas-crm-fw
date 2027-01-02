import React, { ComponentType, lazy, Suspense } from 'react';
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { AppShell } from './components/AppShell';
import { SkeletonRows } from './components/ui';
import { AuthProvider, useAuth } from './context/AuthContext';
import { ThemeProvider } from './context/ThemeContext';
import { ToastProvider } from './context/ToastContext';
import { t } from './lib/i18n';
import { isKiosk } from './lib/kiosk';
import { LoginPage } from './pages/LoginPage';

/** Loads the code of a page only when somebody opens it, so the first screen comes fast. */
const page = <K extends string>(load: () => Promise<{ [P in K]: ComponentType }>, name: K) =>
  lazy(async () => ({ default: (await load())[name] }));

class AppErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { error: Error | null }
> {
  state: { error: Error | null } = { error: null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  render() {
    if (this.state.error) {
      return (
        <div className="flex min-h-screen items-center justify-center bg-slate-50 p-6">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 text-center shadow-sm">
            <h2 className="text-base font-semibold text-slate-900">{t('Something went wrong')}</h2>
            <p className="mt-1.5 text-xs text-slate-500">
              {this.state.error.message || t('Please reload the page to continue.')}
            </p>
            <div className="mt-4 flex justify-center gap-2">
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="rounded-lg bg-slate-900 px-4 py-2 text-xs font-medium text-white hover:bg-slate-800"
              >
                {t('Reload Page')}
              </button>
              <button
                type="button"
                onClick={() => {
                  this.setState({ error: null });
                  window.location.href = '/';
                }}
                className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                {t('Go Home')}
              </button>
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

const PasswordPage = lazy(async () => ({
  default: (await import('./pages/PasswordPage')).PasswordPage,
}));
const Website3D = page(() => import('./pages/public/Website3D'), 'Website3D');
const KioskPage = page(() => import('./pages/attendance/KioskPage'), 'KioskPage');
const SuperAdminLayout = page(() => import('./pages/super-admin/SuperAdminLayout'), 'SuperAdminLayout');
const SuperAdminDashboardPage = page(() => import('./pages/super-admin/SuperAdminDashboardPage'), 'SuperAdminDashboardPage');
const ClientsPage = page(() => import('./pages/super-admin/ClientsPage'), 'ClientsPage');
const StoragePage = page(() => import('./pages/super-admin/StoragePage'), 'StoragePage');
const RenewalsPage = page(() => import('./pages/super-admin/RenewalsPage'), 'RenewalsPage');
const PlatformLogsPage = lazy(async () => ({
  default: (await import('./pages/super-admin/PlatformLogsPage')).PlatformLogsPage,
}));
const ClientPasswordsPage = page(() => import('./pages/super-admin/ClientPasswordsPage'), 'ClientPasswordsPage');
const MyPasswordPage = page(() => import('./pages/super-admin/MyPasswordPage'), 'MyPasswordPage');
const DashboardPage = page(() => import('./pages/DashboardPage'), 'DashboardPage');

interface PageRoute {
  path: string;
  Page: ComponentType;
  /** Any one of these modules opens the page. Without a list it is open to every client. */
  modules?: string[];
  /** Set when the page needs all of its modules. */
  needsAll?: boolean;
}

const STAFF = ['employee', 'attendance'];

const PAGES: PageRoute[] = [
  { path: 'chat', Page: page(() => import('./pages/ChatPage'), 'ChatPage') },
  { path: 'core/managers', Page: page(() => import('./pages/ManagersPage'), 'ManagersPage') },
  { path: 'core/organization', Page: page(() => import('./pages/CoreOrganizationPage'), 'CoreOrganizationPage') },
  { path: 'core/business', Page: page(() => import('./pages/BusinessSettingsPage'), 'BusinessSettingsPage') },
  { path: 'core/users-roles', Page: page(() => import('./pages/CoreUsersRolesPage'), 'CoreUsersRolesPage') },
  { path: 'core/requests', Page: page(() => import('./pages/core/EmployeeRequestsPage'), 'EmployeeRequestsPage') },
  { path: 'core/automations', Page: page(() => import('./pages/core/AutomationCenterPage'), 'AutomationCenterPage') },
  { path: 'core/recycle-bin', Page: page(() => import('./pages/core/RecycleBinPage'), 'RecycleBinPage') },
  { path: 'core/change-log', Page: page(() => import('./pages/ChangeLogPage'), 'ChangeLogPage') },
  { path: 'core/notifications', Page: page(() => import('./pages/NotificationsPage'), 'NotificationsPage') },

  { path: 'attendance/check-in', modules: ['attendance'], Page: page(() => import('./pages/attendance/AttendanceCheckInPage'), 'AttendanceCheckInPage') },
  { path: 'attendance/overview', modules: ['attendance'], Page: page(() => import('./pages/attendance/AttendanceOverviewPage'), 'AttendanceOverviewPage') },
  { path: 'attendance/map', modules: ['attendance'], Page: page(() => import('./pages/attendance/AttendanceLiveMapPage'), 'AttendanceLiveMapPage') },
  { path: 'attendance/board', modules: ['attendance'], Page: page(() => import('./pages/attendance/AttendanceBoardPage'), 'AttendanceBoardPage') },
  { path: 'attendance/punches', modules: ['attendance'], Page: page(() => import('./pages/attendance/AttendancePunchesPage'), 'AttendancePunchesPage') },
  { path: 'attendance/leaves', modules: ['attendance'], Page: page(() => import('./pages/attendance/AttendanceLeavesPage'), 'AttendanceLeavesPage') },
  { path: 'attendance/devices', modules: ['attendance'], Page: page(() => import('./pages/attendance/AttendanceDevicesPage'), 'AttendanceDevicesPage') },
  { path: 'attendance/face', modules: ['attendance'], Page: page(() => import('./pages/attendance/AttendanceFacePage'), 'AttendanceFacePage') },
  { path: 'attendance/tracker', modules: ['attendance'], Page: page(() => import('./pages/attendance/ActivityTrackerPage'), 'ActivityTrackerPage') },
  { path: 'attendance/activity-monitor', modules: ['attendance'], Page: page(() => import('./pages/attendance/AdminActivityMonitorPage'), 'AdminActivityMonitorPage') },

  { path: 'employees', modules: STAFF, Page: page(() => import('./pages/employee/EmployeeDirectoryPage'), 'EmployeeDirectoryPage') },
  { path: 'employees/:id', modules: STAFF, Page: page(() => import('./pages/employee/EmployeeProfilePage'), 'EmployeeProfilePage') },
  { path: 'payroll', modules: STAFF, needsAll: true, Page: page(() => import('./pages/payroll/PayrollPage'), 'PayrollPage') },
  { path: 'payroll/mine', modules: STAFF, needsAll: true, Page: page(() => import('./pages/payroll/MyPayslipsPage'), 'MyPayslipsPage') },

  { path: 'crm/leads', modules: ['crm'], Page: page(() => import('./pages/crm/CrmLeadsPage'), 'CrmLeadsPage') },
  { path: 'crm/clients', modules: ['crm'], Page: page(() => import('./pages/crm/CrmClientsPage'), 'CrmClientsPage') },
  { path: 'crm/deals', modules: ['crm'], Page: page(() => import('./pages/crm/CrmDealsPage'), 'CrmDealsPage') },
  { path: 'crm/proposals', modules: ['crm'], Page: page(() => import('./pages/crm/CrmProposalsPage'), 'CrmProposalsPage') },
  { path: 'crm/projects', modules: ['crm'], Page: page(() => import('./pages/crm/CrmProjectsPage'), 'CrmProjectsPage') },
  { path: 'crm/calendar', modules: ['crm'], Page: page(() => import('./pages/crm/CrmCalendarPage'), 'CrmCalendarPage') },
  { path: 'crm/mail', modules: ['crm'], Page: page(() => import('./pages/crm/CrmMailPage'), 'CrmMailPage') },
  { path: 'crm/meetings', modules: ['crm'], Page: page(() => import('./pages/crm/CrmMeetingsTicketsPage'), 'CrmMeetingsPage') },
  { path: 'crm/tickets', modules: ['crm'], Page: page(() => import('./pages/crm/CrmMeetingsTicketsPage'), 'CrmTicketsPage') },
  { path: 'crm/invoices', modules: ['crm'], Page: page(() => import('./pages/crm/CrmInvoicesPage'), 'CrmInvoicesPage') },
  { path: 'crm/documents', modules: ['crm'], Page: page(() => import('./pages/crm/CrmDocumentsPage'), 'CrmDocumentsPage') },
];

function RequireAuth({ children }: { children: React.ReactNode }) {
  const { user, tenant, loading } = useAuth();
  const { pathname } = useLocation();
  if (loading) return <div className="p-8 text-xs text-slate-500">{t('Loading...')}</div>;
  if (!user) {
    const loginPath = pathname.startsWith('/super-admin')
      ? '/admin/login'
      : pathname.startsWith('/kiosk')
      ? '/kiosk/login'
      : '/login';
    return <Navigate to={loginPath} replace />;
  }
  // A login made for the tablet at the door can do nothing else.
  const onlyKiosk = tenant?.permissions.join() === 'attendance.kiosk';
  if ((onlyKiosk || isKiosk()) && pathname !== '/kiosk') return <Navigate to="/kiosk" replace />;
  return <>{children}</>;
}

function ClientPage({ Page, modules = [], needsAll = false }: PageRoute) {
  const { hasModule } = useAuth();
  const isOn = needsAll ? modules.every((code) => hasModule(code)) : hasModule(...modules);
  if (modules.length > 0 && !isOn) {
    return (
      <div className="p-6 bg-white border border-slate-200 rounded-xl text-xs text-slate-600">
        {t('This module is not enabled for this workspace.')}
      </div>
    );
  }
  return <Page />;
}

function HomeGate() {
  const { user, loading } = useAuth();
  if (loading) return <div className="p-8 text-xs text-slate-500">{t('Loading...')}</div>;
  if (!user) return <Website3D />;
  return (
    <RequireAuth>
      <AppShell />
    </RequireAuth>
  );
}

function KioskRoute() {
  const { hasModule, hasPermission } = useAuth();
  if (!hasModule('attendance') || !hasPermission('attendance.kiosk')) return <Navigate to="/" replace />;
  return <KioskPage />;
}

export function App() {
  return (
    <ToastProvider>
      <AuthProvider>
        <ThemeProvider>
          <BrowserRouter>
          <AppErrorBoundary>
          <Suspense fallback={<SkeletonRows />}>
            <Routes>
              <Route path="/site" element={<Website3D />} />
              <Route path="/site/:slug" element={<Website3D />} />
              <Route path="/login" element={<LoginPage key="client" portal="client" />} />
              <Route path="/admin/login" element={<LoginPage key="admin" portal="admin" />} />
              <Route path="/kiosk/login" element={<LoginPage key="kiosk" portal="kiosk" />} />
              <Route path="/forgot-password" element={<PasswordPage key="forgot" />} />
              <Route path="/reset-password" element={<PasswordPage key="reset" reset />} />
              <Route
                path="/kiosk"
                element={
                  <RequireAuth>
                    <KioskRoute />
                  </RequireAuth>
                }
              />
              <Route path="/" element={<HomeGate />}>
                <Route index element={<DashboardPage />} />
                <Route path="super-admin" element={<SuperAdminLayout />}>
                  <Route index element={<SuperAdminDashboardPage />} />
                  <Route path="clients" element={<ClientsPage />} />
                  <Route path="storage" element={<StoragePage />} />
                  <Route path="renewals" element={<RenewalsPage />} />
                  <Route path="client-logs" element={<PlatformLogsPage key="client" who="client" />} />
                  <Route path="logs" element={<PlatformLogsPage key="admin" who="admin" />} />
                  <Route path="passwords" element={<ClientPasswordsPage />} />
                  <Route path="my-password" element={<MyPasswordPage />} />
                </Route>
                {PAGES.map((route) => (
                  <Route key={route.path} path={route.path} element={<ClientPage {...route} />} />
                ))}
              </Route>
            </Routes>
          </Suspense>
          </AppErrorBoundary>
        </BrowserRouter>
        </ThemeProvider>
      </AuthProvider>
    </ToastProvider>
  );
}

export default App;
