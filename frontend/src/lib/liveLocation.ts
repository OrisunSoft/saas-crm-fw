import { useEffect, useRef, useState } from 'react';
import { api } from './api';

const TRACKING_KEY = 'nexus_gps_tracking';
const LAST_POS_KEY = 'nexus_last_gps';
const OFFLINE_TOGGLES_KEY = 'nexus_offline_toggles';
const DEVICE_ID_KEY = 'nexus_device_id';
const TRACKING_EVENT = 'nexus-gps-tracking-change';
const GPS_ERROR_EVENT = 'nexus-gps-error-change';
const API_BASE =
  (import.meta.env.VITE_API_URL ? String(import.meta.env.VITE_API_URL).replace(/\/$/, '') : '') + '/api';

let lastGpsErrorMessage: string | null = null;

export function getLastGpsError(): string | null {
  return lastGpsErrorMessage;
}

function setLastGpsError(msg: string | null) {
  if (lastGpsErrorMessage === msg) return;
  lastGpsErrorMessage = msg;
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event(GPS_ERROR_EVENT));
  }
}

export function isIosDevice(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  return (
    /iPhone|iPad|iPod/i.test(ua) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
  );
}

export function getDeviceIdentity(): {
  deviceId: string;
  deviceName: string;
  deviceType: string;
} {
  let deviceId = safeGet(DEVICE_ID_KEY);
  if (!deviceId) {
    deviceId =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `dev-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
    safeSet(DEVICE_ID_KEY, deviceId);
  }
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent || '' : '';
  const isIos =
    /iPhone|iPad|iPod/i.test(ua) ||
    (typeof navigator !== 'undefined' && navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const os = isIos
    ? /iPad/i.test(ua)
      ? 'iPad'
      : 'iPhone'
    : /Android/i.test(ua)
      ? 'Android'
      : /Windows/i.test(ua)
        ? 'Windows'
        : /Mac/i.test(ua)
          ? 'Mac'
          : 'Linux';
  const browser = /Edg/i.test(ua)
    ? 'Edge'
    : /Chrome/i.test(ua) && !/Edg/i.test(ua)
      ? 'Chrome'
      : /Safari/i.test(ua) && !/Chrome/i.test(ua)
        ? 'Safari'
        : /Firefox/i.test(ua)
          ? 'Firefox'
          : 'Browser';
  const deviceType = isIos ? 'iPhone' : /Android/i.test(ua) ? 'Android' : 'Desktop';
  return {
    deviceId,
    deviceName: `${os} • ${browser}`,
    deviceType,
  };
}

function safeGet(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function safeSet(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Ignore storage quota / private-browsing errors on iOS Safari
  }
}

function safeRemove(key: string) {
  try {
    localStorage.removeItem(key);
  } catch {
    // ignore
  }
}

export const isLiveGpsTracking = () => safeGet(TRACKING_KEY) === '1';

export const startLiveGpsTracking = () => {
  safeSet(TRACKING_KEY, '1');
  window.dispatchEvent(new Event(TRACKING_EVENT));
};

export const stopLiveGpsTracking = () => {
  safeRemove(TRACKING_KEY);
  safeRemove(LAST_POS_KEY);
  safeRemove(OFFLINE_TOGGLES_KEY);
  window.dispatchEvent(new Event(TRACKING_EVENT));
};

export function registerLocationServiceWorker() {
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('/sw-location.js').catch(() => {});
  }
}

/**
 * iOS-friendly geolocation helper:
 * Tries high-accuracy GPS first, and falls back to Wi-Fi/Cell triangulation
 * if iOS Safari times out or cannot acquire a satellite lock indoors.
 */
export function getCurrentPositionReliable(): Promise<GeolocationPosition> {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) {
      const err = new Error('Geolocation is not supported on this device');
      setLastGpsError(err.message);
      reject(err);
      return;
    }
    if (typeof window !== 'undefined' && !window.isSecureContext) {
      const msg = 'iPhone/Mobile GPS requires HTTPS. Open the HTTPS link to track location.';
      setLastGpsError(msg);
    }
    const ios = isIosDevice();
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLastGpsError(null);
        resolve(pos);
      },
      (err) => {
        if (err?.code === 1) {
          setLastGpsError(
            ios
              ? 'Location blocked on iPhone. Enable Settings > Privacy & Security > Location Services > Safari Websites.'
              : 'Location permission denied. Please allow location access in browser settings.'
          );
          reject(err);
          return;
        }
        // Code 2 = POSITION_UNAVAILABLE, Code 3 = TIMEOUT (common on iOS indoors with high accuracy)
        navigator.geolocation.getCurrentPosition(
          (pos) => {
            setLastGpsError(null);
            resolve(pos);
          },
          (fallbackErr) => {
            if (fallbackErr?.code === 1) {
              setLastGpsError(
                ios
                  ? 'Location blocked on iPhone. Enable Settings > Privacy & Security > Location Services > Safari Websites.'
                  : 'Location permission denied.'
              );
            } else {
              setLastGpsError('Waiting for GPS/Wi-Fi signal...');
            }
            reject(fallbackErr);
          },
          {
            enableHighAccuracy: false,
            maximumAge: 60000,
            timeout: 15000,
          }
        );
      },
      { enableHighAccuracy: true, maximumAge: ios ? 10000 : 5000, timeout: ios ? 10000 : 20000 }
    );
  });
}

/** Immediately pushes a known GPS sample to /attendance/location (e.g. right on Check-In). */
export async function pushLiveLocationSample(
  latitude: number,
  longitude: number,
  accuracyMeters?: number
) {
  const telemetry = await getDeviceTelemetry();
  const body = {
    latitude,
    longitude,
    accuracyMeters,
    ...telemetry,
  };
  safeSet(LAST_POS_KEY, JSON.stringify(body));
  setLastGpsError(null);
  try {
    await api.post('/attendance/location', body);
  } catch {
    // will retry on next tracker ping
  }
}

export function getNetworkTelemetry(): {
  networkType: string;
  signalBars: number;
  offlineToggles: number;
} {
  const offlineToggles = Number(safeGet(OFFLINE_TOGGLES_KEY) || '0') || 0;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return { networkType: 'OFFLINE', signalBars: 0, offlineToggles };
  }
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const conn = typeof navigator !== 'undefined' ? (navigator as any).connection || (navigator as any).mozConnection || (navigator as any).webkitConnection : null;
  if (!conn) {
    return { networkType: 'Wi-Fi / Online', signalBars: 4, offlineToggles };
  }
  const type = String(conn.type || '').toLowerCase();
  const eff = String(conn.effectiveType || '').toLowerCase();
  const downlink = typeof conn.downlink === 'number' ? conn.downlink : 10;

  let networkType = '4G';
  if (type === 'wifi') networkType = 'Wi-Fi';
  else if (type === 'ethernet') networkType = 'Ethernet';
  else if (eff === '4g') networkType = downlink >= 25 ? '5G/4G' : '4G';
  else if (eff === '3g') networkType = '3G';
  else if (eff === '2g' || eff === 'slow-2g') networkType = '2G';

  let signalBars = 4;
  if (eff === 'slow-2g' || eff === '2g') signalBars = 1;
  else if (eff === '3g') signalBars = 2;
  else if (downlink < 4) signalBars = 3;

  return { networkType, signalBars, offlineToggles };
}

export async function getDeviceTelemetry(): Promise<{
  deviceId: string;
  deviceName: string;
  deviceType: string;
  batteryLevel: number | null;
  batteryCharging: boolean | null;
  networkType: string;
  signalBars: number;
  offlineToggles: number;
}> {
  const net = getNetworkTelemetry();
  const identity = getDeviceIdentity();
  if (identity.deviceType === 'iPhone') {
    return { ...identity, batteryLevel: null, batteryCharging: null, ...net };
  }
  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const nav = navigator as any;
    if (typeof nav.getBattery === 'function') {
      const bat = await nav.getBattery();
      return {
        ...identity,
        batteryLevel: typeof bat?.level === 'number' ? Math.round(bat.level * 100) : null,
        batteryCharging: typeof bat?.charging === 'boolean' ? bat.charging : null,
        ...net,
      };
    }
  } catch {
    // ignore
  }
  return { ...identity, batteryLevel: null, batteryCharging: null, ...net };
}

export function useLiveLocationTracker(canPunch: boolean) {
  const lastSentAt = useRef<number>(0);
  const [active, setActive] = useState(() => isLiveGpsTracking());

  useEffect(() => {
    const sync = () => setActive(isLiveGpsTracking());
    window.addEventListener(TRACKING_EVENT, sync);
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener(TRACKING_EVENT, sync);
      window.removeEventListener('storage', sync);
    };
  }, []);

  // Auto-start live GPS tracking for any active check-in (GPS, Web, Kiosk, or Biometric)
  useEffect(() => {
    if (!canPunch) return;
    let cancelled = false;
    api
      .get<{
        activeSession?: unknown;
        settings?: { live_tracking_enabled?: boolean };
      }>('/attendance/my-status')
      .then((res) => {
        if (cancelled) return;
        if (res.data?.activeSession && res.data?.settings?.live_tracking_enabled !== false) {
          startLiveGpsTracking();
        } else {
          stopLiveGpsTracking();
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [canPunch]);

  useEffect(() => {
    if (!canPunch || !active || !navigator.geolocation) return;
    registerLocationServiceWorker();

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    let wakeLock: any = null;
    const requestWakeLock = async () => {
      try {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const nav = navigator as any;
        if (nav.wakeLock && document.visibilityState === 'visible') {
          wakeLock = await nav.wakeLock.request('screen');
        }
      } catch {
        // WakeLock optional on iOS < 16.4 or low-power mode
      }
    };
    void requestWakeLock();

    const sendPoint = async (lat: number, lng: number, acc?: number, force = false) => {
      const now = Date.now();
      if (!force && now - lastSentAt.current < 10000) return;
      lastSentAt.current = now;
      const telemetry = await getDeviceTelemetry();
      const body = {
        latitude: lat,
        longitude: lng,
        accuracyMeters: acc,
        ...telemetry,
      };
      safeSet(LAST_POS_KEY, JSON.stringify(body));

      try {
        const res = await api.post('/attendance/location', body);
        if (res.data && res.data.tracking === false) {
          stopLiveGpsTracking();
        }
      } catch {
        // Keep tracking locally until network recovers
      }
    };

    const pingFresh = (force = false) => {
      getCurrentPositionReliable()
        .then((pos) => {
          void sendPoint(pos.coords.latitude, pos.coords.longitude, pos.coords.accuracy, force);
        })
        .catch(() => {});
    };

    // Immediate fresh GPS ping when tracking starts
    pingFresh(true);

    let lowAccWatchId: number | null = null;
    const startLowAccuracyWatch = () => {
      if (lowAccWatchId !== null) return;
      lowAccWatchId = navigator.geolocation.watchPosition(
        (pos) => {
          setLastGpsError(null);
          void sendPoint(pos.coords.latitude, pos.coords.longitude, pos.coords.accuracy);
        },
        () => {},
        { enableHighAccuracy: false, maximumAge: 30000, timeout: 30000 }
      );
    };

    const ios = isIosDevice();
    const watchId = navigator.geolocation.watchPosition(
      (pos) => {
        setLastGpsError(null);
        void sendPoint(pos.coords.latitude, pos.coords.longitude, pos.coords.accuracy);
      },
      (err) => {
        if (err?.code === 1) {
          setLastGpsError(
            ios
              ? 'Location blocked on iPhone. Enable Settings > Privacy & Security > Location Services > Safari Websites.'
              : 'Location permission denied.'
          );
        } else if (err && (err.code === 2 || err.code === 3)) {
          // On iPhone indoors, high-accuracy watchPosition times out: fall back to Wi-Fi/Cell watch
          startLowAccuracyWatch();
          pingFresh(false);
        }
      },
      { enableHighAccuracy: true, maximumAge: 10000, timeout: ios ? 12000 : 25000 }
    );

    const intervalId = setInterval(() => {
      pingFresh(false);
    }, 15000);

    const flushOnHide = () => {
      const raw = safeGet(LAST_POS_KEY);
      const token = safeGet('nexus_access_token');
      const tenantId = safeGet('nexus_tenant_id');
      if (!raw || !token) return;
      try {
        const payload = JSON.parse(raw);
        if (navigator.serviceWorker?.controller) {
          navigator.serviceWorker.controller.postMessage({
            type: 'PING_LOCATION',
            payload,
            token,
            tenantId,
          });
        }
        // Always also send keepalive fetch to full API_BASE because iOS Safari suspends Service Workers on background
        void fetch(`${API_BASE}/attendance/location`, {
          method: 'POST',
          keepalive: true,
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
            ...(tenantId ? { 'X-Tenant-Id': tenantId } : {}),
          },
          body: raw,
        });
      } catch {
        // ignore
      }
    };

    const handleVisibility = () => {
      if (document.visibilityState === 'hidden') {
        flushOnHide();
      } else if (document.visibilityState === 'visible') {
        void requestWakeLock();
        pingFresh(true);
      }
    };

    const handlePageShow = () => {
      void requestWakeLock();
      pingFresh(true);
    };

    const handleOffline = () => {
      const prev = Number(safeGet(OFFLINE_TOGGLES_KEY) || '0') || 0;
      safeSet(OFFLINE_TOGGLES_KEY, String(prev + 1));
    };
    const handleOnline = () => {
      pingFresh(true);
    };

    window.addEventListener('pagehide', flushOnHide);
    window.addEventListener('pageshow', handlePageShow);
    window.addEventListener('offline', handleOffline);
    window.addEventListener('online', handleOnline);
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      navigator.geolocation.clearWatch(watchId);
      if (lowAccWatchId !== null) navigator.geolocation.clearWatch(lowAccWatchId);
      clearInterval(intervalId);
      window.removeEventListener('pagehide', flushOnHide);
      window.removeEventListener('pageshow', handlePageShow);
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('online', handleOnline);
      document.removeEventListener('visibilitychange', handleVisibility);
      if (wakeLock?.release) {
        void wakeLock.release().catch(() => {});
      }
    };
  }, [canPunch, active]);
}
