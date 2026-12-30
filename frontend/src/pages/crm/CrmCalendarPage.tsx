import React, { useEffect, useMemo, useState } from 'react';
import { api, errorMessage } from '../../lib/api';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { Badge, Card, Modal, PageHeader } from '../../components/ui';
import { formatCurrencyINR, localDay } from '../../lib/format';
import {
  Calendar as CalendarIcon,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  CreditCard,
  Plus,
  Phone,
  Users,
  Video,
} from 'lucide-react';

interface ShiftRow {
  id: number;
  shift_name: string;
  start_time: string;
  end_time: string;
  weekly_offs: string;
}

const WEEKDAYS = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'] as const;

function toHourNum(timeStr: string): number {
  const [h] = String(timeStr || '09:00').split(':').map(Number);
  return Number.isFinite(h) ? h : 9;
}

function buildHoursFromShifts(shifts: ShiftRow[]): number[] {
  if (shifts.length === 0) return [];
  const start = Math.min(...shifts.map((s) => toHourNum(s.start_time)));
  const end = Math.max(...shifts.map((s) => toHourNum(s.end_time)));
  const hours: number[] = [];
  if (end >= start) {
    for (let h = start; h <= end; h++) hours.push(h);
  } else {
    // Night shift wrapping past midnight
    for (let h = start; h < 24; h++) hours.push(h);
    for (let h = 0; h <= end; h++) hours.push(h);
  }
  return hours;
}

