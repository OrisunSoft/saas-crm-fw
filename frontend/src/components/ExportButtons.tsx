import React from 'react';
import { FileSpreadsheet, FileText } from 'lucide-react';
import { useToast } from '../context/ToastContext';
import { buildCsv } from '../lib/csv';
import { downloadFile } from '../lib/format';
import { t } from '../lib/i18n';
import { plainButton } from './ui';

/** Saves a list as Excel or CSV. The headings are the names of the fields in `rows`. */
export function ExportButtons({ rows, name }: { rows: () => Record<string, unknown>[]; name: string }) {
  const { toast } = useToast();
  const save = async (type: 'xlsx' | 'csv') => {
    const data = rows();
    if (data.length === 0) return toast(t('There is nothing to export'), 'info');
    if (type === 'csv') return downloadFile(buildCsv(data), `${name}.csv`);
    const { buildExcel } = await import('../lib/excel');
    downloadFile(buildExcel(data, name.slice(0, 31)) as BlobPart, `${name}.xlsx`);
  };
  return (
    <>
      <button onClick={() => save('xlsx')} className={plainButton}>
        <FileSpreadsheet className="w-4 h-4" /> Excel
      </button>
      <button onClick={() => save('csv')} className={plainButton}>
        <FileText className="w-4 h-4" /> CSV
      </button>
    </>
  );
}
