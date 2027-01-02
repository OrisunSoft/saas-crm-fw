import React, { useEffect, useState } from 'react';
import { Link, Navigate } from 'react-router-dom';
import { FunnelChart, LineChart, RingChart, Slice } from '../components/charts';
import { Theatre } from '../components/Theatre';
import { PageHeader } from '../components/ui';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { api, errorMessage } from '../lib/api';
import { AttendanceOverview } from '../lib/attendance';
import { CHART_COLORS, countByName, DEAL_STAGES } from '../lib/crm';
import { formatCurrencyINR, formatDay } from '../lib/format';
import { dateLocale, t, tCode } from '../lib/i18n';
import { AttendanceCheckInPage } from './attendance/AttendanceCheckInPage';

const INK = '#1d1d1f';

/** One white surface. Its charts are divided by thin lines instead of separate cards. */
function Surface({ className = '', children }: { className?: string; children: React.ReactNode }) {
  return (
    <section
      className={`card divide-y divide-slate-200 rounded-2xl border border-slate-200 bg-white ${className}`}
    >
      {children}
    </section>
  );
}

function Panel({ title, to, className = '', children }: {
  title: string;
  to: string;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <div className={`min-w-0 p-5 ${className}`}>
      <div className="mb-5 flex items-baseline justify-between gap-3">
        <h2 className="text-base font-semibold">{title}</h2>
        <Link to={to} className="shrink-0 text-xs text-slate-500 hover:text-slate-900 hover:underline">
          {t('Open')}
        </Link>
      </div>
      {children}
    </div>
  );
}

const Nothing = ({ text }: { text: string }) => (
  <p className="py-10 text-center text-xs text-slate-500">{text}</p>
);

const Loading = () => <div className="metal-dark h-96 animate-pulse rounded-2xl" />;

/** Loads data for one part of the page. A part that fails does not stop the others. */
function useData<T>(load: () => Promise<T>) {
  const { toast } = useToast();
  const [data, setData] = useState<T | null>(null);
  const reload = () =>
    load()
      .then(setData)
      .catch((err) => toast(errorMessage(err, t('Could not load the charts')), 'error'));
  useEffect(() => {
    reload();
  }, []);
  return [data, reload] as const;
}

function StaffRing({ departments }: { departments: (string | null)[] }) {
  return departments.length ? (
    <RingChart
      title={t('People by department')}
      unit={t('people')}
      slices={countByName(departments, t('No department'))}
    />
  ) : (
    <Nothing text={t('No employees here yet.')} />
  );
}

function AttendanceCharts() {
  const [data, reload] = useData<AttendanceOverview>(
    async () => (await api.get('/attendance/overview')).data
  );
  if (!data) return <Loading />;

  const rows = data.trend.map((day) => {
    const cameIn = day.PRESENT + day.LATE + day.EARLY;
    const expected = data.people.length - day.NOT_DUE;
    return {
      id: day.date,
      label: formatDay(day.date),
      // On a weekly off nobody is expected, so there is nothing to measure.
      values: (expected ? { came: (cameIn / expected) * 100 } : {}) as Record<string, number>,
    };
  });

  return (
    <>
      <Theatre people={data.people} onChanged={reload} />
      <Surface className="lg:grid lg:grid-cols-[3fr_2fr] lg:divide-x lg:divide-y-0">
        <Panel title={t('Attendance, last 14 days')} to="/attendance/overview">
          <LineChart
            title={t('Attendance, last 14 days')}
            line={{ key: 'came', label: t('came in'), color: INK }}
            max={100}
            format={(value) => `${Math.round(value)}%`}
            rows={rows}
          />
        </Panel>
        <Panel title={t('People by department')} to="/employees">
          <StaffRing departments={data.people.map((p) => p.department_name)} />
        </Panel>
      </Surface>
    </>
  );
}

function EmployeeCharts() {
  const [people] = useData<{ department_name: string | null }[]>(
    async () => (await api.get('/employees')).data
  );
  if (!people) return <Loading />;
  return (
    <Surface>
      <Panel title={t('People by department')} to="/employees">
        <StaffRing departments={people.map((p) => p.department_name)} />
      </Panel>
    </Surface>
  );
}

interface Deal {
  stage: string;
  deal_value: string;
  created_at: string;
}

/** The last six months, oldest first, with the number of deals made in each. */
function dealsPerMonth(deals: Deal[], timeZone: string) {
  const monthOf = (date: Date) =>
    date.toLocaleDateString('en-CA', { timeZone, year: 'numeric', month: '2-digit' });
  const [year, month] = monthOf(new Date()).split('-').map(Number);
  return Array.from({ length: 6 }, (_, i) => {
    const first = new Date(Date.UTC(year, month - 6 + i, 1));
    const id = first.toISOString().slice(0, 7);
    return {
      id,
      label: first.toLocaleDateString(dateLocale, { timeZone: 'UTC', month: 'short', year: 'numeric' }),
      values: { deals: deals.filter((d) => monthOf(new Date(d.created_at)) === id).length },
    };
  });
}

