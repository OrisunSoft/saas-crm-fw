import { useEffect, useMemo, useState } from 'react';
import { CalendarDays, ExternalLink, Plus, Search, Video } from 'lucide-react';
import { StackedColumns } from '../../components/charts';
import { Theatre } from '../../components/Theatre';
import { Card, Modal, PageHeader } from '../../components/ui';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { api, errorMessage } from '../../lib/api';
import { AttendanceOverview, STATUSES } from '../../lib/attendance';
import { formatDay, formatInTimezone } from '../../lib/format';
import { t } from '../../lib/i18n';

const inputClass = 'rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs';

interface MonthDay {
  date: string;
  login_time: string | null;
  logout_time: string | null;
  working_hours: number;
  attendance_status: string;
  is_late: boolean | number;
}

interface EmpMeeting {
  id: number;
  title: string;
  meeting_date: string;
  start_time: string;
  end_time: string | null;
  meeting_link: string | null;
  description: string | null;
  target_all: boolean | number;
}

const DAY_STYLE: Record<string, { bg: string; hover: string; label: string }> = {
  PRESENT: { bg: 'bg-emerald-50 border-emerald-200 text-emerald-900', hover: 'hover:bg-emerald-100 hover:ring-2 hover:ring-emerald-500', label: 'Present' },
  LATE: { bg: 'bg-amber-50 border-amber-200 text-amber-900', hover: 'hover:bg-amber-100 hover:ring-2 hover:ring-amber-500', label: 'Late' },
  HALF_DAY: { bg: 'bg-orange-50 border-orange-200 text-orange-900', hover: 'hover:bg-orange-100 hover:ring-2 hover:ring-orange-500', label: 'Half Day' },
  ABSENT: { bg: 'bg-rose-50 border-rose-200 text-rose-900', hover: 'hover:bg-rose-100 hover:ring-2 hover:ring-rose-500', label: 'Absent' },
  LEAVE: { bg: 'bg-blue-50 border-blue-200 text-blue-900', hover: 'hover:bg-blue-100 hover:ring-2 hover:ring-blue-500', label: 'On Leave' },
  HOLIDAY: { bg: 'bg-slate-100 border-slate-200 text-slate-600', hover: 'hover:bg-slate-200 hover:ring-2 hover:ring-slate-400', label: 'Holiday' },
  WEEK_OFF: { bg: 'bg-slate-100 border-slate-200 text-slate-600', hover: 'hover:bg-slate-200 hover:ring-2 hover:ring-slate-400', label: 'Week Off' },
};

