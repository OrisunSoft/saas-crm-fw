import axios from 'axios';
import { t, tCode } from './i18n';

export const apiOrigin = import.meta.env.VITE_API_URL
  ? String(import.meta.env.VITE_API_URL).replace(/\/$/, '')
  : '';

const apiBase = `${apiOrigin}/api`;

/** Resolves backend-hosted /uploads/... and /api/... URLs across static frontend origins. */
export function resolveFileUrl(url?: string | null): string | null {
  if (!url) return null;
  if (
    url.startsWith('http://') ||
    url.startsWith('https://') ||
    url.startsWith('data:') ||
    url.startsWith('blob:')
  ) {
    return url;
  }
  if (url.startsWith('/uploads/') || url.startsWith('/api/')) {
    return `${apiOrigin}${url}`;
  }
  return url;
}

export const api = axios.create({
  baseURL: apiBase,
  withCredentials: true,
  timeout: 45000,
});

// Keep cloud backend warm while app is open
if (typeof window !== 'undefined' && import.meta.env.VITE_API_URL) {
  setInterval(() => {
    if (document.visibilityState === 'visible') {
      fetch(`${apiBase}/health`).catch(() => {});
    }
  }, 4 * 60 * 1000);
}

let accessToken: string | null = localStorage.getItem('nexus_access_token');
let refreshToken: string | null = localStorage.getItem('nexus_refresh_token');

export function setAccessToken(token: string | null) {
  accessToken = token;
  if (token) {
    localStorage.setItem('nexus_access_token', token);
  } else {
    localStorage.removeItem('nexus_access_token');
  }
}

export function setRefreshToken(token: string | null) {
  refreshToken = token;
  if (token) {
    localStorage.setItem('nexus_refresh_token', token);
  } else {
    localStorage.removeItem('nexus_refresh_token');
  }
}

export function getRefreshToken(): string | null {
  return refreshToken;
}

export function getAccessToken(): string | null {
  return accessToken;
}

api.interceptors.request.use((config) => {
  if (accessToken) {
    config.headers.Authorization = `Bearer ${accessToken}`;
  }
  return config;
});

let refreshPromise: Promise<string | null> | null = null;

async function renewToken(): Promise<string | null> {
  try {
    const res = await api.post('/auth/refresh', {
      tenantId: Number(localStorage.getItem('nexus_tenant_id')) || undefined,
      refreshToken: refreshToken || localStorage.getItem('nexus_refresh_token') || undefined,
    });
    setAccessToken(res.data.accessToken);
    if (res.data.refreshToken) setRefreshToken(res.data.refreshToken);
    return res.data.accessToken;
  } catch (err) {
    // Only clear stored credentials if the server explicitly rejected the refresh token (401)
    if (axios.isAxiosError(err) && err.response?.status === 401) {
      setAccessToken(null);
      setRefreshToken(null);
      return null;
    }
    // Transient 502/503/network error (e.g. cold start): keep existing tokens so user is not logged out
    return accessToken;
  }
}

/** Each renewal works only once, so open tabs take turns and share the new token. */
async function renewTokenOnce(): Promise<string | null> {
  // Browsers offer locks only on https and localhost.
  if (!navigator.locks) return renewToken();
  const before = localStorage.getItem('nexus_access_token');
  return navigator.locks.request('nexus_refresh', async () => {
    const now = localStorage.getItem('nexus_access_token');
    if (now === before) return renewToken();
    accessToken = now;
    return now;
  });
}

api.interceptors.response.use(
  (res) => res,
  async (error) => {
    const original = error.config;
    if (!original) return Promise.reject(error);

    // Retry transient 502/503/504 or network errors (e.g. Render cold start) on GET or auth calls
    const status = error.response?.status;
    const isTransient = !error.response || status === 502 || status === 503 || status === 504;
    const isSafeRetry =
      original.method?.toLowerCase() === 'get' ||
      original.url?.includes('/auth/login') ||
      original.url?.includes('/auth/refresh');
    if (isTransient && isSafeRetry && (original._netRetries || 0) < 2) {
      original._netRetries = (original._netRetries || 0) + 1;
      await new Promise((r) => setTimeout(r, 2000 * original._netRetries));
      return api(original);
    }

    if (
      status === 401 &&
      !original._retry &&
      !original.url?.includes('/auth/login') &&
      !original.url?.includes('/auth/refresh')
    ) {
      original._retry = true;
      if (!refreshPromise) {
        refreshPromise = renewTokenOnce().finally(() => {
          refreshPromise = null;
        });
      }
      const newToken = await refreshPromise;
      if (newToken) {
        original.headers.Authorization = `Bearer ${newToken}`;
        return api(original);
      }
    }
    return Promise.reject(error);
  }
);

/** Turns any API error, including form validation errors, into one readable line. */
export function errorMessage(err: unknown, fallback = t('Something went wrong')): string {
  if (!axios.isAxiosError(err)) return fallback;
  const error = err.response?.data?.error;
  if (typeof error === 'string') return t(error);
  const field = Object.entries<string[]>(error?.fieldErrors ?? {})[0];
  return field ? `${tCode(field[0])}: ${t(field[1][0])}` : t(error?.formErrors?.[0] ?? fallback);
}
