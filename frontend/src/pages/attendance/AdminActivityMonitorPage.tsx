import React, { useEffect, useMemo, useRef, useState } from 'react';
import { api, errorMessage } from '../../lib/api';
import { LiveStreamItem, startViewerSignaling } from '../../lib/screenShare';
import { useToast } from '../../context/ToastContext';
import { Badge, Card, PageHeader } from '../../components/ui';
import { Laptop, Maximize2, Monitor, RefreshCw, Search, Users, X } from 'lucide-react';

interface EmployeeOverview {
  employee_id: number;
  full_name: string;
  employee_code: string;
  branch_name: string | null;
  department_name: string | null;
  consent_given: boolean;
  tracking_active: boolean;
  consented_at: string | null;
  stopped_at: string | null;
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
  const [needsTap, setNeedsTap] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (el) {
      el.srcObject = stream;
      el.muted = true;
      el.play()
        .then(() => setNeedsTap(false))
        .catch(() => setNeedsTap(true));
    }
  }, [stream]);
  return (
    <div className="relative w-full h-full flex items-center justify-center">
      <video ref={ref} autoPlay playsInline muted className={className} style={style} />
      {needsTap && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            if (ref.current) {
              void ref.current.play().then(() => setNeedsTap(false)).catch(() => {});
            }
          }}
          className="absolute inset-0 flex items-center justify-center bg-black/60 text-white text-xs font-semibold"
        >
          Tap to Play Live Screen
        </button>
      )}
    </div>
  );
}

