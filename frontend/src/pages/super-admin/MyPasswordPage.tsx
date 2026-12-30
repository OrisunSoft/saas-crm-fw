import React, { useState } from 'react';
import { Card, Field, inputClass, PageHeader, PasswordInput, primaryButton } from '../../components/ui';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { api, errorMessage } from '../../lib/api';
import { t } from '../../lib/i18n';

const EMPTY = { current: '', next: '', again: '' };

export function MyPasswordPage() {
  const { user, logout } = useAuth();
  const { toast } = useToast();
  const [form, setForm] = useState(EMPTY);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (form.next !== form.again) {
      setError(t('The two new passwords are not the same'));
      return;
    }
    setError('');
    setSaving(true);
    try {
      await api.post('/super-admin/password', {
        currentPassword: form.current,
        newPassword: form.next,
      });
    } catch (err) {
      setError(errorMessage(err, t('Could not change the password')));
      setSaving(false);
      return;
    }
    toast(t('Password changed. Sign in with the new one.'), 'success');
    await logout();
  };

  const passwordInput = (label: string, key: keyof typeof EMPTY) => (
    <Field label={label}>
      <PasswordInput
        required
        minLength={key === 'current' ? undefined : 12}
        maxLength={72}
        autoComplete={key === 'current' ? 'current-password' : 'new-password'}
        value={form[key]}
        onChange={(e) => setForm({ ...form, [key]: e.target.value })}
        className={inputClass}
      />
    </Field>
  );

  return (
    <div className="max-w-md">
      <PageHeader title={t('My Password')} subtitle={user?.email} />
      <Card className="p-5">
        <form onSubmit={save} className="space-y-4">
          {passwordInput(t('Current password'), 'current')}
          {passwordInput(t('New password (12 to 72 characters)'), 'next')}
          {passwordInput(t('New password again'), 'again')}
          {error && (
            <p role="alert" className="text-xs text-rose-600">
              {error}
            </p>
          )}
          <p className="text-xs text-slate-500">
            {t('You are signed out on every device and sign in again with the new password.')}
          </p>
          <button type="submit" disabled={saving} className={primaryButton}>
            {t('Change password')}
          </button>
        </form>
      </Card>
    </div>
  );
}
