import React, { useState } from 'react';
import { Copy, Dices, Share2 } from 'lucide-react';
import { useToast } from '../context/ToastContext';
import { api, errorMessage } from '../lib/api';
import { t } from '../lib/i18n';
import { Field, inputClass, Modal, plainButton, primaryButton } from './ui';

export interface NewLogin {
  name: string;
  email: string;
  password: string;
}

// Without letters and numbers that look alike, because people type this from paper or chat.
const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789';

export function makePassword(): string {
  const random = crypto.getRandomValues(new Uint32Array(12));
  return Array.from(random, (n) => LETTERS[n % LETTERS.length]).join('');
}

/** Shows a new login once, so it can be handed to the person. The password is never shown again. */
export function LoginCard({ login }: { login: NewLogin }) {
  const { toast } = useToast();
  const address = `${window.location.origin}/login`;
  const text = [
    `${login.name}`,
    `${t('Address')}: ${address}`,
    `${t('Email')}: ${login.email}`,
    `${t('Password')}: ${login.password}`,
  ].join('\n');

  const copy = async () => {
    await navigator.clipboard.writeText(text);
    toast(t('Copied'), 'success');
  };
  return (
    <div className="space-y-4">
      <p>{t('Give this login to {name}. The password is shown only now.', { name: login.name })}</p>
      <dl className="metal space-y-2 rounded-xl border border-slate-200 p-4">
        {[
          [t('Address'), address],
          [t('Email'), login.email],
          [t('Password'), login.password],
        ].map(([label, value]) => (
          <div key={label}>
            <dt className="text-xs text-slate-500">{label}</dt>
            <dd className="select-all break-all font-mono text-sm font-semibold">{value}</dd>
          </div>
        ))}
      </dl>
      <div className="flex gap-2">
        <button onClick={copy} className={`flex-1 ${primaryButton}`}>
          <Copy className="h-4 w-4" /> {t('Copy')}
        </button>
        {'share' in navigator && (
          // Closing the share window counts as an error, which needs no message.
          <button
            onClick={() => navigator.share({ text }).catch(() => {})}
            className={`flex-1 ${plainButton}`}
          >
            <Share2 className="h-4 w-4" /> {t('Share')}
          </button>
        )}
      </div>
    </div>
  );
}

export function PasswordField({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  return (
    <div className="flex items-end gap-2">
      <div className="flex-1">
        <Field label={t('Password (8 or more)')}>
          <input
            required
            minLength={8}
            maxLength={72}
            autoComplete="off"
            value={value}
            onChange={(e) => onChange(e.target.value)}
            className={`font-mono ${inputClass}`}
          />
        </Field>
      </div>
      <button
        type="button"
        onClick={() => onChange(makePassword())}
        aria-label={t('Make another password')}
        title={t('Make another password')}
        className={`h-[2.375rem] ${plainButton}`}
      >
        <Dices className="h-4 w-4" />
      </button>
    </div>
  );
}

export function LoginReady({ login, onClose }: { login: NewLogin | null; onClose: () => void }) {
  return (
    <Modal open={Boolean(login)} onClose={onClose} title={t('Login is ready')} maxWidth="max-w-md">
      {login && <LoginCard login={login} />}
    </Modal>
  );
}

/** Asks first, then sets a new password and shows it once. */
export function ResetPassword({ person, onClose }: {
  person: { user_id: number; full_name: string; email: string } | null;
  onClose: () => void;
}) {
  const { toast } = useToast();
  const [newLogin, setNewLogin] = useState<NewLogin | null>(null);

  const reset = async () => {
    const password = makePassword();
    try {
      await api.post(`/core/memberships/${person!.user_id}/password`, { password });
      setNewLogin({ name: person!.full_name, email: person!.email, password });
    } catch (err) {
      toast(errorMessage(err, t('Could not change the password')), 'error');
    } finally {
      onClose();
    }
  };
  return (
    <>
      <Modal
        open={Boolean(person)}
        onClose={onClose}
        title={t('Make a new password?')}
        maxWidth="max-w-md"
      >
        <p>
          {t('The old password of {name} stops working and they are signed out.', {
            name: person?.full_name ?? '',
          })}
        </p>
        <div className="mt-4 flex justify-end gap-2">
          <button onClick={onClose} className={plainButton}>
            {t('Cancel')}
          </button>
          <button onClick={reset} className={primaryButton}>
            {t('New password')}
          </button>
        </div>
      </Modal>
      <LoginReady login={newLogin} onClose={() => setNewLogin(null)} />
    </>
  );
}