export function AdminActivityMonitorPage() {
  const { toast } = useToast();
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [employees, setEmployees] = useState<EmployeeOverview[]>([]);
  const [liveStreams, setLiveStreams] = useState<LiveStreamItem[]>([]);
  const [zoomedEmployeeId, setZoomedEmployeeId] = useState<number | null>(null);
  const [zoomScale, setZoomScale] = useState<number>(1);

  const zoomedScreen = useMemo(
    () => (zoomedEmployeeId ? liveStreams.find((s) => s.employeeId === zoomedEmployeeId) ?? null : null),
    [liveStreams, zoomedEmployeeId]
  );

  useEffect(() => {
    return startViewerSignaling(setLiveStreams);
  }, []);

  const loadOverview = async () => {
    setLoading(true);
    try {
      const { data } = await api.get('/activity-tracker/admin/overview');
      setEmployees(data.employees || []);
    } catch (err) {
      toast(errorMessage(err), 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadOverview();
  }, []);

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

  const activeConsentCount = useMemo(
    () => employees.filter((e) => e.tracking_active).length,
    [employees]
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title="Admin Live Screen Monitor"
        subtitle="Isolated Admin view for real-time Zoom/Meet-style laptop screen sharing across all employee OS apps. Zero storage used."
      />

      {/* Filter Bar + KPIs */}
      <div className="grid grid-cols-1 lg:grid-cols-4 gap-4">
        <Card className="p-4 lg:col-span-2 flex flex-wrap items-center justify-between gap-3">
          <div className="relative flex-1 min-w-[200px]">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search employee name or code..."
              className="pl-9 pr-3 py-2 rounded-xl border border-slate-200 text-sm w-full"
            />
          </div>
          <button
            type="button"
            onClick={loadOverview}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </Card>

        <Card className="p-4">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>Live Laptop Screens</span>
            <Monitor className="w-4 h-4 text-emerald-600" />
          </div>
          <p className="text-2xl font-bold text-slate-900 mt-1">{liveStreams.length}</p>
        </Card>

        <Card className="p-4">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>Consented Staff</span>
            <Users className="w-4 h-4 text-slate-700" />
          </div>
          <p className="text-2xl font-bold text-slate-900 mt-1">{activeConsentCount}</p>
        </Card>
      </div>

      {/* Live Laptop Screens Wall (Zoom/Meet Style · WebRTC) */}
      <Card className="p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <Monitor className="w-5 h-5 text-slate-900" />
            <div>
              <h2 className="font-semibold text-slate-900">
                Live Laptop Screens (Zoom / Meet Style)
              </h2>
              <p className="text-xs text-slate-500">
                Real-time peer-to-peer WebRTC stream showing all desktop apps (inside &amp; outside the web app). Zero storage.
              </p>
            </div>
          </div>
          <Badge variant="slate">0 MB Stored</Badge>
        </div>

        {liveStreams.length === 0 ? (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            <div className="rounded-md border border-slate-300 overflow-hidden bg-white shadow-sm flex flex-col">
              <div className="px-3.5 py-2 border-b border-slate-200 flex items-center justify-between bg-slate-50 text-xs text-slate-500">
                <span className="font-medium text-slate-700">Live Screen Wall (16:9)</span>
                <span>0 active</span>
              </div>
              <div className="aspect-video w-full bg-slate-950 flex flex-col items-center justify-center px-4 text-center text-xs text-slate-400">
                <Monitor className="w-7 h-7 mb-1.5 text-slate-500" />
                <p>Waiting for employees to click &ldquo;Share Live Screen&rdquo; on Laptop</p>
              </div>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            {liveStreams.map((sc) => (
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
                      {sc.employeeCode} · Live WebRTC Stream
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-slate-900 text-white text-[10px] font-medium">
                      <Laptop className="w-3 h-3" />
                      LAPTOP
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setZoomScale(1);
                        setZoomedEmployeeId(sc.employeeId);
                      }}
                      className="p-1.5 rounded text-slate-500 hover:text-slate-900 hover:bg-slate-200/70"
                      title="Expand & Zoom screen"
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
                  className="bg-slate-950 aspect-video w-full flex items-center justify-center cursor-pointer overflow-hidden relative"
                >
                  <span className="absolute top-2 right-2 z-10 px-1.5 py-0.5 rounded bg-red-600 text-white text-[10px] font-semibold tracking-wide">
                    LIVE
                  </span>
                  <span className="absolute bottom-2 left-2 z-10 px-2 py-0.5 rounded bg-black/75 text-white text-[11px] font-medium backdrop-blur-sm">
                    {sc.employeeName} ({sc.employeeCode})
                  </span>
                  {sc.stream ? (
                    <LiveVideo stream={sc.stream} className="w-full h-full object-contain" />
                  ) : (
                    <span className="text-xs text-slate-400">Connecting live stream...</span>
                  )}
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
                  {zoomedScreen.employeeName} ({zoomedScreen.employeeCode}) · LIVE LAPTOP
                </p>
                <p className="text-xs text-slate-500">
                  Real-time WebRTC screen stream · Zero storage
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
              ) : (
                <span className="text-sm text-slate-400 py-12">Connecting live stream...</span>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Employee Consent Status */}
      <Card className="p-5 space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="font-semibold text-slate-900">Employee Screen Share Consent Status</h2>
          <span className="text-xs text-slate-500">{filteredEmployees.length} employees</span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead>
              <tr className="border-b border-slate-200 text-xs uppercase text-slate-500">
                <th className="py-2.5 pr-4">Employee</th>
                <th className="py-2.5 pr-4">Consent Status</th>
                <th className="py-2.5">Live Stream</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredEmployees.map((emp) => {
                const isLive = liveStreams.some((s) => s.employeeId === emp.employee_id);
                return (
                  <tr key={emp.employee_id}>
                    <td className="py-3 pr-4">
                      <p className="font-medium text-slate-900">{emp.full_name}</p>
                      <p className="text-xs text-slate-500">
                        {emp.employee_code}
                        {emp.department_name ? ` · ${emp.department_name}` : ''}
                      </p>
                    </td>
                    <td className="py-3 pr-4">
                      {emp.tracking_active ? (
                        <Badge variant="emerald">Consent Active</Badge>
                      ) : emp.consent_given ? (
                        <Badge variant="slate">Stopped by Staff</Badge>
                      ) : (
                        <Badge variant="amber">Not Consented</Badge>
                      )}
                    </td>
                    <td className="py-3">
                      {isLive ? (
                        <Badge variant="emerald">LIVE NOW</Badge>
                      ) : (
                        <span className="text-xs text-slate-400">Offline</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}
