import React, { useEffect, useState } from 'react';
import { HandCoins, Trash2 } from 'lucide-react';
import { ExportButtons } from '../../components/ExportButtons';
import {
  Badge, Field, inputClass, Modal, primaryButton, SkeletonRows, Table,
} from '../../components/ui';
import { useToast } from '../../context/ToastContext';
import { api, errorMessage } from '../../lib/api';
import { formatDay } from '../../lib/format';
import { t } from '../../lib/i18n';
import { rupees } from '../../lib/payroll';
import { SalaryRow } from './SalariesTab';

interface Advance {
  id: number;
  full_name: string;
  employee_code: string;
  amount: number;
  monthly_deduction: number;
  balance: number;
  given_on: string;
  note: string | null;
}

const today = () => new Date().toLocaleDateString('en-CA');
const EMPTY = { employeeId: '', amount: '', monthlyDeduction: '', givenOn: '', note: '' };

export function AdvancesTab() {
  const { toast } = useToast();
  const [rows, setRows] = useState<Advance[] | null>(null);
  const [people, setPeople] = useState<SalaryRow[]>([]);
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState(EMPTY);

  const load = () =>
    Promise.all([api.get('/payroll/advances'), api.get('/payroll/salaries')])
      .then(([advances, salaries]) => {
        setRows(advances.data);
        // An advance is taken back from the salary, so a salary has to exist.
        setPeople(salaries.data.filter((p: SalaryRow) => p.basic !== null));
      })
      .catch((err) => toast(errorMessage(err), 'error'));
  useEffect(() => {
    load();
  }, []);

  const field = (key: keyof typeof EMPTY) => ({
    value: form[key],
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
      setForm({ ...form, [key]: e.target.value }),
    className: inputClass,
  });
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api.post(`/payroll/advances/${form.employeeId}`, {
        amount: Number(form.amount),
        monthlyDeduction: Number(form.monthlyDeduction),
        givenOn: form.givenOn,
        note: form.note || undefined,
      });
      toast(t('Advance saved'), 'success');
      setOpen(false);
      load();
    } catch (err) {
      toast(errorMessage(err), 'error');
    }
  };
  const remove = (id: number) =>
    api
      .delete(`/payroll/advances/${id}`)
      .then(load)
      .catch((err) => toast(errorMessage(err), 'error'));

  if (!rows) return <SkeletonRows />;
  const months = Math.ceil(Number(form.amount) / Number(form.monthlyDeduction));
  return (
    <>
      <div className="mb-4 flex flex-wrap justify-end gap-2">
        <ExportButtons
          name="advances"
          rows={() =>
            rows.map((row) => ({
              Code: row.employee_code,
              Employee: row.full_name,
              'Given on': row.given_on,
              Amount: Number(row.amount),
              'Per month': Number(row.monthly_deduction),
              'Still open': Number(row.balance),
              Note: row.note ?? '',
            }))
          }
        />
        <button
          onClick={() => {
            setForm({ ...EMPTY, givenOn: today() });
            setOpen(true);
          }}
          className={primaryButton}
        >
          <HandCoins className="h-4 w-4" /> {t('Give advance')}
        </button>
      </div>
      <Table headings={[t('Employee'), t('Given on'), t('Amount'), t('Per month'), t('Still open'), '']}>
        {rows.map((row) => (
          <tr key={row.id} className="tabular-nums">
            <td className="px-4 py-3">
              <p className="font-medium text-slate-900">{row.full_name}</p>
              <p className="text-slate-500">{row.note}</p>
            </td>
            <td className="px-4 py-3">{formatDay(row.given_on)}</td>
            <td className="px-4 py-3">{rupees(Number(row.amount))}</td>
            <td className="px-4 py-3">{rupees(Number(row.monthly_deduction))}</td>
            <td className="px-4 py-3 font-semibold">
              {Number(row.balance) === 0 ? (
                <Badge variant="emerald">{t('Paid back')}</Badge>
              ) : (
                rupees(Number(row.balance))
              )}
            </td>
            <td className="px-4 py-3 text-right">
              {Number(row.balance) === Number(row.amount) && (
                <button
                  onClick={() => remove(row.id)}
                  aria-label={t('Delete')}
                  className="rounded-md p-2 text-slate-500 hover:bg-rose-50 hover:text-rose-600"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              )}
            </td>
          </tr>
        ))}
        {rows.length === 0 && (
          <tr>
            <td colSpan={6} className="px-4 py-8 text-center text-slate-500">
              {t('No advances yet')}
            </td>
          </tr>
        )}
      </Table>
      <Modal open={open} onClose={() => setOpen(false)} title={t('Give advance')} maxWidth="max-w-md">
        <form onSubmit={save} className="space-y-4">
          <Field label={t('Employee')}>
            <select required {...field('employeeId')}>
              <option value="">{t('Choose an employee')}</option>
              {people.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.full_name}
                </option>
              ))}
            </select>
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label={t('Amount (₹)')}>
              <input type="number" min={1} required {...field('amount')} />
            </Field>
            <Field label={t('Take back per month (₹)')}>
              <input type="number" min={1} max={form.amount} required {...field('monthlyDeduction')} />
            </Field>
          </div>
          {months > 0 && Number.isFinite(months) && (
            <p className="text-xs text-slate-500">{t('Paid back after {n} payslips.', { n: months })}</p>
          )}
          <Field label={t('Given on')}>
            <input type="date" required max={today()} {...field('givenOn')} />
          </Field>
          <Field label={t('Note')}>
            <input maxLength={255} {...field('note')} />
          </Field>
          <button type="submit" className={`w-full ${primaryButton}`}>
            {t('Save')}
          </button>
        </form>
      </Modal>
    </>
  );
}
