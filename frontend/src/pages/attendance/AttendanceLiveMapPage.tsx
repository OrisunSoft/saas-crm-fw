import React, { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  Globe,
  MapPin,
  Navigation,
  Plane,
  RefreshCw,
  Route,
  Search,
  Smartphone,
  Users,
  Wifi,
  WifiOff,
  X,
  Zap,
} from 'lucide-react';
import { Avatar } from '../../components/EmployeeCard';
import { Card, PageHeader } from '../../components/ui';
import { useAuth } from '../../context/AuthContext';
import { api } from '../../lib/api';
import { formatInTimezone } from '../../lib/format';
import { t } from '../../lib/i18n';

interface TravelAlert {
  id: number;
  employee_id: number;
  full_name?: string;
  employee_code?: string;
  department_name?: string | null;
  branch_name?: string | null;
  alert_type: 'IMPOSSIBLE_TRAVEL' | 'DEVICE_CHANGE' | 'BOTH';
  prev_device_name: string | null;
  curr_device_name: string | null;
  distance_km: number;
  elapsed_minutes: number;
  speed_kmh: number;
  source: 'PUNCH' | 'LIVE_GPS';
  status?: 'OPEN' | 'CONFIRMED' | 'DISMISSED';
  created_at: string;
}

interface LiveEmployee {
  session_id: number;
  employee_id: number;
  full_name: string;
  employee_code: string;
  phone: string | null;
  branch_name: string | null;
  branch_address: string | null;
  department_name: string | null;
  designation_name: string | null;
  profile_photo: string | null;
  is_live: boolean;
  login_time: string;
  last_heartbeat: string;
  latitude: number | null;
  longitude: number | null;
  last_location_at: string | null;
  battery_level: number | null;
  battery_charging: boolean | null;
  device_type: string | null;
  device_name: string | null;
  network_type: string | null;
  signal_bars: number | null;
  offline_toggles: number;
  distance_km: number;
  straight_km?: number;
  open_alert: TravelAlert | null;
  trail: { lat: number; lng: number; at: string }[];
}

const INDIA_CENTER: [number, number] = [22.5937, 78.9629];

function signalPercent(bars: number | null, networkType: string | null): number | null {
  if (networkType === 'OFFLINE') return 0;
  if (bars === null || !Number.isFinite(bars)) return networkType ? 100 : null;
  const clamped = Math.max(0, Math.min(4, Math.round(bars)));
  return clamped * 25;
}

function BatteryGauge({
  level,
  charging,
  deviceType,
}: {
  level: number | null;
  charging: boolean | null;
  deviceType: string | null;
}) {
  if (deviceType === 'iPhone') {
    return (
      <span className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-700">
        <Smartphone className="h-3 w-3 text-slate-600" />
        iPhone
      </span>
    );
  }

  const hasLevel = level !== null && Number.isFinite(level);
  const pct = hasLevel ? Math.max(0, Math.min(100, Math.round(level!))) : 0;
  const fillColor = !hasLevel
    ? '#cbd5e1'
    : pct < 20
      ? '#ef4444'
      : pct < 50
        ? '#f59e0b'
        : '#10b981';

  return (
    <span
      className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[10px] font-semibold text-slate-700"
      title={hasLevel ? `Battery ${pct}%${charging ? ' (Charging)' : ''}` : 'Battery level unavailable'}
    >
      {/* CSS Battery Icon */}
      <span className="inline-flex items-center">
        <span className="relative flex h-3.5 w-6 items-center rounded-[3px] border-[1.5px] border-slate-500 bg-white p-[1.5px]">
          <span
            className="h-full rounded-[1.5px] transition-all duration-300"
            style={{
              width: hasLevel ? `${Math.max(10, pct)}%` : '0%',
              backgroundColor: fillColor,
            }}
          />
          {charging && (
            <Zap className="absolute left-1/2 top-1/2 h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 fill-amber-400 text-amber-500" />
          )}
        </span>
        <span className="h-1.5 w-[2px] rounded-r-[1px] bg-slate-500" />
      </span>
      <span className="tabular-nums">{hasLevel ? `${pct}%` : 'N/A'}</span>
    </span>
  );
}