function SalesCharts() {
  const { tenant } = useAuth();
  const [data] = useData(async () => {
    const [deals, leads] = await Promise.all([api.get('/crm/deals'), api.get('/crm/leads')]);
    return { deals: deals.data as Deal[], leads: leads.data as { source: string | null }[] };
  });
  if (!data) return <Loading />;
  const { deals, leads } = data;

  const stages = DEAL_STAGES.map((stage) => {
    const inStage = deals.filter((d) => d.stage === stage.key);
    const worth = inStage.reduce((sum, d) => sum + Number(d.deal_value), 0);
    return { ...stage, value: inStage.length, note: formatCurrencyINR(worth) };
  });
  const sources: Slice[] = countByName(
    leads.map((l) => l.source && tCode(l.source)),
    t('Not known')
  );

  return (
    <Surface className="lg:grid lg:grid-cols-2 lg:divide-x lg:divide-y-0">
      <Panel title={t('Sales funnel: deals by stage')} to="/crm/deals">
        <FunnelChart title={t('Sales funnel: deals by stage')} stages={stages} />
        {!deals.length && (
          <p className="mt-2 text-center text-[11px] text-slate-400">
            {t('No deals yet — add your first deal to populate stage counts.')}
          </p>
        )}
      </Panel>
      <div className="min-w-0 divide-y divide-slate-200">
        <Panel title={t('New deals per month')} to="/crm/deals">
          <LineChart
            title={t('New deals per month')}
            line={{ key: 'deals', label: t('new deals'), color: INK }}
            rows={dealsPerMonth(deals, tenant!.timezone)}
          />
        </Panel>
        <Panel title={t('Where leads come from')} to="/crm/leads">
          {leads.length ? (
            <RingChart title={t('Where leads come from')} unit={t('leads')} slices={sources} />
          ) : (
            <Nothing text={t('No leads yet.')} />
          )}
        </Panel>
      </div>
    </Surface>
  );
}

export function DashboardPage() {
  const { user, tenant, hasModule, hasPermission } = useAuth();
  if (!tenant) return <Navigate to="/super-admin" replace />;

  // Someone who sees only their own record gets the check-in page, not a theatre with one seat.
  const seesTeam = tenant.dataScope !== 'SELF';
  const attendance = seesTeam && hasModule('attendance') && hasPermission('attendance.view');
  const employees =
    !attendance &&
    seesTeam &&
    hasModule('employee', 'attendance') &&
    hasPermission('employee.view', 'people.view');
  const sales = hasModule('crm') && hasPermission('crm.view');
  const canManageRequests = hasPermission('core.manage', 'people.manage');
  const companyCode = tenant.tenantSlug || `PTS-${tenant.tenantId}`;

  if (!attendance && !employees && !sales && hasModule('attendance')) {
    return <AttendanceCheckInPage />;
  }

  return (
    <div className="space-y-5">
      <PageHeader title={tenant.tenantName} subtitle={t('Welcome, {name}', { name: user!.fullName })} />
      {canManageRequests && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-slate-900 px-5 py-3.5 text-white">
          <div>
            <p className="text-[11px] text-slate-300">{t('Company Invite Code (Share with employees to join CRM & HRMS):')}</p>
            <p className="font-mono text-base font-bold tracking-wide">{companyCode}</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                navigator.clipboard.writeText(companyCode).catch(() => {});
              }}
              className="rounded-lg bg-white px-3 py-1.5 text-xs font-semibold text-slate-900 hover:bg-slate-100"
            >
              {t('Copy Code')}
            </button>
            <button
              type="button"
              onClick={() => {
                const url = `${window.location.origin}/login?invite=${encodeURIComponent(companyCode)}`;
                navigator.clipboard.writeText(url).catch(() => {});
              }}
              className="rounded-lg border border-white/30 bg-white/10 px-3 py-1.5 text-xs font-medium text-white hover:bg-white/20"
            >
              {t('Copy Invite Link')}
            </button>
            <a
              href={`https://wa.me/?text=${encodeURIComponent(`Join ${tenant.tenantName} on Founders Workplace!\nCompany Code: ${companyCode}\nSign up link: ${window.location.origin}/login?invite=${companyCode}`)}`}
              target="_blank"
              rel="noreferrer"
              className="rounded-lg bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-600"
            >
              {t('Share on WhatsApp')}
            </a>
            <Link
              to="/core/requests"
              className="rounded-lg border border-white/30 bg-white/10 px-3 py-1.5 text-xs font-medium text-white hover:bg-white/20"
            >
              {t('View Employee Requests')}
            </Link>
          </div>
        </div>
      )}
      {attendance && <AttendanceCharts />}
      {employees && <EmployeeCharts />}
      {sales && <SalesCharts />}
      {!attendance && !employees && !sales && (
        <Nothing text={t('Your role has no charts. Use the menu to open your pages.')} />
      )}
    </div>
  );
}
