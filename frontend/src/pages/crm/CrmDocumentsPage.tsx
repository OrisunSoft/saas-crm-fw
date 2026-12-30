import React, { useEffect, useState } from 'react';
import { api, errorMessage } from '../../lib/api';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { Badge, Card, PageHeader } from '../../components/ui';
import { formatInTimezone } from '../../lib/format';
import { FileUp } from 'lucide-react';
import { t, tCode } from '../../lib/i18n';

export function CrmDocumentsPage() {
  const { tenant } = useAuth();
  const { toast } = useToast();
  const [docs, setDocs] = useState<Record<string, unknown>[]>([]);
  const [file, setFile] = useState<File | null>(null);
  const [visibility, setVisibility] = useState<'INTERNAL' | 'CLIENT'>('INTERNAL');

  const load = () => api.get('/crm/documents').then((res) => setDocs(res.data));

  useEffect(() => {
    load();
  }, []);

  return (
    <div className="space-y-4">
      <PageHeader
        title={t('CRM Documents')}
        subtitle={t('Manage internal and client-visible contracts, SOWs, and deliverables')}
      />

      <Card className="p-4 flex flex-wrap items-center gap-3 text-xs">
        <input type="file" className="max-w-full" onChange={(e) => setFile(e.target.files?.[0] || null)} />
        <select
          value={visibility}
          onChange={(e) => setVisibility(e.target.value as 'INTERNAL' | 'CLIENT')}
          className="border border-slate-200 rounded-lg px-3 py-1.5"
        >
          <option value="INTERNAL">{tCode('INTERNAL')}</option>
          <option value="CLIENT">{tCode('CLIENT')}</option>
        </select>
        <button
          onClick={async () => {
            if (!file) return;
            const fd = new FormData();
            fd.append('file', file);
            fd.append('visibility', visibility);
            try {
              await api.post('/crm/documents', fd);
              toast(t('Document uploaded'), 'success');
              setFile(null);
              load();
            } catch (err) {
              toast(errorMessage(err, t('Upload failed')), 'error');
            }
          }}
          className="inline-flex items-center gap-1.5 px-3.5 py-1.5 bg-slate-900 text-white rounded-lg font-medium"
        >
          <FileUp className="w-3.5 h-3.5" /> {t('Upload Document')}
        </button>
      </Card>

      <Card className="overflow-hidden">
        <table className="w-full text-left text-xs">
          <thead>
            <tr className="bg-slate-50 border-b border-slate-200 text-slate-500 uppercase text-2xs">
              <th className="px-4 py-3">{t('Document')}</th>
              <th className="px-4 py-3">{t('Visibility')}</th>
              <th className="px-4 py-3">{t('Uploaded')}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {docs.map((d) => (
              <tr key={String(d.id)}>
                <td className="px-4 py-3">
                  <a
                    href={String(d.file_path)}
                    target="_blank"
                    rel="noreferrer"
                    className="font-medium text-slate-900 underline"
                  >
                    {String(d.document_name)}
                  </a>
                </td>
                <td className="px-4 py-3">
                  <Badge variant={d.visibility === 'CLIENT' ? 'emerald' : 'slate'}>
                    {String(d.visibility)}
                  </Badge>
                </td>
                <td className="px-4 py-3 text-slate-500">
                  {formatInTimezone(String(d.uploaded_at), tenant?.timezone)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
    </div>
  );
}
