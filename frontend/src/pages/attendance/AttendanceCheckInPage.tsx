import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, errorMessage } from '../../lib/api';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { Badge, Card, PageHeader } from '../../components/ui';
import { formatInTimezone } from '../../lib/format';
import {
  getCurrentPositionReliable,
  getDeviceTelemetry,
  getLastGpsError,
  isLiveGpsTracking,
  pushLiveLocationSample,
  startLiveGpsTracking,
  stopLiveGpsTracking,
} from '../../lib/liveLocation';
import { Clock, LogIn, LogOut, MapPin, Monitor, ScanFace } from 'lucide-react';
import { t, tCode } from '../../lib/i18n';

function safeUuid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    const bytes = new Uint8Array(16);
    crypto.getRandomValues(bytes);
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

export function AttendanceCheckInPage() {
  const { tenant, hasPermission } = useAuth();
  const { toast } = useToast();
  const navigate = useNavigate();
  const [status, setStatus] = useState<Record<string, unknown> | null>(null);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [punching, setPunching] = useState(false);

  const loadStatus = async () => {
    try {
      const res = await api.get('/attendance/my-status');
      setStatus(res.data);
      if (res.data.activeSession?.login_time) {
        const diff = Math.max(
          0,
          Math.floor((Date.now() - new Date(res.data.activeSession.login_time).getTime()) / 1000)
        );
        setElapsedSec(diff);
        if (res.data.settings?.live_tracking_enabled !== false) {
          startLiveGpsTracking();
        } else {
          stopLiveGpsTracking();
        }
      } else {
        setElapsedSec(0);
        stopLiveGpsTracking();
      }
    } catch {
      toast(t('Failed to load attendance status'), 'error');
    }
  };

  useEffect(() => {
    loadStatus();
  }, []);

  // Live timer + 30s heartbeat
  useEffect(() => {
    if (!status?.activeSession) return;
    const secTimer = setInterval(() => setElapsedSec((s) => s + 1), 1000);
    const hbTimer = setInterval(() => {
      api.post('/attendance/heartbeat').catch(() => {});
    }, 30000);
    return () => {
      clearInterval(secTimer);
      clearInterval(hbTimer);
    };
  }, [status?.activeSession]);

  const formatDuration = (sec: number) => {
    const h = Math.floor(sec / 3600);
    const m = Math.floor((sec % 3600) / 60);
    const s = sec % 60;
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  };

  const handlePunch = async (punchType: 'IN' | 'OUT', method: 'WEB' | 'GPS') => {
    setPunching(true);
    try {
      let coords: { latitude?: number; longitude?: number; gpsAccuracyMeters?: number } = {};
      if (method === 'GPS') {
        const pos = await getCurrentPositionReliable();
        coords = {
          latitude: pos.coords.latitude,
          longitude: pos.coords.longitude,
          gpsAccuracyMeters: pos.coords.accuracy,
        };
      }

      const telemetry = await getDeviceTelemetry();
      const res = await api.post('/attendance/punch', {
        punchType,
        punchMethod: method,
        ...coords,
        deviceId: telemetry.deviceId,
        deviceName: telemetry.deviceName,
        deviceType: telemetry.deviceType,
        batteryLevel: telemetry.batteryLevel,
        batteryCharging: telemetry.batteryCharging,
        networkType: telemetry.networkType,
        signalBars: telemetry.signalBars,
        offlineToggles: telemetry.offlineToggles,
        clientRequestId: safeUuid(),
      });

      if (punchType === 'IN' && settings?.live_tracking_enabled !== false) {
        startLiveGpsTracking();
        if (typeof coords.latitude === 'number' && typeof coords.longitude === 'number') {
          void pushLiveLocationSample(coords.latitude, coords.longitude, coords.gpsAccuracyMeters);
        } else {
          // Trigger geolocation inside the Check-In user gesture so iPhone Safari prompts & tracks immediately
          getCurrentPositionReliable()
            .then((pos) =>
              pushLiveLocationSample(pos.coords.latitude, pos.coords.longitude, pos.coords.accuracy)
            )
            .catch(() => {});
        }
      } else if (punchType === 'OUT' || settings?.live_tracking_enabled === false) {
        stopLiveGpsTracking();
      }

      if (res.data.punchStatus === 'FLAGGED') {
        toast(t('Punch saved. You are outside the allowed area, so a manager will check it.'), 'info');
      } else {
        toast(punchType === 'IN' ? t('You are punched in') : t('You are punched out'), 'success');
      }
      await loadStatus();
    } catch (err: unknown) {
      const geoCode =
        typeof err === 'object' && err !== null && 'code' in err && typeof (err as { code?: unknown }).code === 'number'
          ? (err as { code: number }).code
          : null;
      const noLocation =
        (typeof GeolocationPositionError !== 'undefined' && err instanceof GeolocationPositionError) ||
        geoCode === 1 ||
        geoCode === 2 ||
        geoCode === 3;
      if (noLocation && method === 'GPS' && typeof window !== 'undefined' && !window.isSecureContext) {
        toast(t('GPS requires HTTPS on iPad/mobile. Please use Web Punch In or open via HTTPS.'), 'error');
      } else {
        toast(errorMessage(err, noLocation ? t('Could not get your location') : t('Punch failed')), 'error');
      }
    } finally {
      setPunching(false);
    }
  };

  if (!status) return <div className="p-6 text-xs text-slate-500">{t('Loading...')}</div>;
  if (!status.hasEmployeeProfile) {
    return (
      <Card className="p-6 text-xs text-slate-600">
        {t('No employee record is linked to your user account in this workspace.')}
      </Card>
    );
  }

  const settings = status.settings as Record<string, boolean>;
  const active = Boolean(status.activeSession);
  const todayDay = status.todayDay as Record<string, unknown> | null;
  const gpsError = getLastGpsError();

  const retryIphoneGps = async () => {
    try {
      const pos = await getCurrentPositionReliable();
      await pushLiveLocationSample(pos.coords.latitude, pos.coords.longitude, pos.coords.accuracy);
      startLiveGpsTracking();
      toast(t('GPS location updated!'), 'success');
      await loadStatus();
    } catch (err) {
      toast(errorMessage(err, t('Could not get your location')), 'error');
    }
  };

  return (
    <div>
      <PageHeader
        title={t('Attendance Check-In')}
        subtitle={t('Business date: {date} ({timezone})', {
          date: String(status.localDate),
          timezone: String(status.timezone),
        })}
      />

      {active && gpsError && (
        <div className="mb-4 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs text-amber-900">
          <span>{gpsError}</span>
          <button
            type="button"
            onClick={retryIphoneGps}
            className="px-3 py-1.5 rounded-lg bg-slate-900 text-white font-medium hover:bg-slate-800"
          >
            {t('Enable / Retry GPS')}
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <Card className="p-6 lg:col-span-2 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between mb-4">
              <div className="flex items-center gap-2">
                <Clock className="w-5 h-5 text-slate-700" />
                <span className="font-semibold text-slate-900">{t('Live Session')}</span>
              </div>
              <div className="flex items-center gap-2">
                {active && isLiveGpsTracking() && (
                  <Badge variant="emerald">{t('Live GPS Sharing')}</Badge>
                )}
                <Badge variant={active ? 'emerald' : 'slate'}>
                  {active ? t('CLOCKED IN') : t('CLOCKED OUT')}
                </Badge>
              </div>
            </div>

            <div className="py-6 text-center bg-slate-50 rounded-xl border border-slate-200 mb-6">
              <div className="text-4xl font-mono font-semibold text-slate-900 tracking-tight">
                {formatDuration(elapsedSec)}
              </div>
              <p className="text-xs text-slate-500 mt-1">
                {active
                  ? t('Started at {time}', {
                      time: formatInTimezone(
                        String((status.activeSession as Record<string, unknown>).login_time),
                        tenant?.timezone
                      ),
                    })
                  : t('Ready to punch in')}
              </p>
            </div>
          </div>

          <div className="space-y-2">
            <div className="flex flex-wrap gap-2.5">
              {settings.allow_gps && (
                <button
                  disabled={punching}
                  onClick={() => handlePunch(active ? 'OUT' : 'IN', 'GPS')}
                  className={`flex-1 min-w-[140px] inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg text-xs font-medium text-white ${
                    active ? 'bg-rose-600 hover:bg-rose-700' : 'bg-slate-900 hover:bg-slate-800'
                  }`}
                >
                  <MapPin className="w-4 h-4" /> {active ? t('GPS Check Out') : t('GPS Check In')}
                </button>
              )}
              {settings.allow_web && (
                <button
                  disabled={punching}
                  onClick={() => handlePunch(active ? 'OUT' : 'IN', 'WEB')}
                  className="flex-1 min-w-[140px] inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg text-xs font-medium border border-slate-200 bg-white hover:bg-slate-50 text-slate-800"
                >
                  {active ? <LogOut className="w-4 h-4" /> : <LogIn className="w-4 h-4" />}
                  {active ? t('Web Punch Out') : t('Web Punch In')}
                </button>
              )}
              {settings.allow_face && hasPermission('attendance.kiosk') && (
                <button
                  type="button"
                  onClick={() => navigate('/kiosk')}
                  className="flex-1 min-w-[140px] inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg text-xs font-medium border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-800"
                >
                  <ScanFace className="w-4 h-4" /> {t('Face Kiosk Scan')}
                </button>
              )}
              <button
                type="button"
                onClick={() => navigate('/attendance/tracker')}
                className="flex-1 min-w-[160px] inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg text-xs font-medium border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-900"
              >
                <Monitor className="w-4 h-4" /> {t('Live Screen & Call Recorder')}
              </button>
            </div>
            {settings.live_tracking_enabled === false && (
              <p className="text-[11px] text-amber-700">
                {t('Live background GPS tracking is disabled by your admin for this account.')}
              </p>
            )}
            {settings.allow_gps && (
              <p className="text-[11px] text-slate-500">
                {t('Mobile GPS Check-In verifies your live location within the branch geofence meter range.')}
              </p>
            )}
          </div>
        </Card>

        <Card className="p-5 space-y-4">
          <h3 className="text-sm font-semibold text-slate-900">{t("Today's Summary")}</h3>
          <div className="space-y-2.5 text-xs">
            <div className="flex justify-between py-1.5 border-b border-slate-100">
              <span className="text-slate-500">{t('Status')}</span>
              <span className="font-medium">{tCode(todayDay?.attendance_status || 'NOT_MARKED')}</span>
            </div>
            <div className="flex justify-between py-1.5 border-b border-slate-100">
              <span className="text-slate-500">{t('First Login')}</span>
              <span className="font-medium">
                {formatInTimezone(todayDay?.login_time as string, tenant?.timezone, {
                  timeStyle: 'short',
                })}
              </span>
            </div>
            <div className="flex justify-between py-1.5 border-b border-slate-100">
              <span className="text-slate-500">{t('Last Logout')}</span>
              <span className="font-medium">
                {formatInTimezone(todayDay?.logout_time as string, tenant?.timezone, {
                  timeStyle: 'short',
                })}
              </span>
            </div>
            <div className="flex justify-between py-1.5 border-b border-slate-100">
              <span className="text-slate-500">{t('Working Hours')}</span>
              <span className="font-medium">{t('{n} hours', { n: String(todayDay?.working_hours || 0) })}</span>
            </div>
            <div className="flex justify-between py-1.5">
              <span className="text-slate-500">{t('Late Arrival')}</span>
              <Badge variant={todayDay?.is_late ? 'amber' : 'emerald'}>
                {todayDay?.is_late ? t('Yes') : t('No')}
              </Badge>
            </div>
          </div>
        </Card>
      </div>
    </div>
  );
}