function NetworkSignalBadge({
  networkType,
  signalBars,
  offlineToggles,
}: {
  networkType: string | null;
  signalBars: number | null;
  offlineToggles: number;
}) {
  const isOffline = networkType === 'OFFLINE';
  const isWifi = (networkType || '').toLowerCase().includes('wi-fi');
  const bars = signalBars !== null && Number.isFinite(signalBars) ? Math.max(0, Math.min(4, signalBars)) : isOffline ? 0 : networkType ? 4 : 0;
  const pct = signalPercent(signalBars, networkType);
  const barColor = bars <= 1 ? 'bg-rose-500' : bars === 2 ? 'bg-amber-500' : 'bg-emerald-500';
  const shortNet = networkType === 'Wi-Fi / Online' ? 'Wi-Fi' : networkType || '--';

  return (
    <span className="inline-flex items-center gap-1.5">
      <span
        className={`inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[10px] font-semibold ${
          isOffline
            ? 'border-rose-200 bg-rose-50 text-rose-700'
            : 'border-slate-200 bg-slate-50 text-slate-700'
        }`}
        title={networkType ? `Network: ${networkType}${pct !== null ? ` (${pct}%)` : ''}` : 'Network status'}
      >
        {isOffline ? (
          <WifiOff className="h-3 w-3 text-rose-600" />
        ) : isWifi ? (
          <Wifi className="h-3 w-3 text-emerald-600" />
        ) : (
          <span className="inline-flex h-3 items-end gap-[1.5px]">
            {[1, 2, 3, 4].map((b) => (
              <span
                key={b}
                className={`w-[2.5px] rounded-[1px] ${b <= bars ? barColor : 'bg-slate-300'}`}
                style={{ height: `${b * 2.5 + 2}px` }}
              />
            ))}
          </span>
        )}
        <span className="tabular-nums">
          {shortNet}
          {pct !== null ? ` ${pct}%` : ''}
        </span>
      </span>
      {offlineToggles > 0 && (
        <span
          className="inline-flex items-center gap-1 rounded-md border border-amber-200 bg-amber-50 px-1.5 py-0.5 text-[10px] font-semibold text-amber-700"
          title={`Offline / Airplane-mode toggles during shift: ${offlineToggles}`}
        >
          <Plane className="h-3 w-3" />
          {offlineToggles}x
        </span>
      )}
    </span>
  );
}

