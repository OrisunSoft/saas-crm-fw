import React, { useEffect, useState } from 'react';
import { api, errorMessage } from '../../lib/api';
import { useToast } from '../../context/ToastContext';
import { useAuth } from '../../context/AuthContext';
import { Badge, Card, PageHeader, plainButton } from '../../components/ui';
import { formatInTimezone, localDay, toLocalInput } from '../../lib/format';
import { ExportButtons } from '../../components/ExportButtons';
import { HoursOf, WorkingHours } from '../../components/WorkingHours';
import { BarChart3, Clock, List, Pencil, PieChart as PieIcon } from 'lucide-react';
import { t } from '../../lib/i18n';

// Thousands of rows make a page slow, and nobody reads them all.
const MAX_ROWS = 300;

const STATUS_META: { key: string; label: string; color: string }[] = [
  { key: 'PRESENT', label: 'Present', color: '#10b981' },
  { key: 'HALF_DAY', label: 'Half Day', color: '#f59e0b' },
  { key: 'ABSENT', label: 'Absent', color: '#f43f5e' },
  { key: 'LEAVE', label: 'Leave', color: '#3b82f6' },
  { key: 'OTHER', label: 'Holiday / Off', color: '#94a3b8' },
];

function summarizeStatuses(rows: Record<string, unknown>[]) {
  const counts: Record<string, number> = {
    PRESENT: 0,
    HALF_DAY: 0,
    ABSENT: 0,
    LEAVE: 0,
    OTHER: 0,
  };
  let late = 0;
  for (const r of rows) {
    const st = String(r.attendance_status || '');
    if (st in counts) counts[st]++;
    else counts.OTHER++;
    if (r.is_late) late++;
  }
  return { counts, late, total: rows.length };
}

function SvgPie({
  counts,
  total,
  size = 110,
  is3d = true,
}: {
  counts: Record<string, number>;
  total: number;
  size?: number;
  is3d?: boolean;
}) {
  if (total === 0) {
    return (
      <div
        style={{ width: size, height: size }}
        className="rounded-full border-2 border-dashed border-slate-200 flex items-center justify-center text-[11px] text-slate-400"
      >
        No data
      </div>
    );
  }
  const r = 40;
  const c = 50;
  const circ = 2 * Math.PI * r;

  const drawLayer = (yShift: number, shadow: boolean) => {
    let offset = 0;
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 100 100"
        className={shadow ? 'absolute inset-0 pointer-events-none' : 'relative'}
        style={{
          transform: yShift ? `translateY(${yShift}px)` : undefined,
          filter: shadow ? 'brightness(0.55)' : undefined,
        }}
      >
        <circle cx={c} cy={c} r={r} fill="none" stroke="#f1f5f9" strokeWidth="16" />
        {STATUS_META.map((m) => {
          const val = counts[m.key] || 0;
          if (val === 0) return null;
          const dash = (val / total) * circ;
          const seg = (
            <circle
              key={m.key}
              cx={c}
              cy={c}
              r={r}
              fill="none"
              stroke={m.color}
              strokeWidth="16"
              strokeDasharray={`${dash} ${circ - dash}`}
              strokeDashoffset={-offset}
              transform={`rotate(-90 ${c} ${c})`}
            />
          );
          offset += dash;
          return seg;
        })}
        {!shadow && (
          <text
            x="50"
            y="53"
            textAnchor="middle"
            className="fill-slate-900 font-semibold text-[14px]"
          >
            {total}
          </text>
        )}
      </svg>
    );
  };

  return (
    <div
      className="relative shrink-0"
      style={{
        width: size,
        height: size,
      }}
    >
      {is3d && (
        <>
          <div className="pointer-events-none absolute inset-x-3 -bottom-1 h-2.5 rounded-full bg-slate-900/15 blur-sm" />
          {drawLayer(4, true)}
          {drawLayer(2, true)}
        </>
      )}
      {drawLayer(0, false)}
    </div>
  );
}

function lastNDates(endStr: string, n: number): string[] {
  const base = endStr ? new Date(`${endStr}T00:00:00Z`) : new Date();
  const out: string[] = [];
  for (let i = n - 1; i >= 0; i--) {
    const d = new Date(base);
    d.setUTCDate(d.getUTCDate() - i);
    out.push(d.toISOString().slice(0, 10));
  }
  return out;
}

