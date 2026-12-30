import React, { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { DisplaySettings } from '../components/DisplaySettings';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { api, errorMessage } from '../lib/api';
import { Download, Eye, EyeOff, Lock, Mail, Monitor, Smartphone } from 'lucide-react';
import { t } from '../lib/i18n';
import { enterKiosk, leaveKiosk } from '../lib/kiosk';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

// The build removes this from production files, so demo passwords never ship.
const DEMO = import.meta.env.DEV
  ? {
      owner: { label: t('Pawar Tech Owner'), email: 'admin@pawartechnology.in', password: 'Pawar@2026' },
      kiosk: { label: t('Pawar Tech Kiosk'), email: 'kiosk@pawartechnology.in', password: 'Kiosk@2026' },
      admin: { label: t('Super Admin'), email: 'admin@pts.com', password: 'Pawar@2026' },
    }
  : null;

export function LoginPage({ portal = 'client' }: { portal?: 'client' | 'admin' | 'kiosk' }) {
  const { login } = useAuth();
  const { toast } = useToast();
  const navigate = useNavigate();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [isInstalled, setIsInstalled] = useState(false);
  const [showInstallHelp, setShowInstallHelp] = useState(false);

  useEffect(() => {
    // Pre-warm cloud API while user types credentials so login is instant
    api.get('/health').catch(() => {});
  }, []);

  useEffect(() => {
    const standalone =
      window.matchMedia?.('(display-mode: standalone)').matches ||
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      Boolean((navigator as any).standalone);
    setIsInstalled(standalone);

    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      setInstallPrompt(e as BeforeInstallPromptEvent);
    };
    const onInstalled = () => {
      setIsInstalled(true);
      setInstallPrompt(null);
      setShowInstallHelp(false);
    };
    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    window.addEventListener('appinstalled', onInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, []);

  const handleInstallPwa = async () => {
    if (installPrompt) {
      await installPrompt.prompt();
      const choice = await installPrompt.userChoice;
      if (choice.outcome === 'accepted') {
        setInstallPrompt(null);
        toast(t('App installed!'), 'success');
      }
      return;
    }
    setShowInstallHelp((v) => !v);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      const { redirectTo } = await login(email, password, 'auto');
      if (redirectTo === '/kiosk') enterKiosk();
      else leaveKiosk();
      toast(t('Signed in successfully'), 'success');
      navigate(redirectTo);
    } catch (err: unknown) {
      toast(errorMessage(err, t('Could not sign in')), 'error');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className={`min-h-screen flex items-center justify-center p-4 ${
        portal === 'admin' || portal === 'kiosk' ? 'metal-dark' : 'metal'
      }`}
    >
      <div className="fixed right-3 top-3">
        <DisplaySettings />
      </div>
      <div className="rise w-full max-w-md bg-white rounded-2xl p-6 sm:p-8 shadow-2xl">
        <div className="flex items-center gap-3 mb-6">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-neutral-950 via-zinc-800 to-neutral-900 ring-1 ring-zinc-400/60 shadow-md">
            <span className="bg-gradient-to-b from-white via-zinc-200 to-zinc-400 bg-clip-text text-sm font-black tracking-tighter text-transparent">
              FW
            </span>
          </div>
          <div>
            <h1 className="text-lg font-bold tracking-tight text-neutral-950">
              {t('Founders')} <span className="font-semibold text-zinc-500">{t('Workplace')}</span>
            </h1>
            <p className="text-xs text-slate-500">
              {t('Role-based sign in (Super Admin, Client & Kiosk)')}
            </p>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              {t('Email or Contact Number')}
            </label>
            <div className="relative">
              <Mail className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                aria-label={t('Email or Contact Number')}
                autoComplete="username"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@company.in or 9876543210"
                className="w-full border border-slate-200 rounded-lg pl-9 pr-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-slate-900"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              {t('Password')}
            </label>
            <div className="relative">
              <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type={showPassword ? 'text' : 'password'}
                aria-label={t('Password')}
                autoComplete="current-password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                onKeyDown={(e) => {
                  if (e.altKey && e.key.toLowerCase() === 'e') {
                    e.preventDefault();
                    setShowPassword((v) => !v);
                  }
                }}
                placeholder="••••••••"
                className="w-full border border-slate-200 rounded-lg bg-white text-slate-900 pl-9 pr-10 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-slate-900"
              />
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  setShowPassword((v) => !v);
                }}
                aria-label={showPassword ? t('Hide password') : t('Show password')}
                title={`${showPassword ? t('Hide password') : t('Show password')} (Alt+E)`}
                className="absolute right-1.5 top-1/2 z-10 -translate-y-1/2 cursor-pointer rounded p-1.5 text-slate-400 hover:text-slate-700"
              >
                {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="w-full bg-slate-900 text-white rounded-lg py-2.5 text-sm font-medium hover:bg-slate-800 disabled:opacity-50 transition-colors"
          >
            {submitting ? t('Signing in...') : t('Sign In')}
          </button>
          <Link
            to="/forgot-password"
            className="block text-center text-xs text-slate-600 hover:text-slate-900"
          >
            {t('Forgot password?')}
          </Link>
        </form>

        {!isInstalled && (
          <div className="mt-4 border-t border-slate-200 pt-4">
            <button
              type="button"
              onClick={handleInstallPwa}
              className="flex w-full items-center justify-center gap-2 rounded-lg border border-zinc-300 bg-zinc-50 px-3 py-2 text-xs font-semibold text-zinc-800 transition-colors hover:border-zinc-400 hover:bg-zinc-100"
            >
              <Download className="h-3.5 w-3.5 text-zinc-700" />
              <span>{t('Download App (Mobile / Tablet / Desktop)')}</span>
            </button>
            {showInstallHelp && (
              <div className="mt-2 rounded-lg border border-zinc-200 bg-zinc-50 p-3 text-[11px] text-zinc-600 space-y-1.5">
                <div className="flex items-start gap-2">
                  <Smartphone className="h-3.5 w-3.5 shrink-0 mt-0.5 text-zinc-700" />
                  <p>
                    <strong className="text-zinc-900">{t('iPhone / iPad (Safari):')}</strong>{' '}
                    {t('Tap the Share icon (↑) and select "Add to Home Screen".')}
                  </p>
                </div>
                <div className="flex items-start gap-2">
                  <Monitor className="h-3.5 w-3.5 shrink-0 mt-0.5 text-zinc-700" />
                  <p>
                    <strong className="text-zinc-900">{t('Android / PC (Chrome / Edge):')}</strong>{' '}
                    {t('Open the browser menu (⋮) and click "Install app" or the install icon in the address bar.')}
                  </p>
                </div>
              </div>
            )}
          </div>
        )}

        {DEMO && (
          <div className="mt-4 space-y-2 border-t border-slate-200 pt-4">
            <div className="grid grid-cols-3 gap-1.5">
              {[DEMO.owner, DEMO.admin, DEMO.kiosk].map((d) => (
                <button
                  key={d.email}
                  type="button"
                  onClick={() => {
                    setEmail(d.email);
                    setPassword(d.password);
                  }}
                  className="rounded-lg border border-slate-200 px-2 py-1.5 text-[11px] text-slate-600 hover:bg-slate-50 truncate"
                  title={`${d.email} / ${d.password}`}
                >
                  {d.label}
                </button>
              ))}
            </div>
          </div>
        )}

      </div>
    </div>
  );
}