export function CrmCalendarPage() {
  const { tenant, hasModule, hasPermission } = useAuth();
  const { toast } = useToast();
  const canManage = hasPermission('crm.manage');
  const hasAttendance = hasModule('attendance');
  const hasEmployee = hasModule('employee');

  const todayStr = localDay(tenant?.timezone);
  const [selectedDate, setSelectedDate] = useState(todayStr);
  const [viewMonth, setViewMonth] = useState(() => {
    const [y, m] = todayStr.split('-').map(Number);
    return { year: y, month: m - 1 };
  });

  const [meetings, setMeetings] = useState<Record<string, unknown>[]>([]);
  const [tasks, setTasks] = useState<Record<string, unknown>[]>([]);
  const [leads, setLeads] = useState<Record<string, unknown>[]>([]);
  const [invoices, setInvoices] = useState<Record<string, unknown>[]>([]);
  const [clients, setClients] = useState<Record<string, unknown>[]>([]);
  const [projects, setProjects] = useState<Record<string, unknown>[]>([]);
  const [shifts, setShifts] = useState<ShiftRow[]>([]);
  const [holidays, setHolidays] = useState<Record<string, unknown>[]>([]);
  const [leaves, setLeaves] = useState<Record<string, unknown>[]>([]);
  const [employees, setEmployees] = useState<Record<string, unknown>[]>([]);

  const [meetingModal, setMeetingModal] = useState(false);
  const [meetingForm, setMeetingForm] = useState({
    meetingTitle: '',
    clientId: '',
    projectId: '',
    meetingDate: todayStr,
    startTime: '10:00',
    endTime: '11:00',
    location: '',
    meetingLink: '',
    agenda: '',
  });

  const [taskModal, setTaskModal] = useState(false);
  const [taskForm, setTaskForm] = useState({
    projectId: '',
    taskTitle: '',
    priority: 'MEDIUM',
    dueDate: todayStr,
    estimatedHours: 2,
  });

  const loadAll = async () => {
    try {
      const coreAndCrm = await Promise.all([
        api.get('/crm/meetings'),
        api.get('/crm/tasks'),
        api.get('/crm/leads'),
        api.get('/crm/invoices'),
        api.get('/crm/clients'),
        api.get('/crm/projects'),
        api.get('/core/shifts').catch(() => ({ data: [] })),
      ]);

      setMeetings(coreAndCrm[0].data || []);
      setTasks(coreAndCrm[1].data || []);
      setLeads(coreAndCrm[2].data || []);
      setInvoices(coreAndCrm[3].data || []);
      setClients(coreAndCrm[4].data || []);
      setProjects(coreAndCrm[5].data || []);
      setShifts(coreAndCrm[6].data || []);

      // Only call attendance/employee APIs if enabled by Super Admin
      if (hasAttendance) {
        const [holRes, lvRes] = await Promise.all([
          api.get('/attendance/holidays').catch(() => ({ data: [] })),
          api.get('/attendance/leave-requests').catch(() => ({ data: [] })),
        ]);
        setHolidays(holRes.data || []);
        setLeaves((lvRes.data || []).filter((l: Record<string, unknown>) => l.approval_status === 'APPROVED'));
      } else {
        setHolidays([]);
        setLeaves([]);
      }

      if (hasEmployee) {
        const empRes = await api.get('/employees').catch(() => ({ data: [] }));
        setEmployees(empRes.data || []);
      } else {
        setEmployees([]);
      }
    } catch (err) {
      toast(errorMessage(err, 'Could not load calendar'), 'error');
    }
  };

  useEffect(() => {
    loadAll();
  }, [hasAttendance, hasEmployee]);

  // Calendar Grid Days
  const calendarDays = useMemo(() => {
    const first = new Date(Date.UTC(viewMonth.year, viewMonth.month, 1));
    const startDow = first.getUTCDay();
    const daysInMonth = new Date(Date.UTC(viewMonth.year, viewMonth.month + 1, 0)).getUTCDate();
    const cells: (string | null)[] = [];
    for (let i = 0; i < startDow; i++) cells.push(null);
    for (let d = 1; d <= daysInMonth; d++) {
      cells.push(
        `${viewMonth.year}-${String(viewMonth.month + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`
      );
    }
    return cells;
  }, [viewMonth]);

  const monthLabel = new Date(Date.UTC(viewMonth.year, viewMonth.month, 1)).toLocaleDateString(
    'en-IN',
    { month: 'long', year: 'numeric', timeZone: 'UTC' }
  );

  // Index items by YYYY-MM-DD
  const byDate = useMemo(() => {
    const map = new Map<
      string,
      {
        meetings: Record<string, unknown>[];
        tasks: Record<string, unknown>[];
        followups: Record<string, unknown>[];
        invoices: Record<string, unknown>[];
        holidays: Record<string, unknown>[];
      }
    >();
    const ensure = (dt: string) => {
      if (!map.has(dt)) {
        map.set(dt, { meetings: [], tasks: [], followups: [], invoices: [], holidays: [] });
      }
      return map.get(dt)!;
    };

    for (const m of meetings) {
      if (m.meeting_date) ensure(String(m.meeting_date).slice(0, 10)).meetings.push(m);
    }
    for (const tk of tasks) {
      if (tk.due_date) ensure(String(tk.due_date).slice(0, 10)).tasks.push(tk);
    }
    for (const l of leads) {
      if (l.next_followup) ensure(String(l.next_followup).slice(0, 10)).followups.push(l);
    }
    for (const inv of invoices) {
      if (inv.due_date && Number(inv.balance_due) > 0) {
        ensure(String(inv.due_date).slice(0, 10)).invoices.push(inv);
      }
    }
    for (const h of holidays) {
      if (h.holiday_date) ensure(String(h.holiday_date).slice(0, 10)).holidays.push(h);
    }
    return map;
  }, [meetings, tasks, leads, invoices, holidays]);

  const dayData = byDate.get(selectedDate) || {
    meetings: [],
    tasks: [],
    followups: [],
    invoices: [],
    holidays: [],
  };

  const selectedDow = WEEKDAYS[new Date(`${selectedDate}T00:00:00Z`).getUTCDay()];
  const dayLeaves = leaves.filter((lv) => {
    const s = String(lv.start_date || '').slice(0, 10);
    const e = String(lv.end_date || '').slice(0, 10);
    return selectedDate >= s && selectedDate <= e;
  });

  const officeHours = useMemo(() => buildHoursFromShifts(shifts), [shifts]);

  const openScheduleForHour = (hour: number) => {
    const hh = String(hour).padStart(2, '0');
    const hhNext = String((hour + 1) % 24).padStart(2, '0');
    setMeetingForm({
      ...meetingForm,
      meetingDate: selectedDate,
      startTime: `${hh}:00`,
      endTime: `${hhNext}:00`,
    });
    setMeetingModal(true);
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="CRM Calendar & Daily Schedule"
        subtitle="Click any date to see office hours, meetings, tasks due, follow-ups, and team availability"
        actions={
          canManage && (
            <div className="flex flex-wrap gap-2">
              <button
                onClick={() => {
                  setTaskForm({ ...taskForm, dueDate: selectedDate });
                  setTaskModal(true);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-2 border border-slate-200 bg-white rounded-lg text-xs font-medium hover:bg-slate-50"
              >
                <Plus className="w-3.5 h-3.5" /> Add Task
              </button>
              <button
                onClick={() => {
                  setMeetingForm({ ...meetingForm, meetingDate: selectedDate });
                  setMeetingModal(true);
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-slate-900 text-white rounded-lg text-xs font-medium hover:bg-slate-800"
              >
                <Video className="w-3.5 h-3.5" /> Schedule Meeting
              </button>
            </div>
          )
        }
      />

      <div className="grid grid-cols-1 xl:grid-cols-[1.35fr_1fr] gap-5 items-start">
        {/* Monthly Calendar */}
        <Card className="p-4">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
              <CalendarIcon className="w-4 h-4 text-slate-600" />
              {monthLabel}
            </h2>
            <div className="flex items-center gap-1.5 text-xs">
              <button
                onClick={() =>
                  setViewMonth((v) =>
                    v.month === 0 ? { year: v.year - 1, month: 11 } : { ...v, month: v.month - 1 }
                  )
                }
                className="p-1.5 rounded-lg border border-slate-200 hover:bg-slate-50"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <button
                onClick={() => {
                  const [y, m] = todayStr.split('-').map(Number);
                  setViewMonth({ year: y, month: m - 1 });
                  setSelectedDate(todayStr);
                }}
                className="px-2.5 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 font-medium"
              >
                Today
              </button>
              <button
                onClick={() =>
                  setViewMonth((v) =>
                    v.month === 11 ? { year: v.year + 1, month: 0 } : { ...v, month: v.month + 1 }
                  )
                }
                className="p-1.5 rounded-lg border border-slate-200 hover:bg-slate-50"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div className="grid grid-cols-7 gap-1 text-center text-[11px] font-semibold text-slate-400 mb-1.5">
            {WEEKDAYS.map((d) => (
              <div key={d} className="py-1">
                {d}
              </div>
            ))}
          </div>

          <div className="grid grid-cols-7 gap-1">
            {calendarDays.map((dt, idx) => {
              if (!dt) return <div key={`empty-${idx}`} className="h-20 rounded-lg bg-slate-50/50" />;
              const info = byDate.get(dt);
              const isSelected = dt === selectedDate;
              const isToday = dt === todayStr;
              const dayNum = Number(dt.slice(8, 10));
              const totalEvents =
                (info?.meetings.length || 0) +
                (info?.tasks.length || 0) +
                (info?.followups.length || 0) +
                (info?.invoices.length || 0);

              return (
                <button
                  key={dt}
                  type="button"
                  onClick={() => setSelectedDate(dt)}
                  className={`h-20 p-1.5 rounded-xl border text-left flex flex-col justify-between transition-all ${
                    isSelected
                      ? 'border-slate-900 bg-slate-900 text-white shadow-sm'
                      : isToday
                      ? 'border-blue-300 bg-blue-50/40 hover:border-blue-400'
                      : 'border-slate-200 bg-white hover:border-slate-300'
                  }`}
                >
                  <div className="flex items-center justify-between w-full">
                    <span className="text-xs font-semibold">{dayNum}</span>
                    {info && info.holidays.length > 0 && (
                      <span className="w-2 h-2 rounded-full bg-amber-400" title="Holiday" />
                    )}
                  </div>
                  {totalEvents > 0 && (
                    <div className="flex flex-wrap gap-1">
                      {info!.meetings.length > 0 && (
                        <span className="px-1 py-0.5 rounded text-[9px] font-medium bg-indigo-500/20 text-indigo-700">
                          {info!.meetings.length}M
                        </span>
                      )}
                      {info!.tasks.length > 0 && (
                        <span className="px-1 py-0.5 rounded text-[9px] font-medium bg-emerald-500/20 text-emerald-700">
                          {info!.tasks.length}T
                        </span>
                      )}
                      {info!.followups.length > 0 && (
                        <span className="px-1 py-0.5 rounded text-[9px] font-medium bg-amber-500/20 text-amber-700">
                          {info!.followups.length}F
                        </span>
                      )}
                      {info!.invoices.length > 0 && (
                        <span className="px-1 py-0.5 rounded text-[9px] font-medium bg-rose-500/20 text-rose-700">
                          {info!.invoices.length}₹
                        </span>
                      )}
                    </div>
                  )}
                </button>
              );
            })}
          </div>
        </Card>

        {/* Selected Date Agenda & Office Hours */}
        <div className="space-y-4">
          <Card className="p-4 space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">
                  {selectedDate} ({selectedDow})
                </h3>
                <p className="text-xs text-slate-500">
                  {shifts.length > 0
                    ? shifts
                        .map(
                          (s) =>
                            `${s.shift_name}: ${String(s.start_time).slice(0, 5)}–${String(s.end_time).slice(0, 5)}`
                        )
                        .join(' • ')
                    : 'No shifts configured in Organization Setup'}
                </p>
              </div>
              {dayData.holidays.length > 0 && (
                <Badge variant="amber">{String(dayData.holidays[0].holiday_name)}</Badge>
              )}
            </div>

            {/* Connected Module Signals (only shown if enabled by Super Admin) */}
            {(hasAttendance || hasEmployee) && (
              <div className="flex flex-wrap gap-2 pt-2 border-t border-slate-100 text-[11px]">
                {hasAttendance && (
                  <span className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-slate-100 text-slate-700">
                    <Clock className="w-3 h-3" />
                    {dayLeaves.length} on approved leave
                  </span>
                )}
                {hasEmployee && (
                  <span className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-slate-100 text-slate-700">
                    <Users className="w-3 h-3" />
                    {employees.length} staff in directory
                  </span>
                )}
              </div>
            )}
          </Card>

          {/* Office Hour Slots + Scheduled Meetings */}
          <Card className="p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                Office Hours &amp; Meetings
              </h4>
              <span className="text-[11px] text-slate-400">
                {dayData.meetings.length} scheduled
              </span>
            </div>

            {officeHours.length === 0 ? (
              <p className="text-xs text-slate-500">
                Configure a shift in Organization &amp; Shifts to see hourly office slots.
              </p>
            ) : (
              <div className="divide-y divide-slate-100 max-h-64 overflow-y-auto pr-1">
                {officeHours.map((hr) => {
                  const slotMeetings = dayData.meetings.filter(
                    (m) => toHourNum(String(m.start_time)) === hr
                  );
                  return (
                    <div key={hr} className="py-2 flex items-start justify-between gap-3 text-xs">
                      <span className="w-12 font-mono text-slate-400 shrink-0">
                        {String(hr).padStart(2, '0')}:00
                      </span>
                      <div className="flex-1 space-y-1">
                        {slotMeetings.map((m) => (
                          <div
                            key={String(m.id)}
                            className="px-2.5 py-1.5 rounded-lg bg-indigo-50 border border-indigo-200 text-indigo-950 flex items-center justify-between gap-2"
                          >
                            <div className="min-w-0">
                              <p className="font-semibold truncate">{String(m.meeting_title)}</p>
                              <p className="text-[11px] text-indigo-700 truncate">
                                {String(m.start_time).slice(0, 5)} • {String(m.client_name || 'Internal')}
                                {m.location ? ` • ${String(m.location)}` : ''}
                              </p>
                            </div>
                            {Boolean(m.meeting_link) && (
                              <a
                                href={String(m.meeting_link)}
                                target="_blank"
                                rel="noreferrer"
                                className="shrink-0 inline-flex items-center gap-1 px-2 py-1 rounded-md bg-indigo-600 text-white text-[10px] font-medium hover:bg-indigo-700"
                              >
                                <Video className="w-3 h-3" /> Join
                              </a>
                            )}
                          </div>
                        ))}
                      </div>
                      {canManage && (
                        <button
                          onClick={() => openScheduleForHour(hr)}
                          className="text-[11px] text-slate-500 hover:text-slate-900 shrink-0"
                        >
                          + Book
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </Card>

          {/* Tasks Due Today */}
          <Card className="p-4 space-y-2.5">
            <div className="flex items-center justify-between">
              <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                Tasks Due ({dayData.tasks.length})
              </h4>
            </div>
            {dayData.tasks.length === 0 ? (
              <p className="text-xs text-slate-400">No project tasks due on {selectedDate}.</p>
            ) : (
              <div className="space-y-2 text-xs">
                {dayData.tasks.map((tk) => (
                  <div
                    key={String(tk.id)}
                    className="flex items-center justify-between gap-2 p-2.5 rounded-lg border border-slate-200"
                  >
                    <div className="min-w-0">
                      <p className="font-medium text-slate-900 truncate">{String(tk.task_title)}</p>
                      <p className="text-[11px] text-slate-500">{String(tk.project_name)}</p>
                    </div>
                    {canManage ? (
                      <select
                        value={String(tk.status)}
                        onChange={async (e) => {
                          await api.patch(`/crm/tasks/${tk.id}`, { status: e.target.value });
                          toast('Task updated', 'success');
                          loadAll();
                        }}
                        className="border border-slate-200 rounded px-2 py-1 text-[11px] bg-white"
                      >
                        <option value="TODO">TODO</option>
                        <option value="IN_PROGRESS">IN_PROGRESS</option>
                        <option value="REVIEW">REVIEW</option>
                        <option value="COMPLETED">COMPLETED</option>
                      </select>
                    ) : (
                      <Badge>{String(tk.status)}</Badge>
                    )}
                  </div>
                ))}
              </div>
            )}
          </Card>

          {/* Lead Follow-ups & Invoice Due Dates */}
          {(dayData.followups.length > 0 || dayData.invoices.length > 0) && (
            <Card className="p-4 space-y-2.5 text-xs">
              <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                Follow-ups &amp; Invoices Due
              </h4>
              {dayData.followups.map((l) => (
                <div key={`f-${l.id}`} className="flex items-center justify-between p-2 rounded-lg bg-amber-50 border border-amber-200">
                  <div>
                    <p className="font-medium text-amber-950">{String(l.company_name)}</p>
                    <p className="text-[11px] text-amber-800">{String(l.contact_person || 'Lead follow-up')}</p>
                  </div>
                  {Boolean(l.phone) && (
                    <a
                      href={`tel:${String(l.phone).replace(/[^+\d]/g, '')}`}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded bg-white border border-amber-300 text-amber-900"
                    >
                      <Phone className="w-3 h-3" /> Call
                    </a>
                  )}
                </div>
              ))}
              {dayData.invoices.map((inv) => (
                <div key={`i-${inv.id}`} className="flex items-center justify-between p-2 rounded-lg bg-rose-50 border border-rose-200">
                  <div className="flex items-center gap-2">
                    <CreditCard className="w-3.5 h-3.5 text-rose-600" />
                    <span className="font-medium text-rose-950">
                      #{String(inv.invoice_number)} • {String(inv.client_name)}
                    </span>
                  </div>
                  <span className="font-semibold text-rose-700">
                    {formatCurrencyINR(Number(inv.balance_due))}
                  </span>
                </div>
              ))}
            </Card>
          )}
        </div>
      </div>

      {/* Schedule Meeting Modal */}
      <Modal open={meetingModal} onClose={() => setMeetingModal(false)} title="Schedule Meeting">
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            await api.post('/crm/meetings', {
              ...meetingForm,
              clientId: meetingForm.clientId ? Number(meetingForm.clientId) : null,
              projectId: meetingForm.projectId ? Number(meetingForm.projectId) : null,
            });
            toast('Meeting scheduled', 'success');
            setMeetingModal(false);
            setMeetingForm({ ...meetingForm, meetingTitle: '', meetingLink: '', location: '', agenda: '' });
            loadAll();
          }}
          className="space-y-3 text-xs"
        >
          <input
            required
            value={meetingForm.meetingTitle}
            onChange={(e) => setMeetingForm({ ...meetingForm, meetingTitle: e.target.value })}
            placeholder="Meeting Title"
            className="w-full border border-slate-200 rounded-lg px-3 py-2"
          />
          <select
            value={meetingForm.clientId}
            onChange={(e) => setMeetingForm({ ...meetingForm, clientId: e.target.value })}
            className="w-full border border-slate-200 rounded-lg px-3 py-2"
          >
            <option value="">Internal / No Client</option>
            {clients.map((c) => (
              <option key={String(c.id)} value={String(c.id)}>
                {String(c.company_name)}
              </option>
            ))}
          </select>
          <div className="grid grid-cols-3 gap-2">
            <input
              type="date"
              required
              value={meetingForm.meetingDate}
              onChange={(e) => setMeetingForm({ ...meetingForm, meetingDate: e.target.value })}
              className="border border-slate-200 rounded-lg px-2 py-2"
            />
            <input
              type="time"
              required
              value={meetingForm.startTime}
              onChange={(e) => setMeetingForm({ ...meetingForm, startTime: e.target.value })}
              className="border border-slate-200 rounded-lg px-2 py-2"
            />
            <input
              type="time"
              value={meetingForm.endTime}
              onChange={(e) => setMeetingForm({ ...meetingForm, endTime: e.target.value })}
              className="border border-slate-200 rounded-lg px-2 py-2"
            />
          </div>
          <input
            type="url"
            value={meetingForm.meetingLink}
            onChange={(e) => setMeetingForm({ ...meetingForm, meetingLink: e.target.value })}
            placeholder="Join Link (Google Meet, Zoom, Teams URL)"
            className="w-full border border-slate-200 rounded-lg px-3 py-2"
          />
          <input
            value={meetingForm.location}
            onChange={(e) => setMeetingForm({ ...meetingForm, location: e.target.value })}
            placeholder="Location (optional, e.g. Conference Room / Online)"
            className="w-full border border-slate-200 rounded-lg px-3 py-2"
          />
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setMeetingModal(false)} className="px-3 py-2 border border-slate-200 rounded-lg">
              Cancel
            </button>
            <button type="submit" className="px-4 py-2 bg-slate-900 text-white rounded-lg font-medium">
              Save Meeting
            </button>
          </div>
        </form>
      </Modal>

      {/* Add Task Modal */}
      <Modal open={taskModal} onClose={() => setTaskModal(false)} title="Add CRM Task">
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            await api.post('/crm/tasks', {
              ...taskForm,
              projectId: Number(taskForm.projectId),
            });
            toast('Task added', 'success');
            setTaskModal(false);
            setTaskForm({ ...taskForm, taskTitle: '' });
            loadAll();
          }}
          className="space-y-3 text-xs"
        >
          <select
            required
            value={taskForm.projectId}
            onChange={(e) => setTaskForm({ ...taskForm, projectId: e.target.value })}
            className="w-full border border-slate-200 rounded-lg px-3 py-2"
          >
            <option value="">Select Project...</option>
            {projects.map((p) => (
              <option key={String(p.id)} value={String(p.id)}>
                {String(p.project_name)}
              </option>
            ))}
          </select>
          <input
            required
            value={taskForm.taskTitle}
            onChange={(e) => setTaskForm({ ...taskForm, taskTitle: e.target.value })}
            placeholder="Task Title"
            className="w-full border border-slate-200 rounded-lg px-3 py-2"
          />
          <div className="grid grid-cols-2 gap-2">
            <input
              type="date"
              required
              value={taskForm.dueDate}
              onChange={(e) => setTaskForm({ ...taskForm, dueDate: e.target.value })}
              className="border border-slate-200 rounded-lg px-3 py-2"
            />
            <input
              type="number"
              min={0}
              step="0.5"
              value={taskForm.estimatedHours}
              onChange={(e) => setTaskForm({ ...taskForm, estimatedHours: Number(e.target.value) })}
              placeholder="Est. Hours"
              className="border border-slate-200 rounded-lg px-3 py-2"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setTaskModal(false)} className="px-3 py-2 border border-slate-200 rounded-lg">
              Cancel
            </button>
            <button type="submit" className="inline-flex items-center gap-1 px-4 py-2 bg-slate-900 text-white rounded-lg font-medium">
              <CheckCircle2 className="w-3.5 h-3.5" /> Add Task
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
