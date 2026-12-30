import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Clock, LockKeyhole, LockKeyholeOpen, Printer, Settings, Trash2, TriangleAlert } from 'lucide-react';
import { ExportButtons } from '../../components/ExportButtons';
import { PayslipSheets } from '../../components/PayslipSheets';
import {
  Badge, Drawer, inputClass, Modal, PageHeader, plainButton, primaryButton, SkeletonRows, Table, Tabs,
} from '../../components/ui';
import { HoursOf, WorkingHours } from '../../components/WorkingHours';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { api, errorMessage } from '../../lib/api';
import { formatDay, formatInTimezone, formatMonth } from '../../lib/format';
import { t } from '../../lib/i18n';
import { Payslip, rupees } from '../../lib/payroll';
import { AdvancesTab } from './AdvancesTab';
import { SalariesTab } from './SalariesTab';

interface Extra {
  id: number;
  employee_id: number;
  label: string;
  amount: number;
}

interface MonthData {
  month: string;
  closedAt: string | null;
  closedBy: string | null;
  latestClosed: string | null;
  withoutSalary: number;
  extras: Extra[];
  payslips: Payslip[];
}

const thisMonth = () => new Date().toLocaleDateString('en-CA').slice(0, 7);

/** The last 12 months, newest first. */
function lastMonths(): string[] {
  const [year, month] = thisMonth().split('-').map(Number);
  return Array.from({ length: 12 }, (_, i) =>
    new Date(Date.UTC(year, month - 1 - i, 1)).toISOString().slice(0, 7)
  );
}

const amountOf = (slip: Payslip, label: string) =>
  slip.deductions.find((line) => line.label === label)?.amount ?? 0;

/** One row per person, with every tax and deduction in its own column. */
const exportRows = (month: string, slips: Payslip[]) => {
  const labels = [...new Set(slips.flatMap((s) => s.deductions.map((line) => line.label)))];
  return slips.map((slip) => ({
    Month: month,
    Code: slip.employee.code,
    Employee: slip.employee.name,
    Position: slip.employee.designation ?? '',
    'Paid days': slip.days.paid,
    Absent: slip.days.absent,
    Earned: slip.gross,
    ...Object.fromEntries(labels.map((label) => [label, amountOf(slip, label)])),
    'Total deducted': slip.totalDeductions,
    'Net pay': slip.net,
  }));
};

function BonusForm({ slip, month, onSaved }: { slip: Payslip; month: string; onSaved: () => void }) {
  const { toast } = useToast();
  const [form, setForm] = useState({ kind: 'bonus', label: '', amount: '' });
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    const amount = Number(form.amount) * (form.kind === 'bonus' ? 1 : -1);
    try {
      await api.post(`/payroll/extras/${slip.employee.id}`, { month, label: form.label, amount });
      setForm({ kind: 'bonus', label: '', amount: '' });
      onSaved();
    } catch (err) {
      toast(errorMessage(err), 'error');
    }
  };
  return (
    <form onSubmit={save} className="flex flex-wrap gap-2 text-xs">
      <select
        aria-label={t('Type')}
        value={form.kind}
        onChange={(e) => setForm({ ...form, kind: e.target.value })}
        className="rounded-lg border border-slate-200 bg-white px-2 py-2"
      >
        <option value="bonus">{t('Bonus')}</option>
        <option value="cut">{t('Deduction')}</option>
      </select>
      <input
        required
        minLength={2}
        maxLength={100}
        value={form.label}
        onChange={(e) => setForm({ ...form, label: e.target.value })}
        aria-label={t('What for?')}
        placeholder={t('What for?')}
        className="min-w-0 flex-1 rounded-lg border border-slate-200 px-3 py-2"
      />
      <input
        required
        type="number"
        min={1}
        value={form.amount}
        onChange={(e) => setForm({ ...form, amount: e.target.value })}
        aria-label={t('Amount (₹)')}
        placeholder="₹"
        className="w-24 rounded-lg border border-slate-200 px-3 py-2"
      />
      <button type="submit" className={primaryButton}>
        {t('Add')}
      </button>
    </form>
  );
}

