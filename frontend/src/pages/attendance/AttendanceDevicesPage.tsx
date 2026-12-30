import React, { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { api, errorMessage } from '../../lib/api';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { Badge, Card, Modal, PageHeader } from '../../components/ui';
import { formatInTimezone } from '../../lib/format';
import { MapPin, Cpu, KeyRound, LocateFixed, Pencil, Plus, RotateCcw, Search, Shield, Square, Trash2 } from 'lucide-react';
import { t, tCode } from '../../lib/i18n';

interface PinPoint {
  lat: number;
  lng: number;
}

function GeofencePinMap({
  pins,
  onChange,
  center,
  recenterKey = 0,
  gpsMarker,
}: {
  pins: PinPoint[];
  onChange: (next: PinPoint[]) => void;
  center: [number, number];
  recenterKey?: number;
  gpsMarker?: PinPoint | null;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerRef = useRef<L.LayerGroup | null>(null);
  const pinsRef = useRef(pins);
  pinsRef.current = pins;
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;
    const map = L.map(containerRef.current, { center, zoom: 17, zoomControl: true });
    L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', {
      attribution: 'Esri World Imagery',
      maxZoom: 19,
    }).addTo(map);
    L.tileLayer(
      'https://services.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}',
      { maxZoom: 19, opacity: 0.9 }
    ).addTo(map);

    layerRef.current = L.layerGroup().addTo(map);
    mapRef.current = map;

    map.on('click', (e: L.LeafletMouseEvent) => {
      const cur = pinsRef.current;
      if (cur.length >= 4) return;
      onChangeRef.current([...cur, { lat: Number(e.latlng.lat.toFixed(6)), lng: Number(e.latlng.lng.toFixed(6)) }]);
    });

    const ro = new ResizeObserver(() => map.invalidateSize());
    ro.observe(containerRef.current);

    return () => {
      ro.disconnect();
      map.remove();
      mapRef.current = null;
      layerRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (mapRef.current && (pins.length === 0 || recenterKey > 0)) {
      mapRef.current.setView(center, 18);
    }
  }, [center[0], center[1], recenterKey]);

  useEffect(() => {
    const group = layerRef.current;
    if (!group) return;
    group.clearLayers();

    if (gpsMarker) {
      L.circleMarker([gpsMarker.lat, gpsMarker.lng], {
        radius: 7,
        color: '#ffffff',
        weight: 2.5,
        fillColor: '#2563eb',
        fillOpacity: 1,
      })
        .bindTooltip(t('Selected / GPS Location'))
        .addTo(group);
    }

    if (pins.length >= 3) {
      L.polygon(
        pins.map((p) => [p.lat, p.lng] as [number, number]),
        {
          color: '#0284c7',
          weight: 2.5,
          fillColor: '#38bdf8',
          fillOpacity: 0.28,
        }
      ).addTo(group);
    } else if (pins.length === 2) {
      L.polyline(
        pins.map((p) => [p.lat, p.lng] as [number, number]),
        { color: '#0284c7', weight: 2.5, dashArray: '5 5' }
      ).addTo(group);
    }

    pins.forEach((p, idx) => {
      const icon = L.divIcon({
        className: 'fence-pin-icon',
        iconSize: [26, 26],
        iconAnchor: [13, 13],
        html: `<div style="width:26px;height:26px;border-radius:9999px;background:#0f172a;color:#fff;border:2px solid #38bdf8;font-size:11px;font-weight:700;display:flex;align-items:center;justify-content:center;box-shadow:0 2px 8px rgba(0,0,0,0.45);cursor:grab;">${idx + 1}</div>`,
      });
      const marker = L.marker([p.lat, p.lng], { icon, draggable: true }).addTo(group);
      marker.on('dragend', () => {
        const ll = marker.getLatLng();
        const next = [...pinsRef.current];
        next[idx] = { lat: Number(ll.lat.toFixed(6)), lng: Number(ll.lng.toFixed(6)) };
        onChangeRef.current(next);
      });
    });
  }, [pins, gpsMarker]);

  return <div ref={containerRef} className="h-56 w-full rounded-xl border border-slate-200 overflow-hidden" />;
}

interface EmployeeAttendanceSetting {
  employee_id: number;
  full_name: string;
  employee_code: string;
  branch_name: string | null;
  designation_name: string | null;
  allow_web: boolean;
  allow_gps: boolean;
  allow_face: boolean;
  allow_biometric: boolean;
  require_geofence: boolean;
  live_tracking_enabled: boolean;
}