export function AttendanceOverviewPage() {
  const { tenant, hasPermission } = useAuth();
  const { toast } = useToast();
  const [data, setData] = useState<AttendanceOverview | null>(null);
  const [filters, setFilters] = useState({ date: '', branchId: '', departmentId: '' });
  const [branches, setBranches] = useState<Record<string, unknown>[]>([]);
  const [departments, setDepartments] = useState<Record<string, unknown>[]>([]);

  const [month, setMonth] = useState(() => new Date().toISOString().slice(0, 7));
  const [selectedEmpId, setSelectedEmpId] = useState<string>(() =>
    tenant?.employeeId ? String(tenant.employeeId) : ''
  );
  const [monthDays, setMonthDays] = useState<MonthDay[]>([]);
  const [meetings, setMeetings] = useState<EmpMeeting[]>([]);
  const [hoveredDay, setHoveredDay] = useState<{ date: string; day?: MonthDay; meetings: EmpMeeting[] } | null>(null);

  const isEmployeeSelf =
    tenant?.dataScope === 'SELF' && !hasPermission('attendance.approve') && !hasPermission('people.manage');
  const canScheduleMeeting =
    hasPermission('people.manage') || hasPermission('users.manage') || hasPermission('attendance.approve');
  const [meetingOpen, setMeetingOpen] = useState(false);
  const [members, setMembers] = useState<{ user_id: number; full_name: string; email: string }[]>([]);
  const [memberSearch, setMemberSearch] = useState('');
  const [meetingForm, setMeetingForm] = useState({
    title: '',
    meetingDate: new Date().toISOString().slice(0, 10),
    startTime: '11:00',
    endTime: '11:30',
    meetingLink: '',
    description: '',
    targetAll: true,
    attendeeUserIds: [] as number[],
  });

  const load = async () => {
    const params = new URLSearchParams(Object.entries(filters).filter(([, value]) => value));
    try {
      const ov = (await api.get(`/attendance/overview?${params}`)).data as AttendanceOverview;
      setData(ov);
      if (!selectedEmpId && ov.people.length > 0) {
        setSelectedEmpId(String(tenant?.employeeId || ov.people[0].id));
      }
    } catch (err) {
      toast(errorMessage(err, t('Could not load attendance')), 'error');
    }
  };

  const loadCalendar = async () => {
    try {
      const [calRes, meetRes] = await Promise.all([
        api.get('/attendance/month-calendar', {
          params: { month, employeeId: selectedEmpId || undefined },
        }),
        api.get('/core/meetings').catch(() => ({ data: [] })),
      ]);
      setMonthDays(calRes.data.days || []);
      setMeetings(meetRes.data || []);
    } catch {
      // keep existing calendar state
    }
  };

  useEffect(() => {
    load();
  }, [filters]);

  useEffect(() => {
    loadCalendar();
  }, [month, selectedEmpId]);

  useEffect(() => {
    api.get('/core/branches').then((res) => setBranches(res.data));
    api.get('/core/departments').then((res) => setDepartments(res.data));
    if (canScheduleMeeting) {
      api.get('/core/memberships').then((res) => setMembers(res.data || [])).catch(() => {});
    }
  }, []);

  const dayMap = useMemo(() => {
    const map = new Map<string, MonthDay>();
    monthDays.forEach((d) => map.set(d.date, d));
    return map;
  }, [monthDays]);

  const meetingsByDate = useMemo(() => {
    const map = new Map<string, EmpMeeting[]>();
    meetings.forEach((m) => {
      const list = map.get(m.meeting_date) || [];
      list.push(m);
      map.set(m.meeting_date, list);
    });
    return map;
  }, [meetings]);

  const calendarCells = useMemo(() => {
    const [yr, mo] = month.split('-').map(Number);
    const first = new Date(Date.UTC(yr, mo - 1, 1));
    const total = new Date(Date.UTC(yr, mo, 0)).getUTCDate();
    const startPad = (first.getUTCDay() + 6) % 7; // Monday = 0
    const cells: Array<{ dayNum: number; dateStr: string } | null> = Array(startPad).fill(null);
    for (let d = 1; d <= total; d++) {
      cells.push({
        dayNum: d,
        dateStr: `${month}-${String(d).padStart(2, '0')}`,
      });
    }
    return cells;
  }, [month]);

  const monthSummary = useMemo(() => {
    const counts = { PRESENT: 0, LATE: 0, HALF_DAY: 0, ABSENT: 0, LEAVE: 0, OFF: 0 };
    monthDays.forEach((d) => {
      if (d.is_late) counts.LATE++;
      if (d.attendance_status === 'PRESENT') counts.PRESENT++;
      else if (d.attendance_status === 'HALF_DAY') counts.HALF_DAY++;
      else if (d.attendance_status === 'ABSENT') counts.ABSENT++;
      else if (d.attendance_status === 'LEAVE') counts.LEAVE++;
      else counts.OFF++;
    });
    return counts;
  }, [monthDays]);

  return (
    <div className="space-y-5">
      <PageHeader
        title={isEmployeeSelf ? t('My Calendar & Attendance') : t('Theatre View')}
        subtitle={
          isEmployeeSelf
            ? t('View your monthly attendance status and scheduled meetings.')
            : t('One seat per person. Pick a seat to open their card, or view monthly attendance & meetings.')
        }
        actions={
          canScheduleMeeting ? (
            <button
              onClick={() => setMeetingOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-medium text-white hover:bg-slate-800"
            >
              <Plus className="h-4 w-4" /> {t('Schedule Meeting')}
            </button>
          ) : undefined
        }
      />

      {!isEmployeeSelf && (
        <div className="flex flex-wrap gap-2 text-xs">
          <input
            type="date"
            aria-label={t('Date')}
            value={filters.date || data?.date || ''}
            onChange={(e) => setFilters({ ...filters, date: e.target.value })}
            className={inputClass}
          />
          <select
            aria-label={t('Branch')}
            value={filters.branchId}
            onChange={(e) => setFilters({ ...filters, branchId: e.target.value })}
            className={inputClass}
          >
            <option value="">{t('All branches')}</option>
            {branches.map((b) => (
              <option key={String(b.id)} value={String(b.id)}>{String(b.branch_name)}</option>
            ))}
          </select>
          <select
            aria-label={t('Department')}
            value={filters.departmentId}
            onChange={(e) => setFilters({ ...filters, departmentId: e.target.value })}
            className={inputClass}
          >
            <option value="">{t('All departments')}</option>
            {departments.map((d) => (
              <option key={String(d.id)} value={String(d.id)}>{String(d.department_name)}</option>
            ))}
          </select>
        </div>
      )}

      {data ? (
        <>
          {!isEmployeeSelf && <Theatre people={data.people} onChanged={load} />}

          {/* Employee Monthly Attendance Calendar & Meetings */}
          <Card className="p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <CalendarDays className="h-4 w-4 text-slate-700" />
                <h2 className="text-sm font-semibold text-slate-900">
                  {t('Monthly Attendance & Meetings Calendar')}
                </h2>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {tenant?.dataScope !== 'SELF' && data.people.length > 0 && (
                  <select
                    value={selectedEmpId}
                    onChange={(e) => setSelectedEmpId(e.target.value)}
                    className={inputClass}
                  >
                    {data.people.map((p) => (
                      <option key={p.id} value={String(p.id)}>
                        {p.full_name} ({p.employee_code})
                      </option>
                    ))}
                  </select>
                )}
                <input
                  type="month"
                  value={month}
                  onChange={(e) => setMonth(e.target.value)}
                  className={inputClass}
                />
              </div>
            </div>

            <div className="flex flex-wrap gap-2 text-[11px]">
              <span className="rounded-full bg-emerald-50 px-2.5 py-1 font-medium text-emerald-800">
                {t('Present')}: {monthSummary.PRESENT}
              </span>
              <span className="rounded-full bg-amber-50 px-2.5 py-1 font-medium text-amber-800">
                {t('Late')}: {monthSummary.LATE}
              </span>
              <span className="rounded-full bg-orange-50 px-2.5 py-1 font-medium text-orange-800">
                {t('Half Day')}: {monthSummary.HALF_DAY}
              </span>
              <span className="rounded-full bg-rose-50 px-2.5 py-1 font-medium text-rose-800">
                {t('Absent')}: {monthSummary.ABSENT}
              </span>
              <span className="rounded-full bg-blue-50 px-2.5 py-1 font-medium text-blue-800">
                {t('Leave')}: {monthSummary.LEAVE}
              </span>
              <span className="rounded-full bg-slate-100 px-2.5 py-1 font-medium text-slate-700">
                {t('Week Off / Holiday')}: {monthSummary.OFF}
              </span>
            </div>

            <div className="grid grid-cols-7 gap-1.5 text-center text-[11px] font-medium text-slate-500">
              {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d) => (
                <div key={d} className="py-1">{d}</div>
              ))}
            </div>

            <div className="grid grid-cols-7 gap-1.5">
              {calendarCells.map((cell, idx) => {
                if (!cell) return <div key={`pad-${idx}`} className="h-16 rounded-xl bg-slate-50/50" />;
                const day = dayMap.get(cell.dateStr);
                const dayMeets = meetingsByDate.get(cell.dateStr) || [];
                const styleKey = day
                  ? day.is_late && day.attendance_status === 'PRESENT'
                    ? 'LATE'
                    : day.attendance_status
                  : '';
                const st = DAY_STYLE[styleKey] || {
                  bg: 'bg-white border-slate-200 text-slate-700',
                  hover: 'hover:bg-slate-50 hover:ring-2 hover:ring-slate-300',
                  label: 'No Record',
                };

                return (
                  <div
                    key={cell.dateStr}
                    onMouseEnter={() => setHoveredDay({ date: cell.dateStr, day, meetings: dayMeets })}
                    onMouseLeave={() => setHoveredDay(null)}
                    className={`relative flex h-16 cursor-pointer flex-col justify-between rounded-xl border p-2 transition-all ${st.bg} ${st.hover}`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold">{cell.dayNum}</span>
                      {dayMeets.length > 0 && <Video className="h-3 w-3 text-blue-600" />}
                    </div>
                    <span className="truncate text-[10px] font-medium">
                      {day ? st.label : dayMeets.length > 0 ? `${dayMeets.length} Meeting` : '—'}
                    </span>
                  </div>
                );
              })}
            </div>

            {hoveredDay && (
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs text-slate-700">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="font-semibold text-slate-900">{hoveredDay.date}</p>
                  {hoveredDay.day ? (
                    <span className="font-medium">
                      {hoveredDay.day.attendance_status}
                      {hoveredDay.day.is_late ? ` (${t('Late')})` : ''} · {hoveredDay.day.working_hours} hrs
                      {hoveredDay.day.login_time
                        ? ` · ${formatInTimezone(hoveredDay.day.login_time, tenant?.timezone, { timeStyle: 'short' })}`
                        : ''}
                    </span>
                  ) : (
                    <span className="text-slate-500">{t('No attendance log')}</span>
                  )}
                </div>
                {hoveredDay.meetings.map((m) => (
                  <div key={m.id} className="mt-1.5 flex items-center justify-between rounded-lg bg-white px-2.5 py-1.5 border border-slate-200">
                    <span>
                      <strong>{m.title}</strong> ({m.start_time}{m.end_time ? ` - ${m.end_time}` : ''})
                    </span>
                    {m.meeting_link && (
                      <a
                        href={m.meeting_link}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 text-blue-600 hover:underline font-medium"
                      >
                        <ExternalLink className="h-3 w-3" /> {t('Join')}
                      </a>
                    )}
                  </div>
                ))}
              </div>
            )}

            {meetings.length > 0 && (
              <div className="border-t border-slate-100 pt-3">
                <p className="mb-2 text-xs font-semibold text-slate-900">{t('Scheduled Meetings')}</p>
                <div className="grid gap-2 sm:grid-cols-2">
                  {meetings.map((m) => (
                    <div key={m.id} className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs">
                      <div className="min-w-0">
                        <p className="truncate font-semibold text-slate-900">{m.title}</p>
                        <p className="text-[11px] text-slate-500">
                          {m.meeting_date} · {m.start_time}{m.end_time ? ` - ${m.end_time}` : ''}
                        </p>
                      </div>
                      {m.meeting_link && (
                        <a
                          href={m.meeting_link}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-slate-900 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-slate-800"
                        >
                          <Video className="h-3 w-3" /> {t('Join')}
                        </a>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </Card>

          {!isEmployeeSelf && (
            <section className="metal-dark rounded-2xl p-5 text-white shadow-2xl">
              <h2 className="mb-3 text-base font-semibold">{t('Last 14 days')}</h2>
              <StackedColumns
                title={t('People by attendance status, last 14 days')}
                series={[...STATUSES]}
                rows={data.trend.map((day) => ({
                  id: day.date,
                  label: formatDay(day.date),
                  values: { ...day } as unknown as Record<string, number>,
                }))}
              />
            </section>
          )}
        </>
      ) : (
        <div className="metal-dark h-96 animate-pulse rounded-2xl" />
      )}

      {/* Schedule Meeting Modal */}
      <Modal open={meetingOpen} onClose={() => setMeetingOpen(false)} title={t('Schedule Employee Meeting')}>
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            try {
              await api.post('/core/meetings', meetingForm);
              toast(t('Meeting scheduled & employees notified'), 'success');
              setMeetingOpen(false);
              setMeetingForm({
                title: '',
                meetingDate: new Date().toISOString().slice(0, 10),
                startTime: '11:00',
                endTime: '11:30',
                meetingLink: '',
                description: '',
                targetAll: true,
                attendeeUserIds: [],
              });
              loadCalendar();
            } catch (err) {
              toast(errorMessage(err, t('Failed to schedule meeting')), 'error');
            }
          }}
          className="space-y-3 text-xs"
        >
          <input
            required
            value={meetingForm.title}
            onChange={(e) => setMeetingForm({ ...meetingForm, title: e.target.value })}
            placeholder={t('Meeting Title (e.g. Monthly Townhall)')}
            className="w-full rounded-lg border border-slate-200 px-3 py-2"
          />
          <div className="grid grid-cols-3 gap-2">
            <input
              type="date"
              required
              value={meetingForm.meetingDate}
              onChange={(e) => setMeetingForm({ ...meetingForm, meetingDate: e.target.value })}
              className="rounded-lg border border-slate-200 px-2.5 py-2"
            />
            <input
              type="time"
              required
              value={meetingForm.startTime}
              onChange={(e) => setMeetingForm({ ...meetingForm, startTime: e.target.value })}
              className="rounded-lg border border-slate-200 px-2.5 py-2"
            />
            <input
              type="time"
              value={meetingForm.endTime}
              onChange={(e) => setMeetingForm({ ...meetingForm, endTime: e.target.value })}
              className="rounded-lg border border-slate-200 px-2.5 py-2"
            />
          </div>
          <input
            type="url"
            value={meetingForm.meetingLink}
            onChange={(e) => setMeetingForm({ ...meetingForm, meetingLink: e.target.value })}
            placeholder={t('Meeting Link (https://meet.google.com/...)')}
            className="w-full rounded-lg border border-slate-200 px-3 py-2"
          />
          <textarea
            rows={2}
            value={meetingForm.description}
            onChange={(e) => setMeetingForm({ ...meetingForm, description: e.target.value })}
            placeholder={t('Agenda / Notes (optional)')}
            className="w-full rounded-lg border border-slate-200 px-3 py-2"
          />

          <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 space-y-2">
            <label className="flex items-center gap-2 font-medium text-slate-800">
              <input
                type="checkbox"
                checked={meetingForm.targetAll}
                onChange={(e) => setMeetingForm({ ...meetingForm, targetAll: e.target.checked })}
              />
              {t('Send to All Employees')}
            </label>
            {!meetingForm.targetAll && (
              <>
                <div className="relative">
                  <Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                  <input
                    value={memberSearch}
                    onChange={(e) => setMemberSearch(e.target.value)}
                    placeholder={t('Search employee...')}
                    className="w-full rounded-lg border border-slate-200 bg-white py-1.5 pl-8 pr-2.5"
                  />
                </div>
                <div className="max-h-36 space-y-1 overflow-y-auto">
                  {members
                    .filter(
                      (m) =>
                        !memberSearch.trim() ||
                        m.full_name.toLowerCase().includes(memberSearch.toLowerCase()) ||
                        m.email.toLowerCase().includes(memberSearch.toLowerCase())
                    )
                    .map((m) => {
                      const checked = meetingForm.attendeeUserIds.includes(m.user_id);
                      return (
                        <label key={m.user_id} className="flex items-center gap-2 text-slate-700">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() =>
                              setMeetingForm((prev) => ({
                                ...prev,
                                attendeeUserIds: checked
                                  ? prev.attendeeUserIds.filter((id) => id !== m.user_id)
                                  : [...prev.attendeeUserIds, m.user_id],
                              }))
                            }
                          />
                          {m.full_name} ({m.email})
                        </label>
                      );
                    })}
                </div>
              </>
            )}
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setMeetingOpen(false)} className="rounded-lg border border-slate-200 px-3 py-2">
              {t('Cancel')}
            </button>
            <button type="submit" className="rounded-lg bg-slate-900 px-4 py-2 font-medium text-white">
              {t('Schedule & Notify')}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
