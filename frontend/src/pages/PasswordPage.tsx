import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { DisplaySettings } from '../components/DisplaySettings';
import { PasswordInput } from '../components/ui';
import { api, errorMessage } from '../lib/api';
import { t } from '../lib/i18n';

const field =
  'w-full border border-slate-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-slate-900';

/** Asks for a reset link, or sets the new password when opened from that link. */
export function PasswordPage({ reset = false }: { reset?: boolean }) {
  const [value, setValue] = useState('');
  const [done, setDone] = useState('');
  const [error, setError] = useState('');
  const [sending, setSending] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSending(true);
    setError('');
    try {
      if (reset) {
        const token = window.location.hash.slice(1);
        await api.post('/auth/reset-password', { token, newPassword: value });
        setDone('Your new password is saved. You can sign in now.');
      } else {
        setDone(t((await api.post('/auth/forgot-password', { email: value })).data.message));
      }
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="metal min-h-screen flex items-center justify-center p-4">
      <div className="fixed right-3 top-3">
        <DisplaySettings />
      </div>
      <div className="rise w-full max-w-md bg-white rounded-2xl p-6 sm:p-8 shadow-2xl">
        <h1 className="text-lg font-semibold text-slate-900">
          {reset ? t('Choose a new password') : t('Forgot password')}
        </h1>
        {done ? (
          <p role="status" className="mt-4 text-sm text-slate-600">
            {done}
          </p>
        ) : (
          <form onSubmit={submit} className="mt-4 space-y-4">
            <label className="block text-xs font-medium text-slate-700">
              <span className="block mb-1">
                {reset ? t('New password (8 to 72 characters)') : t('Work email')}
              </span>
              {reset ? (
                <PasswordInput
                  autoComplete="new-password"
                  minLength={8}
                  maxLength={72}
                  required
                  value={value}
                  onChange={(e) => setValue(e.target.value)}
                  className={field}
                />
              ) : (
                <input
                  type="email"
                  autoComplete="username"
                  required
                  value={value}
                  onChange={(e) => setValue(e.target.value)}
                  className={field}
                />
              )}
            </label>
            {error && (
              <p role="alert" className="text-sm text-rose-600">
                {error}
              </p>
            )}
            <button
              type="submit"
              disabled={sending}
              className="w-full bg-slate-900 text-white rounded-lg py-2.5 text-sm font-medium hover:bg-slate-800 disabled:opacity-50"
            >
              {sending ? t('Please wait...') : reset ? t('Save password') : t('Send reset link')}
            </button>
          </form>
        )}
        <Link to="/login" className="mt-4 block text-center text-xs text-slate-600 hover:text-slate-900">
          {t('Back to sign in')}
        </Link>
      </div>
    </div>
  );
}