export function AttendanceDevicesPage() {
  const { tenant } = useAuth();
  const { toast } = useToast();
  const [geofences, setGeofences] = useState<Record<string, unknown>[]>([]);
  const [devices, setDevices] = useState<Record<string, unknown>[]>([]);
  const [branches, setBranches] = useState<Record<string, unknown>[]>([]);
  const [empSettings, setEmpSettings] = useState<EmployeeAttendanceSetting[]>([]);
  const [empSearch, setEmpSearch] = useState('');
  const [allowAnywhere, setAllowAnywhere] = useState(true);

  const [geoOpen, setGeoOpen] = useState(false);
  const [editingGeoId, setEditingGeoId] = useState<number | null>(null);
  const [fenceShape, setFenceShape] = useState<'SQUARE' | 'CIRCLE'>('SQUARE');
  const [pins, setPins] = useState<PinPoint[]>([]);
  const [recenterKey, setRecenterKey] = useState(0);
  const [gpsMarker, setGpsMarker] = useState<PinPoint | null>(null);
  const [locatingGps, setLocatingGps] = useState(false);
  const [gpsAccuracy, setGpsAccuracy] = useState<number | null>(null);
  const [locQuery, setLocQuery] = useState('');
  const [locSearching, setLocSearching] = useState(false);
  const [locResults, setLocResults] = useState<Array<{ display_name: string; lat: string; lon: string }>>([]);
  const [geoForm, setGeoForm] = useState({
    branchId: '',
    fenceName: '',
    latitude: '18.5204',
    longitude: '73.8567',
    radiusMeters: 150,
    isActive: true,
  });

  const make100mSquare = (cLat: number, cLng: number): PinPoint[] => {
    const dLat = 0.00045;
    const dLng = 0.00048;
    return [
      { lat: Number((cLat + dLat).toFixed(6)), lng: Number((cLng - dLng).toFixed(6)) },
      { lat: Number((cLat + dLat).toFixed(6)), lng: Number((cLng + dLng).toFixed(6)) },
      { lat: Number((cLat - dLat).toFixed(6)), lng: Number((cLng + dLng).toFixed(6)) },
      { lat: Number((cLat - dLat).toFixed(6)), lng: Number((cLng - dLng).toFixed(6)) },
    ];
  };

  const applyPickedLocation = (lat: number, lng: number, acc?: number | null) => {
    const pt = { lat: Number(lat.toFixed(6)), lng: Number(lng.toFixed(6)) };
    setGeoForm((prev) => ({
      ...prev,
      latitude: pt.lat.toFixed(6),
      longitude: pt.lng.toFixed(6),
    }));
    setGpsMarker(pt);
    setGpsAccuracy(acc != null ? Math.round(acc) : null);
    setRecenterKey((k) => k + 1);
    setPins((prev) => (prev.length === 4 ? make100mSquare(pt.lat, pt.lng) : prev));
  };

  const captureRealOfficeGps = () => {
    if (!navigator.geolocation) {
      toast(t('GPS is not supported on this device'), 'error');
      return;
    }
    if (!window.isSecureContext) {
      toast(t('Browser GPS requires HTTPS or localhost. Use HTTPS port 5175 or Search Location below.'), 'error');
      return;
    }
    setLocatingGps(true);
    let best: GeolocationPosition | null = null;
    let settled = false;
    let watchId: number | null = null;
    let timerId: number | null = null;

    const finish = (pos: GeolocationPosition | null, err?: GeolocationPositionError) => {
      if (settled) return;
      settled = true;
      if (watchId != null) navigator.geolocation.clearWatch(watchId);
      if (timerId != null) window.clearTimeout(timerId);

      if (pos) {
        setLocatingGps(false);
        applyPickedLocation(pos.coords.latitude, pos.coords.longitude, pos.coords.accuracy);
        toast(
          t('Live location captured (±{m}m)', { m: Math.round(pos.coords.accuracy || 0) }),
          'success'
        );
        return;
      }

      // Fallback to network/Wi-Fi location if high-accuracy GPS timed out or failed
      navigator.geolocation.getCurrentPosition(
        (fallbackPos) => {
          setLocatingGps(false);
          applyPickedLocation(
            fallbackPos.coords.latitude,
            fallbackPos.coords.longitude,
            fallbackPos.coords.accuracy
          );
          toast(
            t('Location captured (±{m}m)', { m: Math.round(fallbackPos.coords.accuracy || 0) }),
            'success'
          );
        },
        () => {
          setLocatingGps(false);
          const msg =
            err?.code === 1
              ? t('Location permission denied. Please allow GPS in browser settings or use Search Location.')
              : t('Could not fetch live location. Try Search Location below.');
          toast(msg, 'error');
        },
        { enableHighAccuracy: false, timeout: 10000, maximumAge: 30000 }
      );
    };

    watchId = navigator.geolocation.watchPosition(
      (pos) => {
        if (!best || pos.coords.accuracy < best.coords.accuracy) {
          best = pos;
        }
        if (pos.coords.accuracy <= 25) {
          finish(pos);
        }
      },
      (err) => {
        if (best) finish(best);
        else finish(null, err);
      },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 }
    );

    timerId = window.setTimeout(() => {
      finish(best);
    }, 3500);
  };

  const searchOfficeLocation = async () => {
    const q = locQuery.trim();
    if (!q) return;
    // Allow pasting "lat, lng" directly (e.g. from Google Maps)
    const coordMatch = q.match(/^\s*(-?\d+(?:\.\d+)?)\s*[,\s]\s*(-?\d+(?:\.\d+)?)\s*$/);
    if (coordMatch) {
      const lat = Number(coordMatch[1]);
      const lng = Number(coordMatch[2]);
      if (Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180) {
        setLocResults([]);
        applyPickedLocation(lat, lng, null);
        toast(t('Map centered on coordinates'), 'success');
        return;
      }
    }
    setLocSearching(true);
    try {
      const resp = await fetch(
        `https://nominatim.openstreetmap.org/search?format=json&limit=5&q=${encodeURIComponent(q)}`,
        { headers: { Accept: 'application/json' } }
      );
      if (!resp.ok) throw new Error('Search failed');
      const data = (await resp.json()) as Array<{ display_name: string; lat: string; lon: string }>;
      setLocResults(data || []);
      if (!data || data.length === 0) {
        toast(t('No matching locations found'), 'error');
      } else if (data.length === 1) {
        applyPickedLocation(Number(data[0].lat), Number(data[0].lon), null);
        setLocResults([]);
        toast(t('Location selected'), 'success');
      }
    } catch {
      toast(t('Could not search location. You can also paste lat, lng coordinates.'), 'error');
    } finally {
      setLocSearching(false);
    }
  };

  const openAddGeo = () => {
    setEditingGeoId(null);
    setFenceShape('SQUARE');
    setPins([]);
    setGpsMarker(null);
    setGpsAccuracy(null);
    setLocQuery('');
    setLocResults([]);
    setRecenterKey(0);
    setGeoForm({
      branchId: branches[0]?.id ? String(branches[0].id) : '',
      fenceName: '',
      latitude: '18.5204',
      longitude: '73.8567',
      radiusMeters: 150,
      isActive: true,
    });
    setGeoOpen(true);
  };

  const openEditGeo = (g: Record<string, unknown>) => {
    setEditingGeoId(Number(g.id));
    const shape = g.fence_shape === 'SQUARE' ? 'SQUARE' : 'CIRCLE';
    setFenceShape(shape);
    setGpsMarker(null);
    setGpsAccuracy(null);
    setLocQuery('');
    setLocResults([]);
    setRecenterKey((k) => k + 1);
    let parsedPins: PinPoint[] = [];
    if (g.bounds_json) {
      try {
        const b = typeof g.bounds_json === 'string' ? JSON.parse(g.bounds_json) : g.bounds_json;
        if (Array.isArray(b?.points) && b.points.length >= 3) {
          parsedPins = b.points.map((p: Record<string, unknown>) => ({
            lat: Number(p.lat),
            lng: Number(p.lng),
          }));
        } else if (b?.north != null && b?.south != null && b?.east != null && b?.west != null) {
          parsedPins = [
            { lat: Number(b.north), lng: Number(b.west) },
            { lat: Number(b.north), lng: Number(b.east) },
            { lat: Number(b.south), lng: Number(b.east) },
            { lat: Number(b.south), lng: Number(b.west) },
          ];
        }
      } catch {
        parsedPins = [];
      }
    }
    setPins(parsedPins);
    setGeoForm({
      branchId: g.branch_id ? String(g.branch_id) : '',
      fenceName: String(g.fence_name || ''),
      latitude: Number(g.latitude || 18.5204).toFixed(6),
      longitude: Number(g.longitude || 73.8567).toFixed(6),
      radiusMeters: Number(g.radius_meters || 150),
      isActive: Boolean(g.is_active),
    });
    setGeoOpen(true);
  };

  const [devOpen, setDevOpen] = useState(false);
  const [devForm, setDevForm] = useState({
    branchId: '',
    serialNumber: '',
    deviceName: '',
    model: 'eSSL X990',
    direction: 'BOTH',
  });

  // Shown once after a machine is added or gets a new key. The server cannot show it again.
  const [newKey, setNewKey] = useState<{ name: string; key: string } | null>(null);

  const makeKey = async (device: Record<string, unknown>) => {
    const name = String(device.device_name);
    if (device.has_key && !window.confirm(t('Replace the key of {name}? The old key stops working.', { name: String(name) }))) {
      return;
    }
    try {
      const res = await api.post(`/attendance/devices/${device.id}/key`);
      setNewKey({ name, key: res.data.deviceKey });
      load();
    } catch (err) {
      toast(errorMessage(err), 'error');
    }
  };

  const load = async () => {
    const [g, d, b, gm, es] = await Promise.all([
      api.get('/attendance/geofences'),
      api.get('/attendance/devices'),
      api.get('/core/branches'),
      api.get('/attendance/geofence-mode').catch(() => ({ data: { allowAnywhere: true } })),
      api.get('/attendance/employee-settings').catch(() => ({ data: [] })),
    ]);
    setGeofences(g.data);
    setDevices(d.data);
    setBranches(b.data);
    setAllowAnywhere(Boolean(gm.data?.allowAnywhere));
    setEmpSettings(es.data || []);
  };

  const toggleSetting = async (
    emp: EmployeeAttendanceSetting,
    key: 'live_tracking_enabled' | 'allow_gps' | 'allow_face' | 'allow_biometric' | 'allow_web' | 'require_geofence'
  ) => {
    const next = { ...emp, [key]: !emp[key] };
    setEmpSettings((prev) => prev.map((r) => (r.employee_id === emp.employee_id ? next : r)));
    try {
      await api.put(`/attendance/settings/${emp.employee_id}`, {
        allowWeb: next.allow_web,
        allowGps: next.allow_gps,
        allowFace: next.allow_face,
        allowBiometric: next.allow_biometric,
        requireGeofence: next.require_geofence,
        liveTrackingEnabled: next.live_tracking_enabled,
      });
      toast(t('Updated settings for {name}', { name: emp.full_name }), 'success');
    } catch (err) {
      setEmpSettings((prev) => prev.map((r) => (r.employee_id === emp.employee_id ? emp : r)));
      toast(errorMessage(err), 'error');
    }
  };

  const updateGeofenceMode = async (anywhere: boolean) => {
    try {
      await api.put('/attendance/geofence-mode', { allowAnywhere: anywhere });
      setAllowAnywhere(anywhere);
      toast(
        anywhere
          ? t('Employees can now check in/out from anywhere')
          : t('Strict geofence area check-in/out enabled'),
        'success'
      );
    } catch (err) {
      toast(errorMessage(err), 'error');
    }
  };

  useEffect(() => {
    load();
  }, []);

  return (
    <div className="space-y-6">
      <PageHeader
        title={t('Geofences & ADMS eSSL Devices')}
        subtitle={t('Configure live GPS geofence ranges (meters) and ADMS / eSSL biometric machines')}
      />

      <Card className="p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
        <div>
          <p className="font-semibold text-slate-900">{t('Mobile GPS Check-In / Check-Out Range Mode')}</p>
            <p className="text-slate-500">
              {allowAnywhere
                ? t('Check-In from Anywhere is ON: employees can check in/out from any location.')
                : t('Strict Geofence Mode is ON: employees can only check in inside the drawn office boundary.')}
            </p>
        </div>
        <div className="flex rounded-lg border border-slate-200 bg-slate-50 p-0.5">
          <button
            type="button"
            onClick={() => updateGeofenceMode(true)}
            className={`rounded-md px-3 py-1.5 font-medium ${
              allowAnywhere ? 'bg-slate-900 text-white' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            {t('Allow Anywhere')}
          </button>
          <button
            type="button"
            onClick={() => updateGeofenceMode(false)}
            className={`rounded-md px-3 py-1.5 font-medium ${
              !allowAnywhere ? 'bg-slate-900 text-white' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            {t('Geofence Area Only')}
          </button>
        </div>
      </Card>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Geofences */}
        <Card className="p-5">
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center gap-2 font-semibold text-slate-900">
              <MapPin className="w-4 h-4" /> {t('Geofences')}
            </div>
            <button
              onClick={openAddGeo}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-slate-900 text-white rounded-lg text-xs"
            >
              <Plus className="w-3.5 h-3.5" /> {t('Add Fence')}
            </button>
          </div>
          <div className="divide-y divide-slate-100 text-xs">
            {geofences.map((g) => (
              <div key={String(g.id)} className="py-3 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <p className="font-medium text-slate-900">{String(g.fence_name)}</p>
                    <Badge variant={g.fence_shape === 'SQUARE' ? 'blue' : 'slate'}>
                      {g.fence_shape === 'SQUARE' ? t('4-Pin Square') : `${String(g.radius_meters)}m`}
                    </Badge>
                  </div>
                  <p className="text-slate-500 truncate">
                    {String(g.branch_name)} • {Number(g.latitude).toFixed(5)}, {Number(g.longitude).toFixed(5)}
                  </p>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <Badge variant={g.is_active ? 'emerald' : 'slate'}>
                    {g.is_active ? t('Active') : t('Inactive')}
                  </Badge>
                  <button
                    type="button"
                    onClick={() => openEditGeo(g)}
                    className="rounded p-1 text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                    title={t('Edit')}
                  >
                    <Pencil className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      if (!window.confirm(t('Delete geofence "{name}"?', { name: String(g.fence_name) }))) return;
                      try {
                        await api.delete(`/attendance/geofences/${g.id}`);
                        toast(t('Geofence deleted'), 'success');
                        load();
                      } catch (err) {
                        toast(errorMessage(err, t('Could not delete geofence')), 'error');
                      }
                    }}
                    className="rounded p-1 text-rose-600 hover:bg-rose-50"
                    title={t('Delete')}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </Card>

        {/* Biometric Devices */}
        <Card className="p-5">
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center gap-2 font-semibold text-slate-900">
              <Cpu className="w-4 h-4" /> {t('ADMS / eSSL Biometric Machines')}
            </div>
            <button
              onClick={() => setDevOpen(true)}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-slate-900 text-white rounded-lg text-xs"
            >
              <Plus className="w-3.5 h-3.5" /> {t('Add Device')}
            </button>
          </div>
          <div className="divide-y divide-slate-100 text-xs">
            {devices.map((d) => (
              <div key={String(d.id)} className="py-3 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="font-medium text-slate-900">
                    {String(d.device_name)}{' '}
                    <span className="font-mono text-slate-400">({String(d.serial_number)})</span>
                  </p>
                  <p className="text-slate-500">
                    {String(d.branch_name)} • {t('Direction')}: {tCode(d.direction)} • {t('Last seen')}:{' '}
                    {formatInTimezone(d.last_seen_at as string, tenant?.timezone)}
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <Badge variant={d.has_key && d.last_seen_at ? 'emerald' : 'amber'}>
                    {!d.has_key ? t('Needs a key') : d.last_seen_at ? t('Connected') : t('Never seen')}
                  </Badge>
                  <button
                    onClick={() => makeKey(d)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 border border-slate-200 rounded-lg hover:bg-slate-50"
                  >
                    <KeyRound className="w-3.5 h-3.5" /> {d.has_key ? t('New key') : t('Create key')}
                  </button>
                </div>
              </div>
            ))}
          </div>
        </Card>
      </div>

      <Card className="mt-4 p-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Shield className="h-4 w-4 text-slate-700" />
            <div>
              <h3 className="text-sm font-semibold text-slate-900">
                {t('Employee Attendance Modes & Live Tracking')}
              </h3>
              <p className="text-[11px] text-slate-500">
                {t('Choose which check-in/check-out modes (Geofence GPS, Face Kiosk, Biometric, Web) each employee can use. Any active check-in auto-starts Live GPS when enabled.')}
              </p>
            </div>
          </div>
          <div className="relative w-full sm:w-64">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={empSearch}
              onChange={(e) => setEmpSearch(e.target.value)}
              placeholder={t('Search employee...')}
              className="w-full rounded-lg border border-slate-200 bg-slate-50 py-1.5 pl-8 pr-3 text-xs focus:border-slate-400 focus:bg-white focus:outline-none"
            />
          </div>
        </div>

        <div className="mb-3 flex flex-wrap items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2">
          <span className="text-[11px] font-semibold text-slate-600">{t('Quick Presets (Apply to All):')}</span>
          {[
            {
              label: t('Geofence GPS + Live'),
              patch: { allowWeb: false, allowGps: true, allowFace: false, allowBiometric: false, requireGeofence: true, liveTrackingEnabled: true },
            },
            {
              label: t('Face Kiosk + Live'),
              patch: { allowWeb: false, allowGps: false, allowFace: true, allowBiometric: false, requireGeofence: false, liveTrackingEnabled: true },
            },
            {
              label: t('Biometric + Live'),
              patch: { allowWeb: false, allowGps: false, allowFace: false, allowBiometric: true, requireGeofence: false, liveTrackingEnabled: true },
            },
            {
              label: t('Enable All Modes'),
              patch: { allowWeb: true, allowGps: true, allowFace: true, allowBiometric: true, requireGeofence: false, liveTrackingEnabled: true },
            },
          ].map((preset) => (
            <button
              key={preset.label}
              type="button"
              disabled={empSettings.length === 0}
              onClick={async () => {
                try {
                  await api.put('/attendance/employee-settings/bulk', {
                    employeeIds: empSettings.map((e) => e.employee_id),
                    ...preset.patch,
                  });
                  setEmpSettings((prev) =>
                    prev.map((e) => ({
                      ...e,
                      allow_web: preset.patch.allowWeb,
                      allow_gps: preset.patch.allowGps,
                      allow_face: preset.patch.allowFace,
                      allow_biometric: preset.patch.allowBiometric,
                      require_geofence: preset.patch.requireGeofence,
                      live_tracking_enabled: preset.patch.liveTrackingEnabled,
                    }))
                  );
                  toast(t('Updated all employees'), 'success');
                } catch (err) {
                  toast(errorMessage(err, t('Could not update attendance modes')), 'error');
                }
              }}
              className="rounded-md border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:border-slate-400 hover:bg-slate-100 disabled:opacity-50"
            >
              {preset.label}
            </button>
          ))}
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 text-[11px] font-semibold text-slate-500">
                <th className="py-2 pr-3">{t('Employee')}</th>
                <th className="px-2 py-2 text-center">{t('Live Tracking')}</th>
                <th className="px-2 py-2 text-center">{t('Geofence GPS')}</th>
                <th className="px-2 py-2 text-center">{t('Face Kiosk')}</th>
                <th className="px-2 py-2 text-center">{t('Biometric')}</th>
                <th className="px-2 py-2 text-center">{t('Web Punch')}</th>
                <th className="px-2 py-2 text-center">{t('Geofence Req.')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {empSettings
                .filter((e) => {
                  const q = empSearch.trim().toLowerCase();
                  if (!q) return true;
                  return (
                    e.full_name.toLowerCase().includes(q) ||
                    e.employee_code.toLowerCase().includes(q) ||
                    (e.branch_name || '').toLowerCase().includes(q)
                  );
                })
                .map((emp) => {
                  const cols: {
                    key:
                      | 'live_tracking_enabled'
                      | 'allow_gps'
                      | 'allow_face'
                      | 'allow_biometric'
                      | 'allow_web'
                      | 'require_geofence';
                    onColor: string;
                  }[] = [
                    { key: 'live_tracking_enabled', onColor: 'bg-emerald-600 text-white' },
                    { key: 'allow_gps', onColor: 'bg-slate-900 text-white' },
                    { key: 'allow_face', onColor: 'bg-indigo-600 text-white' },
                    { key: 'allow_biometric', onColor: 'bg-cyan-700 text-white' },
                    { key: 'allow_web', onColor: 'bg-slate-700 text-white' },
                    { key: 'require_geofence', onColor: 'bg-amber-600 text-white' },
                  ];
                  return (
                    <tr key={emp.employee_id} className="hover:bg-slate-50/60">
                      <td className="py-2.5 pr-3">
                        <p className="font-medium text-slate-900">{emp.full_name}</p>
                        <p className="text-[11px] text-slate-500">
                          {[emp.employee_code, emp.branch_name].filter(Boolean).join(' · ')}
                        </p>
                      </td>
                      {cols.map((c) => {
                        const active = emp[c.key];
                        return (
                          <td key={c.key} className="px-2 py-2.5 text-center">
                            <button
                              type="button"
                              onClick={() => toggleSetting(emp, c.key)}
                              className={`inline-flex min-w-[48px] items-center justify-center rounded-full px-2.5 py-1 text-[10px] font-semibold transition-colors ${
                                active ? c.onColor : 'bg-slate-100 text-slate-500 hover:bg-slate-200'
                              }`}
                            >
                              {active ? t('ON') : t('OFF')}
                            </button>
                          </td>
                        );
                      })}
                    </tr>
                  );
                })}
            </tbody>
          </table>
        </div>
      </Card>

      <Modal
        open={geoOpen}
        onClose={() => {
          setGeoOpen(false);
          setEditingGeoId(null);
        }}
        title={editingGeoId ? t('Edit Office Geofence') : t('Add Office Geofence')}
        maxWidth="max-w-xl"
      >
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (fenceShape === 'SQUARE' && pins.length !== 4) {
              toast(t('Please place 4 corner pins on the map around your office.'), 'error');
              return;
            }
            const payload = {
              branchId: Number(geoForm.branchId),
              fenceName: geoForm.fenceName,
              latitude: Number(geoForm.latitude),
              longitude: Number(geoForm.longitude),
              radiusMeters: Number(geoForm.radiusMeters),
              fenceShape,
              points: fenceShape === 'SQUARE' ? pins : null,
              isActive: geoForm.isActive,
            };
            try {
              if (editingGeoId) {
                await api.patch(`/attendance/geofences/${editingGeoId}`, payload);
                toast(t('Office geofence updated'), 'success');
              } else {
                await api.post('/attendance/geofences', payload);
                toast(t('Office geofence saved'), 'success');
              }
              setGeoOpen(false);
              setEditingGeoId(null);
              setPins([]);
              load();
            } catch (err) {
              toast(errorMessage(err, t('Failed to save geofence')), 'error');
            }
          }}
          className="max-h-[78vh] space-y-3 overflow-y-auto pr-1 text-xs"
        >
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <select
              required
              value={geoForm.branchId}
              onChange={(e) => setGeoForm({ ...geoForm, branchId: e.target.value })}
              className="w-full border border-slate-200 rounded-lg px-3 py-2"
            >
              <option value="">{t('Select branch...')}</option>
              {branches.map((b) => (
                <option key={String(b.id)} value={String(b.id)}>
                  {String(b.branch_name)}
                </option>
              ))}
            </select>
            <input
              required
              value={geoForm.fenceName}
              onChange={(e) => setGeoForm({ ...geoForm, fenceName: e.target.value })}
              placeholder={t('Fence Name (e.g. Main Office)')}
              className="w-full border border-slate-200 rounded-lg px-3 py-2"
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="inline-flex rounded-lg border border-slate-200 bg-slate-100 p-0.5 text-[11px]">
              <button
                type="button"
                onClick={() => setFenceShape('SQUARE')}
                className={`rounded-md px-2.5 py-1 font-medium ${
                  fenceShape === 'SQUARE' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
                }`}
              >
                {t('4 Pins on Map (Square)')}
              </button>
              <button
                type="button"
                onClick={() => setFenceShape('CIRCLE')}
                className={`rounded-md px-2.5 py-1 font-medium ${
                  fenceShape === 'CIRCLE' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
                }`}
              >
                {t('Circle Radius')}
              </button>
            </div>
            <button
              type="button"
              disabled={locatingGps}
              onClick={captureRealOfficeGps}
              className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-60"
            >
              <LocateFixed className={`h-3 w-3 ${locatingGps ? 'animate-spin text-sky-600' : ''}`} />{' '}
              {locatingGps ? t('Locating...') : t('Use Office GPS')}
              {gpsAccuracy != null && (
                <span className="ml-1 rounded bg-sky-100 px-1 text-[10px] font-semibold text-sky-700">
                  ±{gpsAccuracy}m
                </span>
              )}
            </button>
          </div>

          <div className="relative">
            <div className="flex gap-1.5">
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={locQuery}
                  onChange={(e) => setLocQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      void searchOfficeLocation();
                    }
                  }}
                  placeholder={t('Search address, area, city, or paste lat, lng...')}
                  className="w-full rounded-lg border border-slate-200 bg-slate-50 py-1.5 pl-8 pr-3 text-xs focus:border-slate-400 focus:bg-white focus:outline-none"
                />
              </div>
              <button
                type="button"
                disabled={locSearching}
                onClick={() => void searchOfficeLocation()}
                className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60"
              >
                {locSearching ? t('Searching...') : t('Search')}
              </button>
            </div>
            {locResults.length > 0 && (
              <div className="mt-1 max-h-36 overflow-y-auto rounded-lg border border-slate-200 bg-white shadow-md">
                {locResults.map((r, idx) => (
                  <button
                    key={`${r.lat}-${r.lon}-${idx}`}
                    type="button"
                    onClick={() => {
                      applyPickedLocation(Number(r.lat), Number(r.lon), null);
                      setLocResults([]);
                      toast(t('Location selected'), 'success');
                    }}
                    className="block w-full border-b border-slate-100 px-3 py-1.5 text-left text-[11px] text-slate-700 last:border-b-0 hover:bg-sky-50"
                  >
                    {r.display_name}
                  </button>
                ))}
              </div>
            )}
          </div>

          {fenceShape === 'SQUARE' ? (
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                <span className="font-medium text-slate-700">
                  {t('Tap 4 corners around your office on the map (drag pins to adjust):')}{' '}
                  <span className="font-mono font-bold text-sky-700">{pins.length}/4</span>
                </span>
                <div className="flex gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      const cLat = Number(geoForm.latitude) || 18.5204;
                      const cLng = Number(geoForm.longitude) || 73.8567;
                      setPins(make100mSquare(cLat, cLng));
                    }}
                    className="inline-flex items-center gap-1 rounded-md border border-sky-200 bg-sky-50 px-2 py-1 font-medium text-sky-700 hover:bg-sky-100"
                  >
                    <Square className="h-3 w-3" /> {t('Quick 100m Square')}
                  </button>
                  <button
                    type="button"
                    onClick={() => setPins([])}
                    className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 font-medium text-slate-600 hover:bg-slate-50"
                  >
                    <RotateCcw className="h-3 w-3" /> {t('Reset Pins')}
                  </button>
                </div>
              </div>
              <GeofencePinMap
                pins={pins}
                onChange={setPins}
                center={[Number(geoForm.latitude) || 18.5204, Number(geoForm.longitude) || 73.8567]}
                recenterKey={recenterKey}
                gpsMarker={gpsMarker}
              />
            </div>
          ) : (
            <div className="grid grid-cols-3 gap-2">
              <input
                required
                value={geoForm.latitude}
                onChange={(e) => setGeoForm({ ...geoForm, latitude: e.target.value })}
                placeholder={t('Lat')}
                className="border border-slate-200 rounded-lg px-2 py-1.5"
              />
              <input
                required
                value={geoForm.longitude}
                onChange={(e) => setGeoForm({ ...geoForm, longitude: e.target.value })}
                placeholder={t('Lng')}
                className="border border-slate-200 rounded-lg px-2 py-1.5"
              />
              <input
                type="number"
                required
                value={geoForm.radiusMeters}
                onChange={(e) => setGeoForm({ ...geoForm, radiusMeters: Number(e.target.value) })}
                placeholder={t('Radius (m)')}
                className="border border-slate-200 rounded-lg px-2 py-1.5"
              />
            </div>
          )}

          {editingGeoId && (
            <label className="flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-700">
              <input
                type="checkbox"
                checked={geoForm.isActive}
                onChange={(e) => setGeoForm({ ...geoForm, isActive: e.target.checked })}
                className="h-3.5 w-3.5 rounded border-slate-300"
              />
              <span>{t('Geofence is Active')}</span>
            </label>
          )}

          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={() => {
                setGeoOpen(false);
                setEditingGeoId(null);
              }}
              className="px-3 py-2 border border-slate-200 rounded-lg"
            >
              {t('Cancel')}
            </button>
            <button type="submit" className="px-4 py-2 bg-slate-900 text-white rounded-lg font-medium">
              {editingGeoId ? t('Update Fence') : t('Save Fence')}
            </button>
          </div>
        </form>
      </Modal>

      <Modal open={devOpen} onClose={() => setDevOpen(false)} title={t('Register eSSL Biometric Device')}>
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            try {
              const res = await api.post('/attendance/devices', {
                ...devForm,
                branchId: Number(devForm.branchId),
              });
              setDevOpen(false);
              setNewKey({ name: devForm.deviceName, key: res.data.deviceKey });
              load();
            } catch (err) {
              toast(errorMessage(err), 'error');
            }
          }}
          className="space-y-3 text-xs"
        >
          <select
            required
            value={devForm.branchId}
            onChange={(e) => setDevForm({ ...devForm, branchId: e.target.value })}
            className="w-full border border-slate-200 rounded-lg px-3 py-2"
          >
            <option value="">{t('Select branch...')}</option>
            {branches.map((b) => (
              <option key={String(b.id)} value={String(b.id)}>
                {String(b.branch_name)}
              </option>
            ))}
          </select>
          <input
            required
            value={devForm.serialNumber}
            onChange={(e) => setDevForm({ ...devForm, serialNumber: e.target.value })}
            placeholder={t('Serial Number (e.g. ESSL-001)')}
            className="w-full border border-slate-200 rounded-lg px-3 py-2"
          />
          <input
            required
            value={devForm.deviceName}
            onChange={(e) => setDevForm({ ...devForm, deviceName: e.target.value })}
            placeholder={t('Device Name')}
            className="w-full border border-slate-200 rounded-lg px-3 py-2"
          />
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setDevOpen(false)} className="px-3 py-2 border border-slate-200 rounded-lg">
              {t('Cancel')}
            </button>
            <button type="submit" className="px-4 py-2 bg-slate-900 text-white rounded-lg font-medium">
              {t('Register')}
            </button>
          </div>
        </form>
      </Modal>

      <Modal open={newKey !== null} onClose={() => setNewKey(null)} title={t('Secret key for this machine')}>
        <div className="space-y-3 text-sm text-slate-600">
          <p>
            {t(
              'Copy this key into the software that sends punches from {name}, in a header named X-Device-Key. You cannot see it again after closing this window.',
              { name: newKey?.name ?? '' }
            )}
          </p>
          <p className="break-all rounded-lg bg-slate-50 p-3 font-mono text-xs text-slate-900 select-all">
            {newKey?.key}
          </p>
          <button
            onClick={async () => {
              await navigator.clipboard.writeText(newKey?.key ?? '');
              toast(t('Key copied'), 'success');
            }}
            className="w-full bg-slate-900 text-white rounded-lg py-2.5 font-medium"
          >
            {t('Copy key')}
          </button>
        </div>
      </Modal>
    </div>
  );
}
