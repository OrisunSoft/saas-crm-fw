import React, { useEffect, useState } from 'react';
import { useToast } from '../context/ToastContext';
import { api, errorMessage } from '../lib/api';
import { t } from '../lib/i18n';
import { Field, inputClass, Modal, plainButton, primaryButton } from './ui';

export interface HoursOf {
  employee?: { id: number; name: string };
  date?: string;
  /** Local date and time, like 2026-12-23T09:00. */
  login?: string;
  logout?: string;
}

const nextDay = (date: string) =>
  new Date(Date.parse(`${date}T00:00Z`) + 86_400_000).toISOString().slice(0, 10);

function HoursForm({ hours, onClose, onSaved }: {
  hours: HoursOf;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { toast } = useToast();
  const [people, setPeople] = useState<{ id: number; full_name: string }[]>([]);
  const [form, setForm] = useState({
    employeeId: hours.employee ? String(hours.employee.id) : '',
    date: hours.date ?? '',
    login: hours.login?.slice(11) || '',
    logout: hours.logout?.slice(11) || '',
    reason: '',
  });
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!hours.employee) api.get('/employees').then((res) => setPeople(res.data));
  }, []);

  const set = (key: keyof typeof form) => ({
    value: form[key],
    required: true,
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
      setForm({ ...form, [key]: e.target.value }),
    className: inputClass,
  });
  const endsNextDay = Boolean(form.login && form.logout && form.logout <= form.login);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await api.post('/attendance/working-hours', {
        employeeId: Number(form.employeeId),
        date: form.date,
        login: `${form.date}T${form.login}`,
        logout: `${endsNextDay ? nextDay(form.date) : form.date}T${form.logout}`,
        reason: form.reason,
      });
      toast(t('Working hours saved'), 'success');
      onSaved();
      onClose();
    } catch (err) {
      toast(errorMessage(err), 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={save} className="space-y-4">
      {hours.employee ? (
        <p className="font-medium">{hours.employee.name}</p>
      ) : (
        <Field label={t('Employee')}>
          <select {...set('employeeId')}>
            <option value="">{t('Choose an employee')}</option>
            {people.map((p) => (
              <option key={p.id} value={p.id}>
                {p.full_name}
              </option>
            ))}
          </select>
        </Field>
      )}
      <Field label={t('Date')}>
        <input type="date" {...set('date')} />
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label={t('Check In')}>
          <input type="time" {...set('login')} />
        </Field>
        <Field label={t('Check Out')}>
          <input type="time" {...set('logout')} />
        </Field>
      </div>
      {endsNextDay && <p className="text-xs text-slate-500">{t('Check-out is on the next day.')}</p>}
      <Field label={t('Reason')}>
        <input
          {...set('reason')}
          minLength={3}
          maxLength={500}
          placeholder={t('For example: forgot to check out')}
        />
      </Field>
      <p className="text-xs text-slate-500">{t('Your name and the reason are saved in the change log.')}</p>
      <div className="flex justify-end gap-2">
        <button type="button" onClick={onClose} className={plainButton}>
          {t('Cancel')}
        </button>
        <button type="submit" disabled={saving} className={primaryButton}>
          {t('Save')}
        </button>
      </div>
    </form>
  );
}

/** Adds or corrects the working hours of one day. Open while `hours` is set. */
export function WorkingHours({ hours, onClose, onSaved }: {
  hours: HoursOf | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  return (
    <Modal open={Boolean(hours)} onClose={onClose} title={t('Working hours')} maxWidth="max-w-md">
      {hours && <HoursForm hours={hours} onClose={onClose} onSaved={onSaved} />}
    </Modal>
  );
}
