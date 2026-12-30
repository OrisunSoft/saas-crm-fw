import React, { useEffect, useState } from 'react';
import { FileText, Printer } from 'lucide-react';
import { PayslipSheets } from '../../components/PayslipSheets';
import { EmptyState, PageHeader, plainButton, SkeletonRows, Table } from '../../components/ui';
import { useToast } from '../../context/ToastContext';
import { api, errorMessage } from '../../lib/api';
import { formatMonth } from '../../lib/format';
import { t } from '../../lib/i18n';
import { Payslip, rupees } from '../../lib/payroll';

interface Row {
  month: string;
  details: Payslip;
}

export function MyPayslipsPage() {
  const { toast } = useToast();
  const [rows, setRows] = useState<Row[] | null>(null);
  const [open, setOpen] = useState<Row | null>(null);

  useEffect(() => {
    api
      .get('/payroll/mine')
      .then((res) => setRows(res.data))
      .catch((err) => toast(errorMessage(err), 'error'));
  }, []);

  if (open) return <PayslipSheets slips={[open.details]} month={open.month} onClose={() => setOpen(null)} />;
  return (
    <div>
      <PageHeader title={t('My Payslips')} subtitle={t('Final payslips of closed months')} />
      {!rows ? (
        <SkeletonRows />
      ) : rows.length === 0 ? (
        <EmptyState
          icon={FileText}
          title={t('No payslips yet')}
          description={t('A payslip appears here when the month is closed.')}
        />
      ) : (
        <Table headings={[t('Month'), t('Earned'), t('Deducted'), t('Net pay'), '']}>
          {rows.map((row) => (
            <tr key={row.month} className="tabular-nums">
              <td className="px-4 py-3 font-medium">{formatMonth(row.month)}</td>
              <td className="px-4 py-3">{rupees(row.details.gross)}</td>
              <td className="px-4 py-3">{rupees(row.details.totalDeductions)}</td>
              <td className="px-4 py-3 text-sm font-semibold">{rupees(row.details.net)}</td>
              <td className="px-4 py-3 text-right">
                <button onClick={() => setOpen(row)} className={plainButton}>
                  <Printer className="h-4 w-4" /> {t('Payslip PDF')}
                </button>
              </td>
            </tr>
          ))}
        </Table>
      )}
    </div>
  );
}
