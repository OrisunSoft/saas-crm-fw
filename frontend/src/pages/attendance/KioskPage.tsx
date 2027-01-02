import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  CircleCheck,
  Copy,
  LogIn,
  LogOut,
  Power,
  Smartphone,
  TriangleAlert,
  UserPlus,
  X,
} from 'lucide-react';
import { BrandLogo } from '../../components/BrandLogo';
import { CameraView } from '../../components/CameraView';
import { DisplaySettings } from '../../components/DisplaySettings';
import { Avatar } from '../../components/EmployeeCard';
import { startLiveGpsTracking, stopLiveGpsTracking } from '../../lib/liveLocation';
import { Modal } from '../../components/ui';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { api, errorMessage } from '../../lib/api';
import { formatInTimezone } from '../../lib/format';
import { t } from '../../lib/i18n';
import { enterKiosk, leaveKiosk } from '../../lib/kiosk';
import { useCamera, wait } from '../../lib/useCamera';

interface Result {
  name: string;
  photo: string | null;
  punchType: 'IN' | 'OUT';
  at: string;
  already: boolean;
}

type Step =
  | { name: 'ready' | 'straight' | 'checking' }
  | { name: 'turn'; side: 'left' | 'right' }
  | { name: 'done'; result: Result; results?: Result[] }
  | { name: 'failed'; text: string };

const READY: Step = { name: 'ready' };

function Clock({ timeZone }: { timeZone?: string }) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(timer);
  }, []);
  const show = (options: Intl.DateTimeFormatOptions) =>
    formatInTimezone(now.toISOString(), timeZone, options);
  return (
    <div>
      <p className="text-5xl font-semibold tabular-nums tracking-tight sm:text-6xl">
        {show({ hour: '2-digit', minute: '2-digit' })}
      </p>
      <p className="mt-1 text-base text-white/70">{show({ dateStyle: 'full' })}</p>
    </div>
  );
}

function ResultCard({ result, timeZone }: { result: Result; timeZone?: string }) {
  const time = formatInTimezone(result.at, timeZone, { timeStyle: 'short' });
  const text = result.already
    ? result.punchType === 'IN'
      ? t('Already checked in at {time}', { time })
      : t('Already checked out at {time}', { time })
    : result.punchType === 'IN'
    ? t('Checked in at {time}', { time })
    : t('Checked out at {time}', { time });
  return (
    <div className="rise flex items-center gap-4 rounded-2xl bg-white p-5 text-slate-900">
      <Avatar name={result.name} photo={result.photo} className="h-20 w-20 text-xl" />
      <div>
        <p className="text-xl font-semibold">{result.name}</p>
        <p className="mt-1 flex items-center gap-1.5 text-base">
          <CircleCheck className="h-5 w-5 text-emerald-600" /> {text}
        </p>
      </div>
    </div>
  );
}

function makeKioskPassword() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789';
  return Array.from({ length: 10 }, () => chars[Math.floor(Math.random() * chars.length)]).join('') + '!9';
}

interface KioskMember {
  user_id: number;
  full_name: string;
  email: string;
  role_name: string;
  account_status: string;
}

