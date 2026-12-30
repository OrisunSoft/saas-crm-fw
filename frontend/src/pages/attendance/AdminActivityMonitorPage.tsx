import React, { useEffect, useMemo, useRef, useState } from 'react';
import { api, errorMessage } from '../../lib/api';
import { LiveStreamItem, startViewerSignaling } from '../../lib/screenShare';
import { useToast } from '../../context/ToastContext';
import { Badge, Card, PageHeader } from '../../components/ui';
import {
  Clock,
  Laptop,
  Maximize2,
  Monitor,
  PhoneCall,
  RefreshCw,
  Search,
  ShieldAlert,
  Smartphone,
  Trash2,
  Users,
  X,
} from 'lucide-react';

interface AppBreakdown {
  app_name: string;
  category: 'SOCIAL' | 'VIDEO' | 'WORK' | 'OTHER';
  total_minutes: number;
}

interface EmployeeOverview {
  employee_id: number;
  full_name: string;
  employee_code: string;
  branch_name: string | null;
  department_name: string | null;
  consent_given: boolean;
  app_usage_allowed: boolean;
  call_recording_allowed: boolean;
  tracking_active: boolean;
  consented_at: string | null;
  stopped_at: string | null;
  social_minutes: number;
  work_minutes: number;
  apps: AppBreakdown[];
}

interface AdminCallLog {
  id: number;
  employee_id: number;
  employee_name: string;
  employee_code: string;
  customer_name: string | null;
  phone_number: string;
  call_direction: 'OUTBOUND' | 'INBOUND';
  duration_seconds: number;
  started_at: string | null;
  ended_at: string | null;
  outcome: string | null;
  notes: string | null;
  recording_file: string | null;
  recorded_at: string;
}

interface LiveScreenItem {
  employeeId: number;
  employeeName: string;
  employeeCode: string;
  deviceType: string;
  imageDataUrl: string;
  capturedAt: string;
}

