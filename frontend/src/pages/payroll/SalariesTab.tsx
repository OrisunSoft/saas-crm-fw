import React, { useEffect, useState } from 'react';
import { ExportButtons } from '../../components/ExportButtons';
import {
  Badge, Field, inputClass, Modal, plainButton, primaryButton, SkeletonRows, Table,
} from '../../components/ui';
import { useToast } from '../../context/ToastContext';
import { api, errorMessage } from '../../lib/api';
import { t } from '../../lib/i18n';
import { rupees } from '../../lib/payroll';

export interface SalaryRow {
  id: number;
  full_name: string;
  employee_code: string;
  designation_name: string | null;
  shift_name: string | null;
  basic: number | null;
  hra: number | null;
  allowance: number | null;
  income_tax: number | null;
  professional_tax: number | null;
  uan: string | null;
}

const fullPay = (row: SalaryRow) =>
  Number(row.basic ?? 0) + Number(row.hra ?? 0) + Number(row.allowance ?? 0);

function SalaryForm({ row, onSaved }: { row: SalaryRow; onSaved: () => void }) {
  const { toast } = useToast();
  const text = (value: unknown) => (value === null ? '' : String(value));
  const [form, setForm] = useState({
    basic: text(row.basic),
    hra: text(row.hra),
    allowance: text(row.allowance),
    income_tax: text(row.income_tax),
    professional_tax: text(row.professional_tax),
    uan: text(row.uan),
  });
  const money = (key: keyof typeof form, label: string, placeholder = '0') => (
    <Field label={label}>
      <input
        type="number"
        min={0}
        step="any"
        required={key === 'basic'}
        placeholder={placeholder}
        value={form[key]}
        onChange={(e) => setForm({ ...form, [key]: e.target.value })}
        className={inputClass}
      />
    </Field>
  );
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api.put(`/payroll/salaries/${row.id}`, {
        basic: Number(form.basic),
        hra: Number(form.hra),
        allowance: Number(form.allowance),
        income_tax: Number(form.income_tax),
        professional_tax: form.professional_tax === '' ? null : Number(form.professional_tax),
        uan: form.uan || null,
      });
      toast(t('Salary saved'), 'success');
      onSaved();
    } catch (err) {
      toast(errorMessage(err), 'error');
    }
  };
  return (
    <form onSubmit={save} className="space-y-5">
      <fieldset className="grid gap-3 sm:grid-cols-3">
        <legend className="mb-2 font-semibold">{t('Pay for a full month (₹)')}</legend>
        {money('basic', t('Basic pay'))}
        {money('hra', t('House rent allowance'))}
        {money('allowance', t('Other allowances'))}
      </fieldset>
      <fieldset className="grid gap-3 sm:grid-cols-3">
        <legend className="mb-2 font-semibold">{t('Taxes every month (₹)')}</legend>
        {money('income_tax', t('Income tax (TDS)'))}
        {money('professional_tax', t('Professional tax'), t('Business rule'))}
        <Field label={t('PF number (UAN)')}>
          <input
            inputMode="numeric"
            pattern="\d{12}"
            title={t('12 digits')}
            value={form.uan}
            onChange={(e) => setForm({ ...form, uan: e.target.value })}
            className={inputClass}
          />
        </Field>
      </fieldset>
      <div className="flex items-center justify-between">
        <p className="font-semibold">
          {t('Total')}: {rupees(Number(form.basic) + Number(form.hra) + Number(form.allowance))}
        </p>
        <button type="submit" className={primaryButton}>
          {t('Save')}
        </button>
      </div>
    </form>
  );
}

export function SalariesTab() {
  const { toast } = useToast();
  const [rows, setRows] = useState<SalaryRow[] | null>(null);
  const [editing, setEditing] = useState<SalaryRow | null>(null);
  const load = () =>
    api
      .get('/payroll/salaries')
      .then((res) => setRows(res.data))
      .catch((err) => toast(errorMessage(err), 'error'));
  useEffect(() => {
    load();
  }, []);

  if (!rows) return <SkeletonRows />;
  return (
    <>
      <div className="mb-4 flex justify-end gap-2">
        <ExportButtons
          name="salaries"
          rows={() =>
            rows.map((row) => ({
              Code: row.employee_code,
              Employee: row.full_name,
              Position: row.designation_name ?? '',
              Shift: row.shift_name ?? '',
              Basic: Number(row.basic ?? 0),
              HRA: Number(row.hra ?? 0),
              Allowances: Number(row.allowance ?? 0),
              Total: fullPay(row),
              TDS: Number(row.income_tax ?? 0),
              UAN: row.uan ?? '',
            }))
          }
        />
      </div>
      <Table headings={[t('Employee'), t('Shift'), t('Basic pay'), t('Allowances'), t('Total'), '']}>
        {rows.map((row) => (
          <tr key={row.id} className="tabular-nums">
            <td className="px-4 py-3">
              <p className="font-medium text-slate-900">{row.full_name}</p>
              <p className="text-slate-500">{row.designation_name ?? row.employee_code}</p>
            </td>
            <td className="px-4 py-3">{row.shift_name ?? <Badge variant="amber">{t('No shift')}</Badge>}</td>
            {row.basic === null ? (
              <td colSpan={3} className="px-4 py-3">
                <Badge variant="amber">{t('No salary yet')}</Badge>
              </td>
            ) : (
              <>
                <td className="px-4 py-3">{rupees(Number(row.basic))}</td>
                <td className="px-4 py-3">{rupees(Number(row.hra) + Number(row.allowance))}</td>
                <td className="px-4 py-3 font-semibold">{rupees(fullPay(row))}</td>
              </>
            )}
            <td className="px-4 py-3 text-right">
              <button
                onClick={() => setEditing(row)}
                className={row.basic === null ? primaryButton : plainButton}
              >
                {row.basic === null ? t('Set salary') : t('Change')}
              </button>
            </td>
          </tr>
        ))}
      </Table>
      <Modal
        open={Boolean(editing)}
        onClose={() => setEditing(null)}
        title={editing?.full_name ?? ''}
        maxWidth="max-w-xl"
      >
        {editing && (
          <SalaryForm
            row={editing}
            onSaved={() => {
              setEditing(null);
              load();
            }}
          />
        )}
      </Modal>
    </>
  );
}