export function AttendanceBoardPage() {
  const { tenant, hasPermission } = useAuth();
  const { toast } = useToast();
  const canEdit = hasPermission('attendance.approve');
  const [view, setView] = useState<'list' | 'pie' | 'bar'>('list');
  const [hours, setHours] = useState<HoursOf | null>(null);
  const [days, setDays] = useState<Record<string, unknown>[]>([]);
  const [branches, setBranches] = useState<Record<string, unknown>[]>([]);
  const [departments, setDepartments] = useState<Record<string, unknown>[]>([]);
  const [filters, setFilters] = useState({
    startDate: localDay(tenant?.timezone, -6),
    endDate: localDay(tenant?.timezone),
    branchId: '',
    departmentId: '',
  });

  const load = async () => {
    const params = new URLSearchParams();
    if (filters.startDate) params.set('startDate', filters.startDate);
    if (filters.endDate) params.set('endDate', filters.endDate);
    if (filters.branchId) params.set('branchId', filters.branchId);
    if (filters.departmentId) params.set('departmentId', filters.departmentId);

    try {
      setDays((await api.get(`/attendance/days?${params.toString()}`)).data);
    } catch (err) {
      toast(errorMessage(err), 'error');
    }
  };

  useEffect(() => {
    load();
    api.get('/core/branches').then((res) => setBranches(res.data));
    api.get('/core/departments').then((res) => setDepartments(res.data));
  }, []);

  const exportRows = () =>
    days.map((d) => ({
      Date: String(d.attendance_date).slice(0, 10),
      Code: d.employee_code,
      Employee: d.full_name,
      Branch: d.branch_name || '',
      Department: d.department_name || '',
      Status: d.attendance_status,
      Late: d.is_late ? 'Yes' : 'No',
      Hours: d.working_hours,
      Login: formatInTimezone(d.login_time as string, tenant?.timezone),
      Logout: formatInTimezone(d.logout_time as string, tenant?.timezone),
    }));

  return (
    <div>
      <PageHeader
        title={t('Attendance Muster Roll')}
        subtitle={t('Daily attendance status, working hours, and late arrivals')}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex bg-white border border-slate-200 p-0.5 rounded-lg">
              <button
                onClick={() => setView('list')}
                className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded text-xs font-medium ${
                  view === 'list' ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-50'
                }`}
              >
                <List className="w-3.5 h-3.5" /> List
              </button>
              <button
                onClick={() => setView('pie')}
                className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded text-xs font-medium ${
                  view === 'pie' ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-50'
                }`}
              >
                <PieIcon className="w-3.5 h-3.5" /> Pie (7 Days)
              </button>
              <button
                onClick={() => setView('bar')}
                className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded text-xs font-medium ${
                  view === 'bar' ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-50'
                }`}
              >
                <BarChart3 className="w-3.5 h-3.5" /> Bar Chart
              </button>
            </div>
            {canEdit && (
              <button onClick={() => setHours({})} className={plainButton}>
                <Clock className="w-4 h-4" /> {t('Add working hours')}
              </button>
            )}
            <ExportButtons name="muster-roll" rows={exportRows} />
          </div>
        }
      />

      <Card className="p-4 mb-4">
        <div className="grid grid-cols-1 sm:grid-cols-5 gap-3 text-xs">
          <input
            type="date"
            value={filters.startDate}
            onChange={(e) => setFilters({ ...filters, startDate: e.target.value })}
            className="border border-slate-200 rounded-lg px-3 py-2"
          />
          <input
            type="date"
            value={filters.endDate}
            onChange={(e) => setFilters({ ...filters, endDate: e.target.value })}
            className="border border-slate-200 rounded-lg px-3 py-2"
          />
          <select
            value={filters.branchId}
            onChange={(e) => setFilters({ ...filters, branchId: e.target.value })}
            className="border border-slate-200 rounded-lg px-3 py-2"
          >
            <option value="">{t('All Branches')}</option>
            {branches.map((b) => (
              <option key={String(b.id)} value={String(b.id)}>
                {String(b.branch_name)}
              </option>
            ))}
          </select>
          <select
            value={filters.departmentId}
            onChange={(e) => setFilters({ ...filters, departmentId: e.target.value })}
            className="border border-slate-200 rounded-lg px-3 py-2"
          >
            <option value="">{t('All Departments')}</option>
            {departments.map((d) => (
              <option key={String(d.id)} value={String(d.id)}>
                {String(d.department_name)}
              </option>
            ))}
          </select>
          <button
            onClick={load}
            className="bg-slate-900 text-white rounded-lg px-4 py-2 font-medium hover:bg-slate-800"
          >
            {t('Apply Filters')}
          </button>
        </div>
      </Card>

      {view === 'list' && (
        <Card className="overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-slate-500 uppercase text-2xs">
                <th className="px-4 py-3">{t('Date')}</th>
                <th className="px-4 py-3">{t('Employee')}</th>
                <th className="px-4 py-3">{t('Branch / Dept')}</th>
                <th className="px-4 py-3">{t('Login / Logout')}</th>
                <th className="px-4 py-3">{t('Hours')}</th>
                <th className="px-4 py-3">{t('Status')}</th>
                {canEdit && <th className="px-4 py-3" />}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {days.slice(0, MAX_ROWS).map((d) => (
                <tr key={String(d.id)} className="hover:bg-slate-50">
                  <td className="px-4 py-3 font-mono">{String(d.attendance_date).slice(0, 10)}</td>
                  <td className="px-4 py-3">
                    <p className="font-medium text-slate-900">{String(d.full_name)}</p>
                    <p className="text-slate-500">{String(d.employee_code)}</p>
                  </td>
                  <td className="px-4 py-3 text-slate-500">
                    {String(d.branch_name || '—')} • {String(d.department_name || '—')}
                  </td>
                  <td className="px-4 py-3 text-slate-600">
                    {formatInTimezone(d.login_time as string, tenant?.timezone, { timeStyle: 'short' })} –{' '}
                    {formatInTimezone(d.logout_time as string, tenant?.timezone, { timeStyle: 'short' })}
                  </td>
                  <td className="px-4 py-3 font-medium">{String(d.working_hours)}h</td>
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-1.5">
                      <Badge
                        variant={
                          d.attendance_status === 'PRESENT'
                            ? 'emerald'
                            : d.attendance_status === 'HALF_DAY'
                            ? 'amber'
                            : 'slate'
                        }
                      >
                        {String(d.attendance_status)}
                      </Badge>
                      {Boolean(d.is_late) && <Badge variant="rose">{t('Late')}</Badge>}
                    </div>
                  </td>
                  {canEdit && (
                    <td className="px-4 py-3 text-right">
                      <button
                        onClick={() =>
                          setHours({
                            employee: { id: Number(d.employee_id), name: String(d.full_name) },
                            date: String(d.attendance_date).slice(0, 10),
                            login: toLocalInput(d.login_time as string, tenant?.timezone),
                            logout: toLocalInput(d.logout_time as string, tenant?.timezone),
                          })
                        }
                        aria-label={t('Change working hours')}
                        className="rounded-md p-2 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                      >
                        <Pencil className="h-4 w-4" />
                      </button>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {days.length > MAX_ROWS && (
          <p className="border-t border-slate-200 p-4 text-center text-xs text-slate-500">
            {t('Showing {n} of {all}. The export has all of them.', { n: MAX_ROWS, all: days.length })}
          </p>
        )}
      </Card>
      )}

      {view === 'pie' && (() => {
        const sevenDays = lastNDates(filters.endDate, 7);
        const overall = summarizeStatuses(days);
        return (
          <div className="space-y-4">
            <Card className="p-5">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div className="flex items-center gap-5">
                  <SvgPie counts={overall.counts} total={overall.total} size={120} />
                  <div>
                    <h3 className="text-sm font-semibold text-slate-900">
                      Overall Period Breakdown ({overall.total} records)
                    </h3>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Late arrivals: <span className="font-medium text-rose-600">{overall.late}</span>
                    </p>
                    <div className="mt-3 flex flex-wrap gap-3 text-xs">
                      {STATUS_META.map((m) => (
                        <div key={m.key} className="flex items-center gap-1.5">
                          <span
                            className="w-2.5 h-2.5 rounded-full inline-block"
                            style={{ backgroundColor: m.color }}
                          />
                          <span className="text-slate-600">
                            {m.label}: <strong className="text-slate-900">{overall.counts[m.key]}</strong>
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            </Card>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              {sevenDays.map((dt) => {
                const dayRows = days.filter((d) => String(d.attendance_date).slice(0, 10) === dt);
                const summary = summarizeStatuses(dayRows);
                return (
                  <Card key={dt} className="p-4 flex flex-col items-center text-center">
                    <p className="text-xs font-semibold text-slate-900 font-mono mb-2">{dt}</p>
                    <SvgPie counts={summary.counts} total={summary.total} size={104} />
                    <div className="mt-3 w-full grid grid-cols-2 gap-x-2 gap-y-1 text-[11px] text-left">
                      <span className="text-emerald-700">Present: {summary.counts.PRESENT}</span>
                      <span className="text-amber-700">Half: {summary.counts.HALF_DAY}</span>
                      <span className="text-rose-700">Absent: {summary.counts.ABSENT}</span>
                      <span className="text-blue-700">Leave: {summary.counts.LEAVE}</span>
                    </div>
                    {summary.late > 0 && (
                      <p className="mt-2 text-[11px] text-rose-600 font-medium">
                        {summary.late} late
                      </p>
                    )}
                  </Card>
                );
              })}
            </div>
          </div>
        );
      })()}

      {view === 'bar' && (() => {
        const sevenDays = lastNDates(filters.endDate, 7);
        const daily = sevenDays.map((dt) => {
          const dayRows = days.filter((d) => String(d.attendance_date).slice(0, 10) === dt);
          return { dt, ...summarizeStatuses(dayRows) };
        });
        const maxTotal = Math.max(1, ...daily.map((d) => d.total));
        return (
          <Card className="p-5">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-5">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">
                  Last 7 Days Attendance Bar Chart
                </h3>
                <p className="text-xs text-slate-500">
                  Daily stacked breakdown by status
                </p>
              </div>
              <div className="flex flex-wrap gap-3 text-xs">
                {STATUS_META.map((m) => (
                  <div key={m.key} className="flex items-center gap-1.5">
                    <span
                      className="w-2.5 h-2.5 rounded-sm inline-block"
                      style={{ backgroundColor: m.color }}
                    />
                    <span className="text-slate-600">{m.label}</span>
                  </div>
                ))}
              </div>
            </div>
            <div className="grid grid-cols-7 gap-3 items-end h-64 pt-6 border-b border-slate-200 pb-2">
              {daily.map((d) => {
                const heightPct = Math.round((d.total / maxTotal) * 100);
                return (
                  <div key={d.dt} className="flex flex-col items-center h-full justify-end gap-1.5">
                    <span className="text-[11px] font-semibold text-slate-700">{d.total}</span>
                    <div
                      className="w-full max-w-[44px] rounded-t-md overflow-hidden flex flex-col-reverse bg-slate-100 transition-all duration-300"
                      style={{
                        height: `${Math.max(heightPct, d.total > 0 ? 8 : 2)}%`,
                        boxShadow: '4px 4px 10px -2px rgba(15,23,42,0.28)',
                      }}
                      title={`${d.dt}: ${d.total} records`}
                    >
                      {d.total > 0 &&
                        STATUS_META.map((m) => {
                          const cnt = d.counts[m.key] || 0;
                          if (cnt === 0) return null;
                          return (
                            <div
                              key={m.key}
                              style={{
                                height: `${(cnt / d.total) * 100}%`,
                                background: `linear-gradient(90deg, rgba(255,255,255,0.25) 0%, transparent 50%, rgba(0,0,0,0.22) 100%), ${m.color}`,
                              }}
                              title={`${m.label}: ${cnt}`}
                            />
                          );
                        })}
                    </div>
                    <span className="text-[10px] font-mono text-slate-500">
                      {d.dt.slice(5)}
                    </span>
                  </div>
                );
              })}
            </div>
          </Card>
        );
      })()}
      <WorkingHours hours={hours} onClose={() => setHours(null)} onSaved={load} />
    </div>
  );
}
