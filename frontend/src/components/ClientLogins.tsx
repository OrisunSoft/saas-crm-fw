import React, { useEffect, useState } from 'react';
import { useToast } from '../context/ToastContext';
import { api, errorMessage } from '../lib/api';
import { formatInTimezone } from '../lib/format';
import { Badge, Field, inputClass, PasswordInput, primaryButton, SkeletonRows } from './ui';
import { t } from '../lib/i18n';

interface Login {
  id: number;
  full_name: string;
  email: string;
  role_name: string;
  account_status: string;
  last_login_at: string | null;
  client_count: number;
}

/** Lists a client's logins. The Super Admin can set a new password for any of them. */
export function ClientLogins({ clientId }: { clientId: number }) {
  const { toast } = useToast();
  const [logins, setLogins] = useState<Login[] | null>(null);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [password, setPassword] = useState('');
  const [adminPassword, setAdminPassword] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    api
      .get(`/super-admin/tenants/${clientId}/logins`)
      .then((res) => setLogins(res.data))
      .catch((err) => toast(errorMessage(err, t('Could not load the logins')), 'error'));
  }, [clientId]);

  const openForm = (id: number | null) => {
    setEditingId(id);
    setPassword('');
    setAdminPassword('');
  };

  const save = async (e: React.FormEvent, login: Login) => {
    e.preventDefault();
    setSaving(true);
    try {
      await api.post(`/super-admin/tenants/${clientId}/logins/${login.id}/password`, {
        password,
        adminPassword,
      });
      toast(t('New password saved for {name}', { name: login.full_name }), 'success');
      openForm(null);
    } catch (err) {
      toast(errorMessage(err, t('Could not change the password')), 'error');
    } finally {
      setSaving(false);
    }
  };

  if (!logins) return <SkeletonRows />;

  return (
    <ul className="divide-y divide-slate-100 text-xs">
      {logins.map((login) => (
        <li key={login.id} className="py-3 first:pt-0">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-sm font-medium">{login.full_name}</p>
              <p className="break-all text-slate-500">{login.email}</p>
              <p className="text-slate-500">
                {login.last_login_at
                  ? t('Last sign-in {time}', { time: formatInTimezone(login.last_login_at) })
                  : t('Never signed in')}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <Badge>{login.role_name}</Badge>
              {login.account_status !== 'ACTIVE' && (
                <Badge variant="amber">{login.account_status}</Badge>
              )}
              <button
                onClick={() => openForm(editingId === login.id ? null : login.id)}
                className="rounded-lg border border-slate-200 px-3 py-1.5 font-medium hover:bg-slate-50"
              >
                {t('Change password')}
              </button>
            </div>
          </div>
          {editingId === login.id && (
            <form onSubmit={(e) => save(e, login)} className="rise mt-3 rounded-xl bg-slate-50 p-3">
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label={t('New password for {name}', { name: login.full_name })}>
                  <PasswordInput
                    required
                    minLength={8}
                    maxLength={72}
                    autoFocus
                    autoComplete="new-password"
                    placeholder={t('8 or more characters')}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className={inputClass}
                  />
                </Field>
                <Field label={t('Your Super Admin password')}>
                  <PasswordInput
                    required
                    autoComplete="off"
                    value={adminPassword}
                    onChange={(e) => setAdminPassword(e.target.value)}
                    className={inputClass}
                  />
                </Field>
              </div>
              <button type="submit" disabled={saving} className={`mt-3 ${primaryButton}`}>
                {t('Save password')}
              </button>
              <p className="mt-2 text-slate-500">
                {t('They are signed out everywhere within 15 minutes, and this change is logged.')}{' '}
                {login.client_count > 1 &&
                  t(
                    'This person works with {n} clients. The new password is for all of them.',
                    { n: login.client_count }
                  )}
              </p>
            </form>
          )}
        </li>
      ))}
      {logins.length === 0 && <li>{t('This client has no logins.')}</li>}
    </ul>
  );
}