/** Everything about one person's month, with the ways to correct it. */
function PersonMonth({ slip, data, onChanged, onHours, onPrint }: {
  slip: Payslip;
  data: MonthData;
  onChanged: () => void;
  onHours: (hours: HoursOf) => void;
  onPrint: () => void;
}) {
  const { toast } = useToast();
  const isOpen = !data.closedAt;
  const extras = data.extras.filter((x) => x.employee_id === slip.employee.id);
  const removeExtra = (id: number) =>
    api
      .delete(`/payroll/extras/${id}`)
      .then(onChanged)
      .catch((err) => toast(errorMessage(err), 'error'));
  const lines = (title: string, items: Payslip['earnings']) => (
    <section>
      <h3 className="mb-1 font-semibold">{title}</h3>
      <ul className="divide-y divide-slate-100">
        {items.map((line, i) => (
          <li key={i} className="flex justify-between gap-3 py-2">
            <span>
              {t(line.label)} {line.note && <span className="text-slate-500">({line.note})</span>}
            </span>
            <span className="tabular-nums">{rupees(line.amount)}</span>
          </li>
        ))}
      </ul>
    </section>
  );
  return (
    <div className="space-y-6">
      <div className="metal-dark flex items-end justify-between rounded-2xl p-5 text-white">
        <div>
          <p className="text-white/70">{t('Net pay')}</p>
          <p className="text-3xl font-semibold tabular-nums">{rupees(slip.net)}</p>
        </div>
        <p className="text-white/70">
          {t('{paid} of {total} days paid', { paid: slip.days.paid, total: slip.days.total })}
        </p>
      </div>
      {isOpen && slip.problems.length > 0 && (
        <section className="rounded-xl bg-amber-50 p-4">
          <h3 className="mb-1 font-semibold">{t('Please check these days')}</h3>
          <ul>
            {slip.problems.map((problem) => (
              <li key={problem.date + problem.text} className="flex items-center justify-between gap-3 py-1.5">
                <span>
                  {formatDay(problem.date)} · {t(problem.text)}
                </span>
                {problem.text === 'No shift is set' ? (
                  <Link to={`/employees/${slip.employee.id}`} className="font-medium underline">
                    {t('Set shift')}
                  </Link>
                ) : (
                  <button
                    onClick={() => onHours({ employee: slip.employee, date: problem.date })}
                    className="font-medium underline"
                  >
                    {t('Add hours')}
                  </button>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
      {lines(t('Earnings'), slip.earnings)}
      {lines(t('Taxes and deductions'), slip.deductions)}
      {isOpen && (
        <section>
          <h3 className="mb-2 font-semibold">{t('Bonus or deduction for this month')}</h3>
          <ul className="mb-2 divide-y divide-slate-100">
            {extras.map((extra) => (
              <li key={extra.id} className="flex items-center justify-between gap-3 py-1.5">
                <span>{extra.label}</span>
                <span className="flex items-center gap-2 tabular-nums">
                  {rupees(extra.amount)}
                  <button
                    onClick={() => removeExtra(extra.id)}
                    aria-label={t('Delete')}
                    className="rounded-md p-1.5 text-slate-500 hover:bg-rose-50 hover:text-rose-600"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </span>
              </li>
            ))}
          </ul>
          <BonusForm slip={slip} month={data.month} onSaved={onChanged} />
        </section>
      )}
      <button onClick={onPrint} className={`w-full ${primaryButton}`}>
        <Printer className="h-4 w-4" /> {t('Payslip PDF')}
      </button>
    </div>
  );
}

function MonthTab({ onPrint }: { onPrint: (slips: Payslip[], month: string, isDraft: boolean) => void }) {
  const { tenant } = useAuth();
  const { toast } = useToast();
  const [month, setMonth] = useState(thisMonth);
  const [data, setData] = useState<MonthData | null>(null);
  const [openId, setOpenId] = useState<number | null>(null);
  const [hours, setHours] = useState<HoursOf | null>(null);
  const [asking, setAsking] = useState<'close' | 'reopen' | null>(null);
  const [saving, setSaving] = useState(false);

  const load = () =>
    api
      .get(`/payroll/months/${month}`)
      .then((res) => setData(res.data))
      .catch((err) => toast(errorMessage(err), 'error'));
  useEffect(() => {
    setData(null);
    load();
  }, [month]);

  const change = async () => {
    setSaving(true);
    try {
      await api.post(`/payroll/months/${month}/${asking}`);
      toast(asking === 'close' ? t('Month closed') : t('Month is open again'), 'success');
      await load();
    } catch (err) {
      toast(errorMessage(err), 'error');
    } finally {
      setAsking(null);
      setSaving(false);
    }
  };

  const slips = data?.payslips ?? [];
  const problems = data?.closedAt ? 0 : slips.reduce((sum, s) => sum + s.problems.length, 0);
  const isRunning = month === thisMonth();
  const open = slips.find((s) => s.employee.id === openId) ?? null;
  const total = (value: (slip: Payslip) => number) => rupees(slips.reduce((sum, s) => sum + value(s), 0));

  return (
    <>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <select
          aria-label={t('Month')}
          value={month}
          onChange={(e) => setMonth(e.target.value)}
          className={`!w-auto text-sm font-medium ${inputClass}`}
        >
          {lastMonths().map((m) => (
            <option key={m} value={m}>
              {formatMonth(m)}
            </option>
          ))}
        </select>
        <div className="flex flex-wrap gap-2">
          {data && !data.closedAt && (
            <button onClick={() => setHours({})} className={plainButton}>
              <Clock className="h-4 w-4" /> {t('Add working hours')}
            </button>
          )}
          <ExportButtons name={`payroll-${month}`} rows={() => exportRows(month, slips)} />
          <button
            onClick={() => onPrint(slips, month, !data!.closedAt)}
            disabled={slips.length === 0}
            className={plainButton}
          >
            <Printer className="h-4 w-4" /> {t('All payslips')}
          </button>
          {data?.closedAt
            ? data.latestClosed === month && (
                <button onClick={() => setAsking('reopen')} className={plainButton}>
                  <LockKeyholeOpen className="h-4 w-4" /> {t('Open again')}
                </button>
              )
            : (
                <button
                  onClick={() => setAsking('close')}
                  disabled={isRunning || slips.length === 0}
                  className={primaryButton}
                >
                  <LockKeyhole className="h-4 w-4" /> {t('Close month')}
                </button>
              )}
        </div>
      </div>

      {data && (
        <p className="mb-4 text-xs text-slate-600">
          {data.closedAt
            ? t('Closed on {time} by {name}. These payslips no longer change.', {
                time: formatInTimezone(data.closedAt, tenant?.timezone),
                name: data.closedBy ?? '–',
              })
            : isRunning
            ? t('This month is still running. The amounts assume that nobody is absent from today on.')
            : t('This month is not closed yet. Check it, then close it to make the final payslips.')}
          {data.withoutSalary > 0 && (
            <strong className="ml-1 font-semibold">
              {t('{n} people have no salary yet and are missing here.', { n: data.withoutSalary })}
            </strong>
          )}
        </p>
      )}

      {!data ? (
        <SkeletonRows />
      ) : (
        <Table
          headings={[t('Employee'), t('Paid days'), t('Earned'), t('Deducted'), t('Advance'), t('Net pay'), '']}
        >
          {slips.map((slip) => (
            <tr key={slip.employee.id} className="tabular-nums hover:bg-slate-50">
              <td className="px-4 py-3">
                <p className="font-medium text-slate-900">{slip.employee.name}</p>
                <p className="text-slate-500">{slip.employee.designation ?? slip.employee.code}</p>
              </td>
              <td className="px-4 py-3">
                {slip.days.paid} / {slip.days.total}
                {slip.days.lateDays > 0 && (
                  <p className="text-slate-500">{t('{n}× late', { n: slip.days.lateDays })}</p>
                )}
              </td>
              <td className="px-4 py-3">{rupees(slip.gross)}</td>
              <td className="px-4 py-3">
                {rupees(slip.totalDeductions - amountOf(slip, 'Advance repaid'))}
              </td>
              <td className="px-4 py-3">{rupees(amountOf(slip, 'Advance repaid'))}</td>
              <td className="px-4 py-3 text-sm font-semibold">{rupees(slip.net)}</td>
              <td className="px-4 py-3 text-right">
                {!data.closedAt && slip.problems.length > 0 && (
                  <span className="mr-2">
                    <Badge variant="amber">
                      <TriangleAlert className="mr-1 h-3.5 w-3.5" />
                      {t('{n} to check', { n: slip.problems.length })}
                    </Badge>
                  </span>
                )}
                <button onClick={() => setOpenId(slip.employee.id)} className={plainButton}>
                  {t('Details')}
                </button>
              </td>
            </tr>
          ))}
          {slips.length > 0 ? (
            <tr className="bg-slate-50 font-semibold tabular-nums">
              <td className="px-4 py-3">{t('Total')}</td>
              <td />
              <td className="px-4 py-3">{total((s) => s.gross)}</td>
              <td className="px-4 py-3">{total((s) => s.totalDeductions - amountOf(s, 'Advance repaid'))}</td>
              <td className="px-4 py-3">{total((s) => amountOf(s, 'Advance repaid'))}</td>
              <td className="px-4 py-3 text-sm">{total((s) => s.net)}</td>
              <td />
            </tr>
          ) : (
            <tr>
              <td colSpan={7} className="px-4 py-8 text-center text-slate-500">
                {t('Set the salaries first. Then the payroll appears here.')}
              </td>
            </tr>
          )}
        </Table>
      )}

      <Drawer open={Boolean(open)} onClose={() => setOpenId(null)} title={open?.employee.name ?? ''}>
        {open && data && (
          <PersonMonth
            slip={open}
            data={data}
            onChanged={load}
            onHours={setHours}
            onPrint={() => onPrint([open], month, !data.closedAt)}
          />
        )}
      </Drawer>
      <WorkingHours hours={hours} onClose={() => setHours(null)} onSaved={load} />
      <Modal
        open={Boolean(asking)}
        onClose={() => setAsking(null)}
        title={asking === 'reopen' ? t('Open this month again?') : t('Close this month?')}
        maxWidth="max-w-md"
      >
        <p>
          {asking === 'reopen'
            ? t('The payslips of this month are deleted and worked out again. Advance repayments of the month are undone.')
            : t('The payslips become final and the advances are reduced.')}
        </p>
        {asking === 'close' && problems > 0 && (
          <p className="mt-3 flex gap-2 rounded-lg bg-amber-50 p-3 font-medium">
            <TriangleAlert className="h-4 w-4 shrink-0" />
            {t('{n} days still need a check. They are paid as they are now.', { n: problems })}
          </p>
        )}
        <div className="mt-4 flex justify-end gap-2">
          <button onClick={() => setAsking(null)} className={plainButton}>
            {t('Cancel')}
          </button>
          <button onClick={change} disabled={saving} className={primaryButton}>
            {asking === 'reopen' ? t('Open again') : t('Close month')}
          </button>
        </div>
      </Modal>
    </>
  );
}

export function PayrollPage() {
  const [tab, setTab] = useState<'month' | 'salaries' | 'advances'>('month');
  const [print, setPrint] = useState<{ slips: Payslip[]; month: string; isDraft: boolean } | null>(null);

  return (
    <>
      {print && <PayslipSheets {...print} onClose={() => setPrint(null)} />}
      {/* Kept in place while printing, so "Back" returns to the same month. */}
      <div hidden={Boolean(print)}>
        <PageHeader
          title={t('Payroll')}
          subtitle={t('Worked out from attendance, leave, salaries and advances')}
          actions={
            <Link to="/core/business" className={plainButton}>
              <Settings className="h-4 w-4" /> {t('Late rules and taxes')}
            </Link>
          }
        />
        <Tabs
          tabs={{ month: t('Payslips'), salaries: t('Salaries'), advances: t('Advances') }}
          value={tab}
          onChange={setTab}
        />
        {tab === 'month' && (
          <MonthTab onPrint={(slips, month, isDraft) => setPrint({ slips, month, isDraft })} />
        )}
        {tab === 'salaries' && <SalariesTab />}
        {tab === 'advances' && <AdvancesTab />}
      </div>
    </>
  );
}