export function KioskPage() {
  const { tenant, logout, hasPermission } = useAuth();
  const { toast } = useToast();
  const navigate = useNavigate();
  const camera = useCamera();
  const [step, setStep] = useState<Step>(READY);
  const onlyKiosk = tenant?.permissions.join() === 'attendance.kiosk';
  const [autoDetect, setAutoDetect] = useState(!onlyKiosk);

  const [loginsOpen, setLoginsOpen] = useState(false);
  const [kioskUsers, setKioskUsers] = useState<KioskMember[]>([]);
  const [kioskRoleId, setKioskRoleId] = useState<number | null>(null);
  const [loadingLogins, setLoadingLogins] = useState(false);
  const [creating, setCreating] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [form, setForm] = useState({ fullName: '', email: '', password: makeKioskPassword() });
  const [createdCreds, setCreatedCreds] = useState<{ email: string; password: string } | null>(null);

  useEffect(() => {
    if (onlyKiosk) enterKiosk();
  }, [onlyKiosk]);

  const kioskLoginUrl = `${window.location.origin}/kiosk/login`;

  const copyText = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 1800);
    } catch {
      toast(t('Could not copy to clipboard'), 'error');
    }
  };

  const openLoginsModal = async () => {
    setLoginsOpen(true);
    setCreatedCreds(null);
    setForm({ fullName: '', email: '', password: makeKioskPassword() });
    setLoadingLogins(true);
    try {
      const [mRes, rRes] = await Promise.all([api.get('/core/memberships'), api.get('/core/roles')]);
      const members = (mRes.data || []) as KioskMember[];
      const roles = (rRes.data || []) as { id: number; role_name: string }[];
      const kRole = roles.find((r) => r.role_name.toLowerCase() === 'kiosk');
      setKioskRoleId(kRole?.id ?? null);
      setKioskUsers(members.filter((m) => m.role_name.toLowerCase() === 'kiosk'));
    } catch (err) {
      toast(errorMessage(err, t('Failed to load kiosk logins')), 'error');
    } finally {
      setLoadingLogins(false);
    }
  };

  const handleCreateKioskLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!kioskRoleId) {
      toast(t('Kiosk role not found in this workspace'), 'error');
      return;
    }
    setCreating(true);
    try {
      await api.post('/core/memberships', {
        fullName: form.fullName.trim(),
        email: form.email.trim(),
        password: form.password,
        roleId: kioskRoleId,
        dataScope: 'ALL',
      });
      setCreatedCreds({ email: form.email.trim(), password: form.password });
      toast(t('Kiosk login created'), 'success');
      setForm({ fullName: '', email: '', password: makeKioskPassword() });
      const mRes = await api.get('/core/memberships');
      const members = (mRes.data || []) as KioskMember[];
      setKioskUsers(members.filter((m) => m.role_name.toLowerCase() === 'kiosk'));
    } catch (err) {
      toast(errorMessage(err, t('Failed to create kiosk login')), 'error');
    } finally {
      setCreating(false);
    }
  };

  const handleClose = async () => {
    if (onlyKiosk) {
      await logout();
      navigate('/kiosk/login', { replace: true });
    } else {
      leaveKiosk();
      navigate('/attendance/overview');
    }
  };

  // Auto-detect face when camera is ready and Auto-Detect is enabled.
  useEffect(() => {
    if (!autoDetect || !camera.ready || step.name !== 'ready') return;
    const timer = setTimeout(() => {
      punch('AUTO');
    }, 700);
    return () => clearTimeout(timer);
  }, [autoDetect, camera.ready, step.name]);

  // After a match or failure: show entry/exit time popup, and return to Dashboard for regular users.
  useEffect(() => {
    if (step.name !== 'done' && step.name !== 'failed') return;
    if (step.name === 'done') {
      const time = formatInTimezone(step.result.at, tenant?.timezone, { timeStyle: 'short' });
      const msg = step.result.already
        ? step.result.punchType === 'IN'
          ? t('{name} already checked in at {time}', { name: step.result.name, time })
          : t('{name} already checked out at {time}', { name: step.result.name, time })
        : step.result.punchType === 'IN'
          ? t('{name} checked in at {time}', { name: step.result.name, time })
          : t('{name} checked out at {time}', { name: step.result.name, time });
      toast(msg, 'success');
      if (!onlyKiosk) {
        const timer = setTimeout(() => {
          leaveKiosk();
          navigate('/', { replace: true });
        }, 2200);
        return () => clearTimeout(timer);
      }
    }
    const timer = setTimeout(() => setStep(READY), step.name === 'done' ? 4000 : 5000);
    return () => clearTimeout(timer);
  }, [step, onlyKiosk, tenant?.timezone]);

  const punch = async (punchType: 'IN' | 'OUT' | 'AUTO') => {
    setStep({ name: 'checking' });
    try {
      // Fast Multi-Face Instant Scan (single frame, no left/right head-turn wait)
      const [photo] = await camera.takePhotos(1, 50);
      const res = await api.post('/attendance/face/kiosk/fast-punch', {
        photo,
        punchType,
      });
      const results: Result[] = res.data.results || (res.data.result ? [res.data.result] : []);
      const first = results[0];
      if (!onlyKiosk && first) {
        if (first.punchType === 'IN') {
          startLiveGpsTracking();
        } else if (first.punchType === 'OUT') {
          stopLiveGpsTracking();
        }
      }
      if (results.length > 1) {
        toast(`${results.length} people punched ${first?.punchType || ''}!`, 'success');
      }
      setStep({ name: 'done', result: first, results });
    } catch (err) {
      setStep({ name: 'failed', text: errorMessage(err) });
    }
  };

  const isBusy = ['straight', 'turn', 'checking'].includes(step.name);
  // The front camera is mirrored, so the person's own left is also left on the screen.
  const arrowLeft = step.name === 'turn' && (step.side === 'left') === camera.isMirrored;

  return (
    <div className="metal-dark flex min-h-dvh flex-col gap-5 p-4 text-white sm:p-6">
      <header className="flex items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <span className="rounded-xl bg-white p-1.5">
            <BrandLogo url={tenant?.logoUrl} className="h-9" />
          </span>
          <h1 className="truncate text-lg font-semibold">{tenant?.tenantName}</h1>
        </div>
        <div className="flex items-center gap-2 text-slate-900">
          <button
            type="button"
            onClick={() => setAutoDetect((v) => !v)}
            className={`flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-medium transition-colors ${
              autoDetect ? 'bg-emerald-500 text-white' : 'bg-white/10 text-white hover:bg-white/20'
            }`}
          >
            <span className={`h-2 w-2 rounded-full ${autoDetect ? 'bg-white animate-pulse' : 'bg-white/40'}`} />
            <span>{autoDetect ? t('Auto-Detect ON') : t('Auto-Detect OFF')}</span>
          </button>
          <DisplaySettings />
          {!onlyKiosk && hasPermission('users.manage') && (
            <button
              onClick={openLoginsModal}
              title={t('Kiosk Logins (Mobile & Tablet)')}
              className="flex items-center gap-1.5 rounded-lg bg-white/10 px-3 py-2 text-xs font-medium text-white hover:bg-white/20"
            >
              <Smartphone className="h-4 w-4" />
              <span className="hidden sm:inline">{t('Kiosk Logins')}</span>
            </button>
          )}
          <button
            onClick={handleClose}
            title={onlyKiosk ? t('Sign out and close the kiosk') : t('Close kiosk without signing out')}
            aria-label={onlyKiosk ? t('Sign out and close the kiosk') : t('Close kiosk without signing out')}
            className="flex items-center gap-1.5 rounded-lg bg-white/10 px-3 py-2 text-xs font-medium text-white hover:bg-white/20"
          >
            {onlyKiosk ? (
              <Power className="h-4 w-4" />
            ) : (
              <>
                <X className="h-4 w-4" />
                <span className="hidden sm:inline">{t('Exit Kiosk')}</span>
              </>
            )}
          </button>
        </div>
      </header>

      <main className="mx-auto grid w-full max-w-6xl flex-1 content-center gap-5 lg:grid-cols-[3fr_2fr] lg:gap-10">
        <CameraView camera={camera} className="aspect-[4/3] max-h-[60vh] w-full">
          {step.name === 'turn' && (
            <div className="absolute inset-y-0 left-0 right-0 flex items-center px-4">
              {arrowLeft ? (
                <ArrowLeft className="h-24 w-24 animate-pulse" />
              ) : (
                <ArrowRight className="ml-auto h-24 w-24 animate-pulse" />
              )}
            </div>
          )}
          {isBusy && (
            <p className="absolute inset-x-0 bottom-0 bg-black/70 p-4 text-center text-xl font-semibold">
              {step.name === 'straight' && t('Look straight at the camera')}
              {step.name === 'turn' &&
                (step.side === 'left'
                  ? t('Slowly turn your head to your left')
                  : t('Slowly turn your head to your right'))}
              {step.name === 'checking' && t('Checking...')}
            </p>
          )}
        </CameraView>

        <div className="flex flex-col justify-center gap-5">
          <Clock timeZone={tenant?.timezone} />
          <div aria-live="assertive" className="min-h-[7.5rem]">
            {step.name === 'done' && (
              <div className="space-y-2">
                {(step.results?.length ? step.results : [step.result]).map((r, i) => (
                  <ResultCard key={`${r.name}-${i}`} result={r} timeZone={tenant?.timezone} />
                ))}
                {!onlyKiosk && (
                  <p className="text-center text-xs text-emerald-300">
                    {t('Closing kiosk and returning to Dashboard...')}
                  </p>
                )}
              </div>
            )}
            {step.name === 'failed' && (
              <p className="rise flex items-start gap-3 rounded-2xl bg-white p-5 text-base text-slate-900">
                <TriangleAlert className="h-6 w-6 shrink-0 text-rose-600" /> {step.text}
              </p>
            )}
            {step.name === 'ready' && (
              <p className="text-base text-white/70">
                {t('Stand in front of the camera alone and choose a button.')}
              </p>
            )}
          </div>
          <div className="grid grid-cols-2 gap-3">
            <button
              onClick={() => punch('IN')}
              disabled={isBusy || !camera.ready}
              className="flex flex-col items-center gap-2 rounded-2xl bg-white py-6 text-lg font-semibold text-slate-900 disabled:opacity-40"
            >
              <LogIn className="h-7 w-7" /> {t('Check In')}
            </button>
            <button
              onClick={() => punch('OUT')}
              disabled={isBusy || !camera.ready}
              className="flex flex-col items-center gap-2 rounded-2xl border border-white/40 bg-white/10 py-6 text-lg font-semibold disabled:opacity-40"
            >
              <LogOut className="h-7 w-7" /> {t('Check Out')}
            </button>
          </div>
        </div>
      </main>

      <Modal open={loginsOpen} onClose={() => setLoginsOpen(false)} title={t('Kiosk Logins (Mobile & Tablet)')}>
        <div className="space-y-4 text-xs text-slate-700">
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
            <p className="font-medium text-slate-900">{t('Mobile Kiosk Login Link')}</p>
            <p className="mt-0.5 text-slate-500">
              {t('Open this link on a mobile or tablet and sign in with a Kiosk login to verify faces.')}
            </p>
            <div className="mt-2 flex items-center gap-2">
              <input
                readOnly
                value={kioskLoginUrl}
                className="flex-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-xs text-slate-800"
              />
              <button
                type="button"
                onClick={() => copyText('url', kioskLoginUrl)}
                className="flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-medium text-slate-700 hover:bg-slate-100"
              >
                {copiedKey === 'url' ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                {copiedKey === 'url' ? t('Copied') : t('Copy')}
              </button>
            </div>
          </div>

          {createdCreds && (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-emerald-900">
              <div className="flex items-center justify-between gap-2">
                <p className="font-semibold">{t('Kiosk login ready!')}</p>
                <button
                  type="button"
                  onClick={() =>
                    copyText(
                      'creds',
                      `Kiosk URL: ${kioskLoginUrl}\nEmail: ${createdCreds.email}\nPassword: ${createdCreds.password}`
                    )
                  }
                  className="flex items-center gap-1 rounded-lg bg-emerald-700 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-emerald-800"
                >
                  {copiedKey === 'creds' ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                  {copiedKey === 'creds' ? t('Copied') : t('Copy Details')}
                </button>
              </div>
              <p className="mt-1 font-mono text-[11px]">
                {createdCreds.email} / {createdCreds.password}
              </p>
            </div>
          )}

          <form onSubmit={handleCreateKioskLogin} className="space-y-3 rounded-xl border border-slate-200 p-3">
            <p className="flex items-center gap-1.5 font-semibold text-slate-900">
              <UserPlus className="h-3.5 w-3.5" /> {t('Create New Kiosk Login')}
            </p>
            <div className="grid gap-2.5 sm:grid-cols-2">
              <div>
                <label className="mb-1 block font-medium text-slate-600">{t('Device / Gate Name')}</label>
                <input
                  required
                  value={form.fullName}
                  onChange={(e) => setForm({ ...form, fullName: e.target.value })}
                  placeholder={t('e.g. Main Gate Mobile')}
                  className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs focus:outline-none focus:ring-2 focus:ring-slate-900"
                />
              </div>
              <div>
                <label className="mb-1 block font-medium text-slate-600">{t('Email')}</label>
                <input
                  type="email"
                  required
                  value={form.email}
                  onChange={(e) => setForm({ ...form, email: e.target.value })}
                  placeholder="kiosk-gate@company.in"
                  className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs focus:outline-none focus:ring-2 focus:ring-slate-900"
                />
              </div>
            </div>
            <div>
              <label className="mb-1 block font-medium text-slate-600">{t('Password')}</label>
              <div className="flex items-center gap-2">
                <input
                  required
                  minLength={8}
                  value={form.password}
                  onChange={(e) => setForm({ ...form, password: e.target.value })}
                  className="flex-1 rounded-lg border border-slate-200 px-2.5 py-1.5 font-mono text-xs focus:outline-none focus:ring-2 focus:ring-slate-900"
                />
                <button
                  type="button"
                  onClick={() => setForm({ ...form, password: makeKioskPassword() })}
                  className="rounded-lg border border-slate-200 px-2.5 py-1.5 font-medium text-slate-700 hover:bg-slate-50"
                >
                  {t('Generate')}
                </button>
              </div>
            </div>
            <div className="flex justify-end">
              <button
                type="submit"
                disabled={creating || !kioskRoleId}
                className="rounded-lg bg-slate-900 px-3.5 py-1.5 font-medium text-white hover:bg-slate-800 disabled:opacity-50"
              >
                {creating ? t('Creating...') : t('Create Kiosk Login')}
              </button>
            </div>
          </form>

          <div>
            <p className="mb-1.5 font-semibold text-slate-900">{t('Existing Kiosk Logins')}</p>
            {loadingLogins ? (
              <p className="text-slate-500">{t('Loading...')}</p>
            ) : kioskUsers.length === 0 ? (
              <p className="text-slate-500">{t('No dedicated kiosk logins created yet.')}</p>
            ) : (
              <div className="max-h-40 space-y-1.5 overflow-y-auto">
                {kioskUsers.map((u) => (
                  <div
                    key={u.user_id}
                    className="flex items-center justify-between rounded-lg border border-slate-200 px-2.5 py-2"
                  >
                    <div>
                      <p className="font-medium text-slate-900">{u.full_name}</p>
                      <p className="font-mono text-[11px] text-slate-500">{u.email}</p>
                    </div>
                    <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-medium text-emerald-700">
                      {u.account_status}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </Modal>
    </div>
  );
}