export function AttendanceLiveMapPage() {
  const { tenant } = useAuth();
  const mapRef = useRef<HTMLDivElement>(null);
  const mapObj = useRef<L.Map | null>(null);
  const layerGroup = useRef<L.LayerGroup | null>(null);
  const [people, setPeople] = useState<LiveEmployee[]>([]);
  const [alerts, setAlerts] = useState<TravelAlert[]>([]);
  const [fences, setFences] = useState<
    {
      id: number;
      fence_name: string;
      latitude: number;
      longitude: number;
      radius_meters: number;
      fence_shape?: string;
      points?: { lat: number; lng: number }[] | null;
      is_active: boolean;
    }[]
  >([]);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'LIVE' | 'FLAGGED'>('ALL');
  const [mobileTab, setMobileTab] = useState<'map' | 'staff'>('map');
  const [loading, setLoading] = useState(true);
  const didInitialFit = useRef(false);

  const filteredPeople = people.filter((p) => {
    if (statusFilter === 'LIVE' && !p.is_live) return false;
    if (statusFilter === 'FLAGGED' && !p.open_alert) return false;
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      p.full_name.toLowerCase().includes(q) ||
      p.employee_code.toLowerCase().includes(q) ||
      (p.branch_name || '').toLowerCase().includes(q)
    );
  });

  const selectedEmployee = selectedId !== null ? people.find((p) => p.employee_id === selectedId) || null : null;

  const load = async () => {
    try {
      const [mapRes, alertRes, fenceRes] = await Promise.all([
        api.get('/attendance/live-map'),
        api.get('/attendance/travel-alerts?status=OPEN').catch(() => ({ data: [] })),
        api.get('/attendance/geofences').catch(() => ({ data: [] })),
      ]);
      setPeople(mapRes.data || []);
      setAlerts(alertRes.data || []);
      setFences(fenceRes.data || []);
    } finally {
      setLoading(false);
    }
  };

  const resolveAlert = async (alertId: number, status: 'CONFIRMED' | 'DISMISSED') => {
    await api.put(`/attendance/travel-alerts/${alertId}`, { status });
    await load();
  };

  useEffect(() => {
    load();
    const timer = setInterval(load, 15000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!mapRef.current || mapObj.current) return;
    const map = L.map(mapRef.current, {
      center: INDIA_CENTER,
      zoom: 5,
      zoomControl: true,
    });

    // Satellite Imagery + State/City/Road Labels
    L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', {
      attribution: 'Esri World Imagery',
      maxZoom: 19,
    }).addTo(map);
    L.tileLayer(
      'https://services.arcgisonline.com/ArcGIS/rest/services/Reference/World_Transportation/MapServer/tile/{z}/{y}/{x}',
      { maxZoom: 19, opacity: 0.7 }
    ).addTo(map);
    L.tileLayer(
      'https://services.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}',
      { maxZoom: 19, opacity: 0.95 }
    ).addTo(map);

    layerGroup.current = L.layerGroup().addTo(map);
    mapObj.current = map;

    const ro = new ResizeObserver(() => {
      map.invalidateSize();
    });
    ro.observe(mapRef.current);

    return () => {
      ro.disconnect();
      map.remove();
      mapObj.current = null;
      layerGroup.current = null;
    };
  }, []);

  useEffect(() => {
    if (mobileTab === 'map') {
      const id = setTimeout(() => mapObj.current?.invalidateSize(), 120);
      return () => clearTimeout(id);
    }
  }, [mobileTab]);

  useEffect(() => {
    const group = layerGroup.current;
    const map = mapObj.current;
    if (!group || !map) return;
    group.clearLayers();

    // Draw office geofence squares/circles
    fences
      .filter((f) => f.is_active)
      .forEach((f) => {
        if (f.fence_shape === 'SQUARE' && f.points && f.points.length >= 3) {
          L.polygon(
            f.points.map((pt) => [pt.lat, pt.lng] as [number, number]),
            { color: '#38bdf8', weight: 2, fillColor: '#0ea5e9', fillOpacity: 0.18 }
          )
            .bindTooltip(`Office: ${f.fence_name}`)
            .addTo(group);
        } else {
          L.circle([Number(f.latitude), Number(f.longitude)], {
            radius: Number(f.radius_meters),
            color: '#38bdf8',
            weight: 2,
            fillColor: '#0ea5e9',
            fillOpacity: 0.14,
          })
            .bindTooltip(`Office: ${f.fence_name} (${f.radius_meters}m)`)
            .addTo(group);
        }
      });

    const withCoords = people.filter((p) => p.latitude !== null && p.longitude !== null);

    withCoords.forEach((p) => {
      const lat = p.latitude!;
      const lng = p.longitude!;
      const isSelected = p.employee_id === selectedId;
      const initials = p.full_name
        .split(' ')
        .map((w) => w[0])
        .slice(0, 2)
        .join('')
        .toUpperCase();

      const avatarHtml = p.profile_photo
        ? `<img src="${p.profile_photo}" style="width:100%;height:100%;object-fit:cover;border-radius:9999px;" />`
        : `<span style="font-size:12px;font-weight:700;color:#fff;">${initials}</span>`;

      const ringColor = isSelected ? '#38bdf8' : p.open_alert ? '#ef4444' : p.is_live ? '#10b981' : '#f59e0b';
      const dotColor = p.open_alert ? '#ef4444' : p.is_live ? '#10b981' : '#f59e0b';

      const icon = L.divIcon({
        className: 'custom-emp-pin',
        iconSize: [44, 44],
        iconAnchor: [22, 22],
        html: `
          <div style="
            width:44px;height:44px;border-radius:9999px;
            background:#1d1d1f;
            border:3px solid ${ringColor};
            box-shadow:0 4px 14px rgba(0,0,0,0.45);
            display:flex;align-items:center;justify-content:center;
            position:relative;overflow:visible;
          ">
            <div style="width:38px;height:38px;border-radius:9999px;overflow:hidden;display:flex;align-items:center;justify-content:center;">
              ${avatarHtml}
            </div>
            <span style="
              position:absolute;bottom:-2px;right:-2px;
              width:12px;height:12px;border-radius:9999px;
              background:${dotColor};border:2px solid #fff;
            "></span>
          </div>
        `,
      });

      const deviceHtml =
        p.device_type === 'iPhone'
          ? `<div style="margin-top:6px;display:inline-flex;align-items:center;gap:5px;padding:2px 7px;border-radius:6px;background:#f1f5f9;border:1px solid #cbd5e1;font-size:11px;color:#334155;font-weight:600;">iPhone</div>`
          : (() => {
              const hasLvl = p.battery_level !== null && Number.isFinite(p.battery_level);
              const pct = hasLvl ? Math.max(0, Math.min(100, Math.round(p.battery_level!))) : 0;
              const col = !hasLvl ? '#cbd5e1' : pct < 20 ? '#ef4444' : pct < 50 ? '#f59e0b' : '#10b981';
              return `
                <div style="margin-top:6px;display:inline-flex;align-items:center;gap:6px;padding:2px 7px;border-radius:6px;background:#f8fafc;border:1px solid #e2e8f0;font-size:11px;color:#334155;font-weight:600;">
                  <span style="display:inline-flex;align-items:center;">
                    <span style="width:22px;height:12px;border:1.5px solid #64748b;border-radius:3px;padding:1.5px;background:#fff;display:flex;align-items:center;">
                      <span style="height:100%;width:${hasLvl ? Math.max(10, pct) : 0}%;background:${col};border-radius:1.5px;"></span>
                    </span>
                    <span style="width:2px;height:6px;background:#64748b;border-radius:0 1px 1px 0;"></span>
                  </span>
                  <span>${hasLvl ? `${pct}%${p.battery_charging ? ' ⚡' : ''}` : 'N/A'}</span>
                </div>
              `;
            })();

      const netHtml = (() => {
        const net = p.network_type === 'Wi-Fi / Online' ? 'Wi-Fi' : p.network_type || '--';
        const bars = p.signal_bars ?? (p.network_type === 'OFFLINE' ? 0 : p.network_type ? 4 : 0);
        const pct = signalPercent(p.signal_bars, p.network_type);
        const barCol = bars <= 1 ? '#ef4444' : bars === 2 ? '#f59e0b' : '#10b981';
        const barsSvg = [1, 2, 3, 4]
          .map(
            (b) =>
              `<span style="width:2.5px;height:${b * 2.5 + 2}px;border-radius:1px;background:${b <= bars ? barCol : '#cbd5e1'};"></span>`
          )
          .join('');
        const offHtml =
          p.offline_toggles > 0
            ? `<span style="padding:2px 6px;border-radius:6px;background:#fffbeb;border:1px solid #fde68a;color:#b45309;font-size:10px;font-weight:600;">✈ ${p.offline_toggles}x offline</span>`
            : '';
        return `<div style="margin-top:4px;display:flex;flex-wrap:wrap;align-items:center;gap:5px;"><span style="display:inline-flex;align-items:center;gap:5px;padding:2px 7px;border-radius:6px;background:#f8fafc;border:1px solid #e2e8f0;font-size:11px;color:#334155;font-weight:600;"><span style="display:inline-flex;align-items:flex-end;gap:1.5px;height:12px;">${barsSvg}</span><span>${net}${pct !== null ? ` ${pct}%` : ''}</span></span>${offHtml}</div>`;
      })();

      const alertHtml = p.open_alert
        ? `<div style="margin-top:6px;padding:6px 8px;border-radius:6px;background:#fef2f2;border:1px solid #fecaca;color:#991b1b;font-size:10px;line-height:1.4;">
            <div style="font-weight:700;">⚠ ${p.open_alert.alert_type === 'BOTH' ? 'Impossible Travel + Device Switch' : p.open_alert.alert_type === 'IMPOSSIBLE_TRAVEL' ? 'Impossible Travel' : 'Device Switch'}</div>
            <div>${Number(p.open_alert.distance_km).toFixed(1)} km in ${Math.max(1, Math.round(Number(p.open_alert.elapsed_minutes)))} min (${Math.round(Number(p.open_alert.speed_kmh))} km/h)</div>
            ${p.open_alert.prev_device_name || p.open_alert.curr_device_name ? `<div>${p.open_alert.prev_device_name || 'Prev'} → ${p.open_alert.curr_device_name || 'New'}</div>` : ''}
          </div>`
        : '';

      const locLabel = [p.branch_name, p.branch_address, 'India'].filter(Boolean).join(', ');
      const marker = L.marker([lat, lng], { icon }).addTo(group);
      marker.bindPopup(`
        <div style="font-family:Inter,sans-serif;min-width:200px;">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">
            <span style="font-weight:700;font-size:13px;color:#1d1d1f;">${p.full_name}</span>
            <span style="font-size:10px;font-weight:700;padding:2px 6px;border-radius:9999px;background:${p.is_live ? '#ecfdf5' : '#fffbeb'};color:${p.is_live ? '#047857' : '#b45309'};">
              ${p.is_live ? 'LIVE' : 'LAST LOCATION'}
            </span>
          </div>
          <div style="font-size:11px;color:#6a6a6f;margin-top:2px;">${p.designation_name || p.department_name || p.employee_code}</div>
          <div style="font-size:11px;color:#515154;margin-top:2px;">${locLabel}</div>
          <div style="font-size:10px;color:#6a6a6f;margin-top:2px;font-family:monospace;">
            ${lat.toFixed(5)}, ${lng.toFixed(5)}
          </div>
          <div style="margin-top:6px;font-size:11px;color:#059669;font-weight:600;">
            Distance Travelled: ${p.distance_km.toFixed(2)} km
          </div>
          ${deviceHtml}
          ${netHtml}
          ${alertHtml}
        </div>
      `);
      marker.on('click', () => setSelectedId(p.employee_id));

      if (isSelected && p.trail.length > 1) {
        L.polyline(
          p.trail.map((pt) => [pt.lat, pt.lng] as [number, number]),
          { color: '#38bdf8', weight: 4, opacity: 0.9 }
        ).addTo(group);
      }
    });

    if (!didInitialFit.current && selectedId === null && mapObj.current) {
      const coords = people
        .filter((p) => p.latitude !== null && p.longitude !== null)
        .map((p) => [p.latitude!, p.longitude!] as [number, number]);
      if (coords.length > 0) {
        didInitialFit.current = true;
        if (coords.length === 1) {
          mapObj.current.setView(coords[0], 14);
        } else {
          mapObj.current.fitBounds(L.latLngBounds(coords), { padding: [48, 48], maxZoom: 15 });
        }
      }
    }
  }, [people, fences, selectedId]);

  const flyToEmployee = (p: LiveEmployee) => {
    setSelectedId(p.employee_id);
    setMobileTab('map');
    if (mapObj.current && p.latitude !== null && p.longitude !== null) {
      setTimeout(() => {
        mapObj.current?.invalidateSize();
        mapObj.current?.flyTo([p.latitude!, p.longitude!], 16, { duration: 1.0 });
      }, 60);
    }
  };

  const fitAllEmployees = () => {
    setSelectedId(null);
    if (!mapObj.current) return;
    const coords = people
      .filter((p) => p.latitude !== null && p.longitude !== null)
      .map((p) => [p.latitude!, p.longitude!] as [number, number]);
    if (coords.length === 0) {
      mapObj.current.flyTo(INDIA_CENTER, 5, { duration: 1.0 });
    } else if (coords.length === 1) {
      mapObj.current.flyTo(coords[0], 14, { duration: 1.0 });
    } else {
      mapObj.current.fitBounds(L.latLngBounds(coords), { padding: [48, 48], maxZoom: 15 });
    }
  };

  const resetIndiaView = () => {
    setSelectedId(null);
    mapObj.current?.flyTo(INDIA_CENTER, 5, { duration: 1.0 });
  };

  return (
    <div className="space-y-4">
      <PageHeader
        title={t('Live Satellite Map')}
        subtitle={t('Track checked-in managers and employees across India with live km travelled')}
        actions={
          <div className="flex flex-wrap gap-2">
            <button
              onClick={fitAllEmployees}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium ${
                selectedId === null
                  ? 'border-slate-900 bg-slate-900 text-white'
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              <Users className="h-3.5 w-3.5" /> {t('All Employees')}
            </button>
            <button
              onClick={resetIndiaView}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              <Globe className="h-3.5 w-3.5" /> {t('India Overview')}
            </button>
            <button
              onClick={load}
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-slate-800"
            >
              <RefreshCw className="h-3.5 w-3.5" /> {t('Refresh')}
            </button>
          </div>
        }
      />

      {alerts.length > 0 && (
        <Card className="border-rose-200 bg-rose-50/70 p-3">
          <div className="mb-2 flex items-center justify-between">
            <span className="inline-flex items-center gap-1.5 text-xs font-bold text-rose-800">
              <AlertTriangle className="h-4 w-4 text-rose-600" />
              {t('Impossible Travel & Device Switch Alerts')} ({alerts.length})
            </span>
          </div>
          <div className="grid gap-2 md:grid-cols-2">
            {alerts.map((a) => (
              <div
                key={a.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-rose-200 bg-white px-3 py-2 text-xs"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="font-semibold text-slate-900">{a.full_name || `#${a.employee_id}`}</span>
                    <span className="rounded bg-rose-100 px-1.5 py-0.5 text-[10px] font-bold text-rose-700">
                      {a.alert_type === 'BOTH'
                        ? t('IMPOSSIBLE TRAVEL + DEVICE SWITCH')
                        : a.alert_type === 'IMPOSSIBLE_TRAVEL'
                          ? t('IMPOSSIBLE TRAVEL')
                          : t('DEVICE SWITCH')}
                    </span>
                  </div>
                  <p className="mt-0.5 text-[11px] text-slate-600">
                    {Number(a.distance_km).toFixed(1)} km in {Math.max(1, Math.round(Number(a.elapsed_minutes)))} min ({Math.round(Number(a.speed_kmh))} km/h)
                    {(a.prev_device_name || a.curr_device_name) && (
                      <span className="ml-1.5 font-medium text-slate-800">
                        • {a.prev_device_name || 'Prev'} → {a.curr_device_name || 'New'}
                      </span>
                    )}
                  </p>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => resolveAlert(a.id, 'CONFIRMED')}
                    className="inline-flex items-center gap-1 rounded-md bg-rose-600 px-2 py-1 text-[11px] font-semibold text-white hover:bg-rose-700"
                  >
                    <Check className="h-3 w-3" /> {t('Confirm Flag')}
                  </button>
                  <button
                    type="button"
                    onClick={() => resolveAlert(a.id, 'DISMISSED')}
                    className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-600 hover:bg-slate-50"
                  >
                    <X className="h-3 w-3" /> {t('Dismiss')}
                  </button>
                </div>
              </div>
            ))}
          </div>
        </Card>
      )}

      {/* Mobile & Tablet Switcher */}
      <div className="flex items-center justify-between gap-2 lg:hidden">
        <div className="inline-flex rounded-xl border border-slate-200 bg-slate-100 p-1 text-xs">
          <button
            type="button"
            onClick={() => setMobileTab('map')}
            className={`rounded-lg px-3 py-1.5 font-medium transition-colors ${
              mobileTab === 'map' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
            }`}
          >
            {t('Map View')}
          </button>
          <button
            type="button"
            onClick={() => setMobileTab('staff')}
            className={`rounded-lg px-3 py-1.5 font-medium transition-colors ${
              mobileTab === 'staff' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
            }`}
          >
            {t('Staff List')} ({filteredPeople.length})
          </button>
        </div>
        {selectedEmployee && mobileTab === 'map' && (
          <button
            type="button"
            onClick={fitAllEmployees}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700"
          >
            <ArrowLeft className="h-3.5 w-3.5" /> {t('All')}
          </button>
        )}
      </div>

      <div className="flex flex-col gap-4 lg:grid lg:h-[calc(100dvh-10.5rem)] lg:min-h-[500px] lg:grid-cols-[360px_1fr]">
        <Card
          className={`min-h-0 flex-col overflow-hidden p-3 ${
            mobileTab === 'staff' ? 'flex h-[calc(100dvh-14rem)] min-h-[380px]' : 'hidden'
          } lg:flex lg:h-full`}
        >
          {selectedEmployee ? (
            <div className="flex min-h-0 flex-1 flex-col overflow-y-auto pr-0.5">
              <div className="mb-3 flex items-center justify-between border-b border-slate-100 pb-2">
                <button
                  type="button"
                  onClick={fitAllEmployees}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  <ArrowLeft className="h-3.5 w-3.5" /> {t('All Employees')}
                </button>
                <span
                  className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                    selectedEmployee.is_live ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-700'
                  }`}
                >
                  {selectedEmployee.is_live ? t('LIVE TRACKING') : t('LAST LOCATION')}
                </span>
              </div>

              <div className="flex items-center gap-3">
                <Avatar
                  name={selectedEmployee.full_name}
                  photo={selectedEmployee.profile_photo}
                  className="h-12 w-12 shrink-0 text-sm"
                />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-bold text-slate-900">{selectedEmployee.full_name}</p>
                  <p className="truncate text-xs text-slate-500">
                    {selectedEmployee.employee_code}
                    {selectedEmployee.designation_name ? ` • ${selectedEmployee.designation_name}` : ''}
                  </p>
                  <p className="truncate text-xs text-slate-500">
                    {selectedEmployee.branch_name || selectedEmployee.department_name || '—'}
                  </p>
                </div>
              </div>

              {selectedEmployee.open_alert && (
                <div className="mt-3 rounded-xl border border-rose-200 bg-rose-50 p-2.5 text-xs text-rose-800">
                  <div className="flex items-center gap-1.5 font-bold">
                    <AlertTriangle className="h-3.5 w-3.5 text-rose-600" />
                    {selectedEmployee.open_alert.alert_type === 'BOTH'
                      ? t('Impossible Travel + Device Switch')
                      : selectedEmployee.open_alert.alert_type === 'IMPOSSIBLE_TRAVEL'
                        ? t('Impossible Travel')
                        : t('Device Switch')}
                  </div>
                  <p className="mt-1 text-[11px]">
                    {Number(selectedEmployee.open_alert.distance_km).toFixed(1)} km in{' '}
                    {Math.max(1, Math.round(Number(selectedEmployee.open_alert.elapsed_minutes)))} min (
                    {Math.round(Number(selectedEmployee.open_alert.speed_kmh))} km/h)
                  </p>
                  {(selectedEmployee.open_alert.prev_device_name || selectedEmployee.open_alert.curr_device_name) && (
                    <p className="mt-0.5 text-[11px] font-medium">
                      {selectedEmployee.open_alert.prev_device_name || 'Prev'} →{' '}
                      {selectedEmployee.open_alert.curr_device_name || 'New'}
                    </p>
                  )}
                  <div className="mt-2 flex gap-1.5">
                    <button
                      type="button"
                      onClick={() => resolveAlert(selectedEmployee.open_alert!.id, 'CONFIRMED')}
                      className="inline-flex items-center gap-1 rounded-md bg-rose-600 px-2 py-1 text-[11px] font-semibold text-white hover:bg-rose-700"
                    >
                      <Check className="h-3 w-3" /> {t('Confirm Flag')}
                    </button>
                    <button
                      type="button"
                      onClick={() => resolveAlert(selectedEmployee.open_alert!.id, 'DISMISSED')}
                      className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-600 hover:bg-slate-50"
                    >
                      <X className="h-3 w-3" /> {t('Dismiss')}
                    </button>
                  </div>
                </div>
              )}

              <div className="mt-3 grid grid-cols-2 gap-2 text-xs">
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-2">
                  <span className="text-[10px] text-slate-500">{t('Distance Travelled')}</span>
                  <p className="mt-0.5 font-bold text-emerald-700">{selectedEmployee.distance_km.toFixed(2)} km</p>
                  {selectedEmployee.straight_km !== undefined && (
                    <span className="text-[10px] text-slate-400">
                      Direct: {selectedEmployee.straight_km.toFixed(2)} km
                    </span>
                  )}
                </div>
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-2">
                  <span className="text-[10px] text-slate-500">{t('Check-In Time')}</span>
                  <p className="mt-0.5 font-semibold text-slate-900">
                    {formatInTimezone(selectedEmployee.login_time, tenant?.timezone, { timeStyle: 'short' })}
                  </p>
                </div>
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-2">
                  <span className="text-[10px] text-slate-500">{t('Battery')}</span>
                  <div className="mt-1">
                    <BatteryGauge
                      level={selectedEmployee.battery_level}
                      charging={selectedEmployee.battery_charging}
                      deviceType={selectedEmployee.device_type}
                    />
                  </div>
                </div>
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-2">
                  <span className="text-[10px] text-slate-500">{t('Network & Signal')}</span>
                  <div className="mt-1">
                    <NetworkSignalBadge
                      networkType={selectedEmployee.network_type}
                      signalBars={selectedEmployee.signal_bars}
                      offlineToggles={selectedEmployee.offline_toggles}
                    />
                  </div>
                </div>
              </div>

              <div className="mt-3 space-y-1.5 rounded-lg border border-slate-200 bg-white p-2.5 text-[11px] text-slate-600">
                <div className="flex justify-between gap-2">
                  <span className="text-slate-400">{t('Device')}</span>
                  <span className="font-medium text-slate-800">
                    {selectedEmployee.device_name || selectedEmployee.device_type || '—'}
                  </span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-slate-400">{t('Coordinates')}</span>
                  <span className="font-mono text-slate-800">
                    {selectedEmployee.latitude !== null && selectedEmployee.longitude !== null
                      ? `${selectedEmployee.latitude.toFixed(5)}, ${selectedEmployee.longitude.toFixed(5)}`
                      : 'No GPS yet'}
                  </span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-slate-400">{t('Route Points')}</span>
                  <span className="font-medium text-slate-800">{selectedEmployee.trail.length}</span>
                </div>
              </div>
            </div>
          ) : (
            <>
              <div className="mb-2 flex items-center justify-between border-b border-slate-100 pb-2 text-xs">
                <span className="font-semibold text-slate-900">
                  {t('Checked-In Staff')} ({filteredPeople.length})
                </span>
                <span className="inline-flex items-center gap-1 text-[11px] text-emerald-700">
                  <span className="h-2 w-2 rounded-full bg-emerald-500" /> {t('Live')}
                </span>
              </div>

              <div className="mb-2 space-y-2">
                <div className="relative">
                  <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder={t('Search employee or branch...')}
                    className="w-full rounded-lg border border-slate-200 bg-slate-50 py-1.5 pl-8 pr-2.5 text-xs text-slate-800 placeholder:text-slate-400 focus:border-slate-400 focus:bg-white focus:outline-none"
                  />
                </div>
                <div className="flex gap-1 text-[11px]">
                  {(['ALL', 'LIVE', 'FLAGGED'] as const).map((tab) => (
                    <button
                      key={tab}
                      type="button"
                      onClick={() => setStatusFilter(tab)}
                      className={`rounded-md px-2 py-1 font-medium transition-colors ${
                        statusFilter === tab
                          ? 'bg-slate-900 text-white'
                          : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                      }`}
                    >
                      {tab === 'ALL' ? t('All') : tab === 'LIVE' ? t('Live') : t('Flagged')}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto pr-0.5">
                {loading ? (
                  <p className="p-3 text-xs text-slate-500">{t('Loading...')}</p>
                ) : filteredPeople.length === 0 ? (
                  <p className="p-3 text-xs text-slate-500">
                    {t('No matching employees are currently checked in.')}
                  </p>
                ) : (
                  filteredPeople.map((p) => {
                    const selected = p.employee_id === selectedId;
                    const hasGps = p.latitude !== null && p.longitude !== null;
                    return (
                      <button
                        key={p.session_id}
                        type="button"
                        onClick={() => flyToEmployee(p)}
                        className={`flex w-full shrink-0 items-start gap-2.5 rounded-xl border p-2.5 text-left text-xs transition-colors ${
                          selected
                            ? 'border-slate-900 bg-slate-100'
                            : 'border-slate-200 bg-white hover:bg-slate-50'
                        }`}
                      >
                        <Avatar name={p.full_name} photo={p.profile_photo} className="h-10 w-10 shrink-0 text-xs" />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-1.5">
                            <p className="truncate font-semibold text-slate-900">{p.full_name}</p>
                            <div className="flex shrink-0 items-center gap-1">
                              {p.open_alert && (
                                <span className="inline-flex items-center gap-0.5 rounded-full bg-rose-100 px-1.5 py-0.5 text-[9px] font-bold text-rose-700">
                                  <AlertTriangle className="h-2.5 w-2.5" /> {t('Flag')}
                                </span>
                              )}
                              <span
                                className={`rounded-full px-1.5 py-0.5 text-[9px] font-semibold ${
                                  p.is_live ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-700'
                                }`}
                              >
                                {p.is_live ? t('LIVE') : t('LAST')}
                              </span>
                            </div>
                          </div>
                          <p className="truncate text-[11px] text-slate-500">
                            {p.branch_name || p.designation_name || p.employee_code}
                          </p>
                          <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[11px]">
                            <span className="inline-flex items-center gap-1 font-medium text-emerald-700">
                              <Route className="h-3 w-3" /> {p.distance_km.toFixed(2)} km
                            </span>
                            <BatteryGauge
                              level={p.battery_level}
                              charging={p.battery_charging}
                              deviceType={p.device_type}
                            />
                            <NetworkSignalBadge
                              networkType={p.network_type}
                              signalBars={p.signal_bars}
                              offlineToggles={p.offline_toggles}
                            />
                            <span className="text-slate-400">
                              {formatInTimezone(p.login_time, tenant?.timezone, { timeStyle: 'short' })}
                            </span>
                          </div>
                          {!hasGps && (
                            <p className="mt-0.5 text-[10px] text-amber-600">
                              {t('Web punch (no GPS coordinates yet)')}
                            </p>
                          )}
                        </div>
                        {hasGps && <Navigation className="mt-1 h-3.5 w-3.5 shrink-0 text-slate-400" />}
                      </button>
                    );
                  })
                )}
              </div>
            </>
          )}
        </Card>

        <Card
          className={`relative overflow-hidden p-0 ${
            mobileTab === 'map' ? 'block h-[calc(100dvh-14rem)] min-h-[380px]' : 'hidden'
          } lg:block lg:h-full`}
        >
          <div ref={mapRef} className="h-full w-full" />
          {/* Quick-select horizontal staff strip on mobile/tablet */}
          {people.length > 0 && (
            <div className="absolute inset-x-2 bottom-2 z-[400] flex gap-1.5 overflow-x-auto pb-0.5 lg:hidden">
              {people.map((p) => {
                const active = p.employee_id === selectedId;
                return (
                  <button
                    key={p.session_id}
                    type="button"
                    onClick={() => flyToEmployee(p)}
                    className={`flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-medium shadow-md backdrop-blur ${
                      active
                        ? 'border-sky-400 bg-slate-900 text-white'
                        : 'border-white/60 bg-white/95 text-slate-800'
                    }`}
                  >
                    <span
                      className={`h-2 w-2 rounded-full ${
                        p.open_alert ? 'bg-rose-500' : p.is_live ? 'bg-emerald-500' : 'bg-amber-500'
                      }`}
                    />
                    <span>{p.full_name.split(' ')[0]}</span>
                    <span className="font-mono text-[10px] opacity-75">{p.distance_km.toFixed(1)}km</span>
                  </button>
                );
              })}
            </div>
          )}
          <div className="pointer-events-none hidden lg:block absolute bottom-3 left-3 z-[400] rounded-lg bg-black/70 px-3 py-1.5 text-[11px] text-white backdrop-blur">
            <span className="inline-flex items-center gap-1.5">
              <MapPin className="h-3.5 w-3.5 text-emerald-400" />
              {t('Click an employee to zoom in and view their live travel route')}
            </span>
          </div>
        </Card>
      </div>
    </div>
  );
}
