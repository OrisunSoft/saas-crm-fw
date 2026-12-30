import { useState } from 'react';
import { Plus } from 'lucide-react';
import { Series, StackedBars } from '../../components/charts';
import { PlanModal } from '../../components/PlanModal';
import { StorageStack } from '../../components/StorageStack';
import { Badge, Card, PageHeader, plainButton } from '../../components/ui';
import { useToast } from '../../context/ToastContext';
import { api, errorMessage } from '../../lib/api';
import { Client, STATUS_COLORS, useClients } from '../../lib/clients';
import { formatBytes } from '../../lib/format';
import { t } from '../../lib/i18n';

const STORAGE: Series[] = [
  { key: 'attendance', label: t('Attendance'), color: '#257de0' },
  { key: 'employee', label: t('Employees'), color: '#f47230' },
  { key: 'crm', label: t('CRM'), color: '#00b894' },
  { key: 'workspace', label: t('Logins and logs'), color: '#f2a600' },
  { key: 'files', label: t('Uploaded files'), color: '#ee7fac' },
];

export function StoragePage() {
  const { clients, reload } = useClients();
  const { toast } = useToast();
  const [editing, setEditing] = useState<Client | null>(null);
  const [busyId, setBusyId] = useState<number | null>(null);

  const expandStorage = async (client: Client, addGb: number) => {
    setBusyId(client.id);
    try {
      await api.patch(`/super-admin/tenants/${client.id}/storage`, { addMb: addGb * 1024 });
      toast(t('Added +{gb} GB storage to {name}', { gb: addGb, name: client.business_name }), 'success');
      await reload();
    } catch (err) {
      toast(errorMessage(err, t('Could not update storage')), 'error');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-4">
      <PageHeader
        title={t('Storage')}
        subtitle={t('Each block is 1 GB. Dashed blocks are not in the plan of the client.')}
      />

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {clients.map((c) => {
          const limit = c.storage_limit_mb * 1024 ** 2;
          return (
            <Card key={c.id} className="flex gap-4 p-4">
              <StorageStack used={c.file_bytes} limit={limit} />
              <div className="flex min-w-0 flex-1 flex-col items-start text-xs">
                <h2 className="mb-1 max-w-full break-words text-sm font-semibold">{c.business_name}</h2>
                <Badge variant={STATUS_COLORS[c.status]}>{c.status}</Badge>
                <p className="mt-3 text-base font-semibold">{formatBytes(c.file_bytes)}</p>
                <p className="text-slate-500">
                  {t('of {limit} for files', { limit: formatBytes(limit) })}
                </p>
                <p className="mb-3 mt-1 text-slate-500">
                  {t('Database about {size}', { size: formatBytes(c.database.bytes) })}
                </p>
                <div className="mt-auto flex flex-wrap gap-1.5">
                  {[1, 5, 10].map((gb) => (
                    <button
                      key={gb}
                      type="button"
                      disabled={busyId === c.id}
                      onClick={() => expandStorage(c, gb)}
                      className="inline-flex items-center gap-0.5 rounded-lg border border-sky-200 bg-sky-50 px-2 py-1 text-[11px] font-semibold text-sky-700 hover:bg-sky-100 disabled:opacity-50"
                    >
                      <Plus className="h-3 w-3" /> {gb} GB
                    </button>
                  ))}
                  <button onClick={() => setEditing(c)} className={plainButton}>
                    {t('Change storage')}
                  </button>
                </div>
              </div>
            </Card>
          );
        })}
      </div>

      <Card className="p-5">
        <h2 className="text-base font-semibold">{t('What takes the space')}</h2>
        <p className="mb-4 text-xs text-slate-500">
          {t('File sizes are exact. Database sizes are estimates, because clients share one database.')}{' '}
          {t('Only files count towards the plan.')}
        </p>
        <StackedBars
          title={t('Storage by client')}
          series={STORAGE}
          format={formatBytes}
          rows={clients.map((c) => ({
            id: c.id,
            label: c.business_name,
            values: { ...c.database.groups, files: c.file_bytes },
          }))}
        />
      </Card>

      <PlanModal client={editing} onClose={() => setEditing(null)} onSaved={reload} />
    </div>
  );
}
