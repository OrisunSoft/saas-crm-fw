import React, { useEffect, useState } from 'react';
import { ArrowLeft, Printer } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { api, resolveFileUrl } from '../lib/api';
import { formatMonth } from '../lib/format';
import { t } from '../lib/i18n';
import { Business, Payslip, rupees } from '../lib/payroll';
import { rupeesInWords } from '../lib/rupees';
import { plainButton, primaryButton, SkeletonRows } from './ui';

/** Label and value pairs. Empty values are left out. */
function Facts({ items, className }: { items: [string, unknown][]; className: string }) {
  return (
    <dl className={className}>
      {items
        .filter(([, value]) => value !== null && value !== undefined && value !== '')
        .map(([label, value]) => (
          <div key={label} className="flex justify-between gap-3 py-1">
            <dt className="text-slate-500">{label}</dt>
            <dd className="text-right font-medium">{String(value)}</dd>
          </div>
        ))}
    </dl>
  );
}

function Lines({ title, lines, total, totalLabel }: {
  title: string;
  lines: Payslip['earnings'];
  total: number;
  totalLabel: string;
}) {
  return (
    <div className="flex flex-col">
      <h3 className="border-b border-slate-900 pb-1.5 text-sm font-semibold">{title}</h3>
      <ul className="flex-1 divide-y divide-slate-100">
        {lines.map((line, i) => (
          <li key={i} className="flex justify-between gap-3 py-2">
            <span>
              {t(line.label)}
              {line.note && <span className="block text-slate-500">{line.note}</span>}
              {line.full !== undefined && line.full !== line.amount && (
                <span className="block text-slate-500">
                  {t('of {amount}', { amount: rupees(line.full) })}
                </span>
              )}
            </span>
            <span className="tabular-nums">{rupees(line.amount)}</span>
          </li>
        ))}
        {lines.length === 0 && <li className="py-2 text-slate-500">{t('None')}</li>}
      </ul>
      <p className="flex justify-between border-t border-slate-300 py-2 font-semibold">
        <span>{totalLabel}</span>
        <span className="tabular-nums">{rupees(total)}</span>
      </p>
    </div>
  );
}

function Sheet({ slip, month, business, fallbackName, isDraft }: {
  slip: Payslip;
  month: string;
  business: Business;
  fallbackName: string;
  isDraft: boolean;
}) {
  const { employee: person, days } = slip;
  return (
    <article className="payslip mx-auto mb-6 max-w-[210mm] rounded-2xl border border-slate-200 bg-white p-6 text-xs text-slate-900 sm:p-9">
      <header className="flex flex-wrap items-start justify-between gap-4 border-b-2 border-slate-900 pb-4">
        <div className="flex items-center gap-4">
          {resolveFileUrl(business.logo_url) && (
            <img src={resolveFileUrl(business.logo_url)!} alt="" className="h-16 max-w-48 object-contain" />
          )}
          <div>
            <h2 className="text-lg font-semibold">{business.legal_name || fallbackName}</h2>
            <p className="max-w-sm text-slate-600">{business.address}</p>
            <p className="text-slate-600">
              {[business.phone, business.email, business.website].filter(Boolean).join(' · ')}
            </p>
          </div>
        </div>
        <div className="text-right">
          <p className="text-base font-semibold">{t('Payslip')}</p>
          <p className="text-sm">{formatMonth(month)}</p>
          {isDraft && <p className="mt-1 font-semibold text-rose-600">{t('Draft, not final')}</p>}
        </div>
      </header>

      <div className="grid gap-x-10 border-b border-slate-200 py-3 sm:grid-cols-2 print:grid-cols-2">
        <Facts
          className="divide-y divide-slate-100"
          items={[
            [t('Employee'), person.name],
            [t('Employee code'), person.code],
            [t('Position'), person.designation],
            [t('Department'), person.department],
            [t('Joined on'), person.joinedOn],
            [t('PAN'), person.pan],
            [t('PF number (UAN)'), person.uan],
          ]}
        />
        <Facts
          className="divide-y divide-slate-100"
          items={[
            [t('Days in the month'), days.total],
            [t('Days worked'), days.worked],
            [t('Half days'), days.halfDays || null],
            [t('Weekly offs and holidays'), days.off],
            [t('Paid leave'), days.paidLeave],
            [t('Unpaid leave'), days.unpaidLeave],
            [t('Absent'), days.absent],
            [t('Paid days'), days.paid],
          ]}
        />
      </div>

      <div className="grid gap-x-10 gap-y-5 py-5 sm:grid-cols-2 print:grid-cols-2">
        <Lines
          title={t('Earnings')}
          lines={slip.earnings}
          total={slip.gross}
          totalLabel={t('Total earned')}
        />
        <Lines
          title={t('Taxes and deductions')}
          lines={slip.deductions}
          total={slip.totalDeductions}
          totalLabel={t('Total deducted')}
        />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-900 px-5 py-4">
        <div>
          <p className="text-sm font-semibold">{t('Net pay')}</p>
          <p className="text-slate-600">{rupeesInWords(slip.net)}</p>
        </div>
        <p className="text-2xl font-semibold tabular-nums">{rupees(slip.net)}</p>
      </div>

      <footer className="mt-5 flex flex-wrap justify-between gap-x-6 gap-y-1 text-slate-500">
        <p>
          {[
            business.gstin && `GSTIN ${business.gstin}`,
            business.pan && `PAN ${business.pan}`,
            business.tan && `TAN ${business.tan}`,
            business.pf_code && `PF ${business.pf_code}`,
            business.esi_code && `ESI ${business.esi_code}`,
          ]
            .filter(Boolean)
            .join(' · ')}
        </p>
        <p>{t('Made by computer. No signature is needed.')}</p>
      </footer>
    </article>
  );
}

/** One or more payslips on A4 pages. The print window of the browser saves them as PDF. */
export function PayslipSheets({ slips, month, isDraft = false, onClose }: {
  slips: Payslip[];
  month: string;
  isDraft?: boolean;
  onClose: () => void;
}) {
  const { tenant } = useAuth();
  const [business, setBusiness] = useState<Business | null>(null);

  useEffect(() => {
    api.get('/business').then((res) => setBusiness(res.data));
    window.scrollTo(0, 0);
    // The browser uses the page title as the name of the PDF.
    const oldTitle = document.title;
    const who = slips.length === 1 ? slips[0].employee.name : tenant?.tenantName;
    document.title = `Payslip ${month} ${who}`;
    return () => {
      document.title = oldTitle;
    };
  }, []);

  if (!business) return <SkeletonRows />;
  return (
    <div>
      <div className="no-print mb-5 flex flex-wrap items-center justify-between gap-3">
        <button onClick={onClose} className={plainButton}>
          <ArrowLeft className="h-4 w-4" /> {t('Back')}
        </button>
        <div className="flex items-center gap-3">
          <p className="text-xs text-slate-500">{t('Choose "Save as PDF" in the print window')}</p>
          <button onClick={() => window.print()} className={primaryButton}>
            <Printer className="h-4 w-4" /> {t('Print or save as PDF')}
          </button>
        </div>
      </div>
      {slips.map((slip) => (
        <Sheet
          key={slip.employee.id}
          slip={slip}
          month={month}
          business={business}
          fallbackName={tenant?.tenantName ?? ''}
          isDraft={isDraft}
        />
      ))}
    </div>
  );
}