function resolveMediaUrl(filePath: string | null): string | null {
  if (!filePath) return null;
  if (/^https?:\/\//i.test(filePath)) return filePath;
  const apiBase = String(import.meta.env.VITE_API_URL || '').replace(/\/$/, '');
  return apiBase ? `${apiBase}${filePath}` : filePath;
}

function formatDuration(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function LiveVideo({
  stream,
  className,
  style,
}: {
  stream: MediaStream;
  className?: string;
  style?: React.CSSProperties;
}) {
  const ref = useRef<HTMLVideoElement | null>(null);
  useEffect(() => {
    const el = ref.current;
    if (el) {
      el.srcObject = stream;
      void el.play().catch(() => {});
    }
  }, [stream]);
  return <video ref={ref} autoPlay playsInline muted className={className} style={style} />;
}

export function AdminActivityMonitorPage() {
  const { toast } = useToast();
  const [date, setDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [employees, setEmployees] = useState<EmployeeOverview[]>([]);
  const [calls, setCalls] = useState<AdminCallLog[]>([]);
  const [liveScreens, setLiveScreens] = useState<LiveScreenItem[]>([]);
  const [liveStreams, setLiveStreams] = useState<LiveStreamItem[]>([]);
  const [autoRefreshScreens, setAutoRefreshScreens] = useState(true);
  const [zoomedEmployeeId, setZoomedEmployeeId] = useState<number | null>(null);
  const [zoomScale, setZoomScale] = useState<number>(1);

  type CombinedScreen = {
    employeeId: number;
    employeeName: string;
    employeeCode: string;
    deviceType: string;
    stream: MediaStream | null;
    imageDataUrl: string | null;
    capturedAt: string;
    isWebRtc: boolean;
  };

  const combinedScreens = useMemo<CombinedScreen[]>(() => {
    const map = new Map<number, CombinedScreen>();
    for (const s of liveScreens) {
      map.set(s.employeeId, {
        employeeId: s.employeeId,
        employeeName: s.employeeName,
        employeeCode: s.employeeCode,
        deviceType: s.deviceType,
        stream: null,
        imageDataUrl: s.imageDataUrl,
        capturedAt: s.capturedAt,
        isWebRtc: false,
      });
    }
    for (const st of liveStreams) {
      map.set(st.employeeId, {
        employeeId: st.employeeId,
        employeeName: st.employeeName,
        employeeCode: st.employeeCode,
        deviceType: st.deviceType,
        stream: st.stream,
        imageDataUrl: null,
        capturedAt: new Date().toISOString(),
        isWebRtc: true,
      });
    }
    return [...map.values()];
  }, [liveScreens, liveStreams]);

  const zoomedScreen = useMemo(
    () => (zoomedEmployeeId ? combinedScreens.find((s) => s.employeeId === zoomedEmployeeId) ?? null : null),
    [combinedScreens, zoomedEmployeeId]
  );

  useEffect(() => {
    return startViewerSignaling(setLiveStreams);
  }, []);

  const loadLiveScreens = async () => {
    try {
      const { data } = await api.get('/activity-tracker/admin/live-screens');
      setLiveScreens(data.screens || []);
    } catch {
      // ignore background poll errors
    }
  };

  const loadOverview = async (targetDate = date) => {
    setLoading(true);
    try {
      const [overviewRes, screensRes] = await Promise.all([
        api.get('/activity-tracker/admin/overview', { params: { date: targetDate } }),
        api.get('/activity-tracker/admin/live-screens'),
      ]);
      setEmployees(overviewRes.data.employees || []);
      setCalls(overviewRes.data.calls || []);
      setLiveScreens(screensRes.data.screens || []);
    } catch (err) {
      toast(errorMessage(err), 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadOverview(date);
  }, [date]);

  useEffect(() => {
    if (!autoRefreshScreens) return;
    const id = window.setInterval(() => {
      void loadLiveScreens();
    }, 5000);
    return () => window.clearInterval(id);
  }, [autoRefreshScreens]);

  const deleteCall = async (id: number) => {
    if (!window.confirm('Delete this sales call recording permanently?')) return;
    try {
      await api.delete(`/activity-tracker/admin/calls/${id}`);
      toast('Call recording deleted', 'success');
      setCalls((prev) => prev.filter((c) => c.id !== id));
    } catch (err) {
      toast(errorMessage(err), 'error');
    }
  };

  const filteredEmployees = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return employees;
    return employees.filter(
      (e) =>
        e.full_name.toLowerCase().includes(q) ||
        e.employee_code.toLowerCase().includes(q) ||
        (e.department_name || '').toLowerCase().includes(q)
    );
  }, [employees, search]);

  const filteredCalls = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return calls;
    return calls.filter(
      (c) =>
        c.employee_name.toLowerCase().includes(q) ||
        (c.customer_name || '').toLowerCase().includes(q) ||
        c.phone_number.toLowerCase().includes(q)
    );
  }, [calls, search]);

  const kpis = useMemo(() => {
    const activeCount = employees.filter((e) => e.tracking_active).length;
    const socialMins = employees.reduce((s, e) => s + Number(e.social_minutes || 0), 0);
    const workMins = employees.reduce((s, e) => s + Number(e.work_minutes || 0), 0);
    return { activeCount, socialMins, workMins, callsCount: calls.length };
  }, [employees, calls]);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Admin App Usage & Sales Call Monitor"
        subtitle="Isolated Admin view for consented employee mobile app usage (Instagram, Facebook, YouTube, Work) and sales call recordings."
      />

      {/* Filter Bar */}
      <Card className="p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search employee or phone..."
              className="pl-9 pr-3 py-2 rounded-xl border border-slate-200 text-sm w-60"
            />
          </div>
          <input
            type="date"
            value={date}
            onChange={(e) => setDate(e.target.value)}
            className="px-3 py-2 rounded-xl border border-slate-200 text-sm bg-white"
          />
        </div>
        <button
          type="button"
          onClick={() => loadOverview(date)}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 text-sm font-medium text-slate-700 hover:bg-slate-50"
        >
          <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </Card>

      {/* KPIs */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <Card className="p-4">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>Consented Active Staff</span>
            <Users className="w-4 h-4 text-slate-700" />
          </div>
          <p className="text-2xl font-bold text-slate-900 mt-1">{kpis.activeCount}</p>
        </Card>
        <Card className="p-4">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>Social / Video (IG, FB, YT)</span>
            <ShieldAlert className="w-4 h-4 text-amber-600" />
          </div>
          <p className="text-2xl font-bold text-slate-900 mt-1">{kpis.socialMins} min</p>
        </Card>
        <Card className="p-4">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>Work App Time</span>
            <Smartphone className="w-4 h-4 text-emerald-600" />
          </div>
          <p className="text-2xl font-bold text-slate-900 mt-1">{kpis.workMins} min</p>
        </Card>
        <Card className="p-4">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>Recorded Sales Calls</span>
            <PhoneCall className="w-4 h-4 text-slate-700" />
          </div>
          <p className="text-2xl font-bold text-slate-900 mt-1">{kpis.callsCount}</p>
        </Card>
      </div>

      {/* Live 10-Second Employee Screens (Zero Storage / RAM-only) */}
      <Card className="p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <Monitor className="w-5 h-5 text-slate-900" />
            <div>
              <h2 className="font-semibold text-slate-900">
                Live Employee Screens (10s Snapshots)
              </h2>
              <p className="text-xs text-slate-500">
                RAM-only preview updated every 10s from Laptop, Desktop &amp; Mobile logins. Zero disk/database storage used.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <Badge variant="slate">0 MB Stored</Badge>
            <label className="inline-flex items-center gap-1.5 text-xs text-slate-700 cursor-pointer select-none px-2.5 py-1.5 rounded-lg border border-slate-200 bg-slate-50">
              <input
                type="checkbox"
                checked={autoRefreshScreens}
                onChange={(e) => setAutoRefreshScreens(e.target.checked)}
                className="rounded border-slate-300 text-slate-900"
              />
              Auto-refresh (5s)
            </label>
          </div>
        </div>

        {combinedScreens.length === 0 ? (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            <div className="rounded-md border border-slate-300 overflow-hidden bg-white shadow-sm flex flex-col">
              <div className="px-3.5 py-2 border-b border-slate-200 flex items-center justify-between bg-slate-50 text-xs text-slate-500">
                <span className="font-medium text-slate-700">Live Screen Wall (Zoom / Meet Style)</span>
                <span>0 active</span>
              </div>
              <div className="aspect-video w-full bg-slate-950 flex flex-col items-center justify-center px-4 text-center text-xs text-slate-400">
                <Monitor className="w-7 h-7 mb-1.5 text-slate-500" />
                <p>Waiting for employees to share live screen</p>
              </div>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            {combinedScreens.map((sc) => (
              <div
                key={sc.employeeId}
                className="rounded-md border border-slate-300 overflow-hidden bg-white shadow-sm flex flex-col"
              >
                <div className="px-3.5 py-2 border-b border-slate-200 flex items-center justify-between gap-2 bg-slate-50">
                  <div className="min-w-0">
                    <p className="font-semibold text-sm text-slate-900 truncate">
                      {sc.employeeName}
                    </p>
                    <p className="text-[11px] text-slate-500">
                      {sc.employeeCode} · {sc.isWebRtc ? 'Live WebRTC Stream' : new Date(sc.capturedAt).toLocaleTimeString()}
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-slate-900 text-white text-[10px] font-medium">
                      {sc.deviceType === 'MOBILE' || sc.deviceType === 'TABLET' ? (
                        <Smartphone className="w-3 h-3" />
                      ) : (
                        <Laptop className="w-3 h-3" />
                      )}
                      {sc.deviceType}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setZoomScale(1);
                        setZoomedEmployeeId(sc.employeeId);
                      }}
                      className="p-1.5 rounded text-slate-500 hover:text-slate-900 hover:bg-slate-200/70"
                      title="Expand screen"
                    >
                      <Maximize2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
                <div
                  onClick={() => {
                    setZoomScale(1);
                    setZoomedEmployeeId(sc.employeeId);
                  }}
                  className="bg-slate-950 w-full flex items-center justify-center cursor-pointer overflow-hidden relative p-2 min-h-[210px]"
                >
                  <span className={`absolute top-2 right-2 z-10 px-1.5 py-0.5 rounded text-white text-[10px] font-semibold tracking-wide ${sc.isWebRtc ? 'bg-red-600' : 'bg-emerald-600/90'}`}>
                    {sc.isWebRtc ? 'LIVE' : '10s LIVE'}
                  </span>
                  <span className="absolute bottom-2 left-2 z-10 px-2 py-0.5 rounded bg-black/75 text-white text-[11px] font-medium backdrop-blur-sm">
                    {sc.employeeName} ({sc.employeeCode})
                  </span>
                  <div
                    className={
                      sc.deviceType === 'MOBILE'
                        ? 'aspect-[9/16] h-64 rounded border border-slate-700 bg-black overflow-hidden flex items-center justify-center'
                        : 'aspect-video w-full rounded border border-slate-800 bg-black overflow-hidden flex items-center justify-center'
                    }
                  >
                    {sc.stream ? (
                      <LiveVideo stream={sc.stream} className="w-full h-full object-contain" />
                    ) : sc.imageDataUrl ? (
                      <img
                        src={sc.imageDataUrl}
                        alt={`${sc.employeeName} screen`}
                        className="w-full h-full object-contain"
                      />
                    ) : (
                      <span className="text-xs text-slate-400">Connecting live stream...</span>
                    )}
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>

      {zoomedScreen && (
        <div
          className="fixed inset-0 z-50 bg-black/85 flex items-center justify-center p-4"
          onClick={() => setZoomedEmployeeId(null)}
        >
          <div
            className="bg-white rounded-2xl max-w-6xl w-full overflow-hidden shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 py-3 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="font-semibold text-slate-900">
                  {zoomedScreen.employeeName} ({zoomedScreen.employeeCode}) · {zoomedScreen.deviceType}
                </p>
                <p className="text-xs text-slate-500">
                  Live 10s snapshot · Updated {new Date(zoomedScreen.capturedAt).toLocaleTimeString()} · RAM-only
                </p>
              </div>
              <div className="flex items-center gap-1.5">
                {[1, 1.25, 1.5, 2].map((z) => (
                  <button
                    key={z}
                    type="button"
                    onClick={() => setZoomScale(z)}
                    className={`px-2 py-1 rounded text-xs font-medium border ${
                      zoomScale === z
                        ? 'bg-slate-900 text-white border-slate-900'
                        : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    {Math.round(z * 100)}%
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => setZoomedEmployeeId(null)}
                  className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 ml-1"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>
            <div className="bg-black overflow-auto max-h-[82vh] flex items-center justify-center p-2">
              {zoomedScreen.stream ? (
                <LiveVideo
                  stream={zoomedScreen.stream}
                  style={{ transform: `scale(${zoomScale})`, transformOrigin: 'top center' }}
                  className="max-h-[78vh] w-auto object-contain transition-transform duration-150"
                />
              ) : zoomedScreen.imageDataUrl ? (
                <img
                  src={zoomedScreen.imageDataUrl}
                  alt={zoomedScreen.employeeName}
                  style={{ transform: `scale(${zoomScale})`, transformOrigin: 'top center' }}
                  className="max-h-[78vh] w-auto object-contain transition-transform duration-150"
                />
              ) : (
                <span className="text-sm text-slate-400 py-12">Connecting live stream...</span>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Employee App Usage Breakdown */}
      <Card className="p-5 space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="font-semibold text-slate-900">Employee App Usage &amp; Consent Status</h2>
          <span className="text-xs text-slate-500">{filteredEmployees.length} employees</span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead>
              <tr className="border-b border-slate-200 text-xs uppercase text-slate-500">
                <th className="py-2.5 pr-4">Employee</th>
                <th className="py-2.5 pr-4">Consent Status</th>
                <th className="py-2.5 pr-4">Social / Video</th>
                <th className="py-2.5 pr-4">Work Apps</th>
                <th className="py-2.5">App Breakdown</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredEmployees.map((emp) => (
                <tr key={emp.employee_id} className="align-top">
                  <td className="py-3 pr-4">
                    <p className="font-medium text-slate-900">{emp.full_name}</p>
                    <p className="text-xs text-slate-500">
                      {emp.employee_code}
                      {emp.department_name ? ` · ${emp.department_name}` : ''}
                    </p>
                  </td>
                  <td className="py-3 pr-4">
                    {emp.tracking_active ? (
                      <Badge variant="emerald">Tracking Active</Badge>
                    ) : emp.consent_given ? (
                      <Badge variant="slate">Stopped by Staff</Badge>
                    ) : (
                      <Badge variant="amber">Not Consented</Badge>
                    )}
                  </td>
                  <td className="py-3 pr-4 font-semibold text-amber-700">
                    {emp.social_minutes} min
                  </td>
                  <td className="py-3 pr-4 font-semibold text-emerald-700">
                    {emp.work_minutes} min
                  </td>
                  <td className="py-3">
                    {emp.apps.length === 0 ? (
                      <span className="text-xs text-slate-400">No usage synced</span>
                    ) : (
                      <div className="flex flex-wrap gap-1.5">
                        {emp.apps.map((a, idx) => (
                          <span
                            key={`${emp.employee_id}-${idx}`}
                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-xs border ${
                              a.category === 'SOCIAL' || a.category === 'VIDEO'
                                ? 'bg-amber-50 border-amber-200 text-amber-800'
                                : a.category === 'WORK'
                                  ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                                  : 'bg-slate-50 border-slate-200 text-slate-700'
                            }`}
                          >
                            <span>{a.app_name}:</span>
                            <strong>{a.total_minutes}m</strong>
                          </span>
                        ))}
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      {/* Sales Call Recordings */}
      <Card className="p-5 space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="font-semibold text-slate-900">Sales Call Logs &amp; Audio Recordings</h2>
          <span className="text-xs text-slate-500">{filteredCalls.length} calls</span>
        </div>

        {filteredCalls.length === 0 ? (
          <p className="text-sm text-slate-500 py-4">No sales calls recorded for {date}.</p>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {filteredCalls.map((c) => {
              const src = resolveMediaUrl(c.recording_file);
              return (
                <div
                  key={c.id}
                  className="rounded-xl border border-slate-200 p-4 space-y-2.5 bg-white"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="font-semibold text-slate-900 text-sm">
                        {c.customer_name || 'Lead'} · {c.phone_number}
                      </p>
                      <p className="text-xs text-slate-500">
                        Rep: <strong>{c.employee_name}</strong> ({c.employee_code})
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => deleteCall(c.id)}
                      className="p-1.5 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50"
                      title="Delete call recording"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <Badge variant={c.call_direction === 'OUTBOUND' ? 'slate' : 'emerald'}>
                      {c.call_direction}
                    </Badge>
                    <span className="inline-flex items-center gap-1 text-slate-600">
                      <Clock className="w-3.5 h-3.5" />
                      {formatDuration(c.duration_seconds)}
                    </span>
                    {c.outcome && <Badge variant="slate">{c.outcome}</Badge>}
                    <span className="text-slate-400 ml-auto">
                      {c.started_at && c.ended_at
                        ? `${new Date(c.started_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })} → ${new Date(c.ended_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}`
                        : new Date(c.recorded_at).toLocaleTimeString([], {
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                    </span>
                  </div>

                  {c.notes && <p className="text-xs text-slate-600 bg-slate-50 p-2 rounded-lg">{c.notes}</p>}

                  {src ? (
                    <audio controls src={src} className="w-full h-9" />
                  ) : (
                    <p className="text-xs text-slate-400 italic">No audio attachment uploaded</p>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </Card>
    </div>
  );
}
