import React, { useEffect, useState } from 'react';
import { api, errorMessage, resolveFileUrl } from '../../lib/api';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { Badge, Card, ConfirmDialog, PageHeader } from '../../components/ui';
import { formatInTimezone } from '../../lib/format';
import { Download, Eye, FileUp, Trash2 } from 'lucide-react';
import { t, tCode } from '../../lib/i18n';

export function CrmDocumentsPage() {
  const { tenant } = useAuth();
  const { toast } = useToast();
  const [docs, setDocs] = useState<Record<string, unknown>[]>([]);
  const [file, setFile] = useState<File | null>(null);
  const [visibility, setVisibility] = useState<'INTERNAL' | 'CLIENT'>('INTERNAL');
  const [deleteTarget, setDeleteTarget] = useState<Record<string, unknown> | null>(null);
  const [deleting, setDeleting] = useState(false);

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
              <th className="px-4 py-3 text-right">{t('Actions')}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {docs.map((d) => {
              const fileUrl = resolveFileUrl(String(d.file_path)) ?? String(d.file_path);
              return (
                <tr key={String(d.id)}>
                  <td className="px-4 py-3">
                    <a
                      href={fileUrl}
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
                  <td className="px-4 py-3 text-right">
                    <div className="inline-flex items-center justify-end gap-1.5 whitespace-nowrap">
                      <a
                        href={fileUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                        title={t('View')}
                      >
                        <Eye className="h-3.5 w-3.5" /> {t('View')}
                      </a>
                      <a
                        href={fileUrl}
                        download={String(d.document_name)}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                        title={t('Download')}
                      >
                        <Download className="h-3.5 w-3.5" /> {t('Download')}
                      </a>
                      <button
                        type="button"
                        onClick={() => setDeleteTarget(d)}
                        className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1 text-xs font-medium text-rose-600 hover:bg-rose-100"
                        title={t('Delete')}
                      >
                        <Trash2 className="h-3.5 w-3.5" /> {t('Delete')}
                      </button>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </Card>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title={t('Move Document to Recycle Bin?')}
        message={t('"{name}" will be moved to the 7-Day Recycle Bin and can be restored within 7 days.', {
          name: String(deleteTarget?.document_name || ''),
        })}
        busy={deleting}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={async () => {
          if (!deleteTarget) return;
          setDeleting(true);
          try {
            await api.post('/recycle-bin/soft-delete', {
              entityType: 'document',
              entityId: Number(deleteTarget.id),
            });
            toast(t('Moved to 7-Day Recycle Bin'), 'success');
            setDeleteTarget(null);
            load();
          } catch (err) {
            toast(errorMessage(err, t('Could not delete document')), 'error');
          } finally {
            setDeleting(false);
          }
        }}
      />
    </div>
  );
}
