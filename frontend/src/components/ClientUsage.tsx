import { useEffect, useState } from 'react';
import { useToast } from '../context/ToastContext';
import { api, errorMessage } from '../lib/api';
import { Client, STATUS_COLORS } from '../lib/clients';
import { formatDay, formatInTimezone } from '../lib/format';
import { ChartRow, Series, StackedBars, StackedColumns } from './charts';
import { Badge, Card } from './ui';
import { t } from '../lib/i18n';

interface UsageDay {
  tenant_id: number;
  date: string;
  reads: number;
  writes: number;
  last_used_at: string;
}

const ACTIVITY: Series[] = [
  { key: 'reads', label: t('Reads'), color: '#1d1d1f' },
  { key: 'writes', label: t('Writes'), color: '#8e8e93' },
];

const inOrder = (value: number) => value.toLocaleString('en-IN');

/** How much the clients read and write. */
export function ClientUsage({ clients }: { clients: Client[] }) {
  const { toast } = useToast();
  const [days, setDays] = useState<UsageDay[]>([]);
  const [clientId, setClientId] = useState('');

  useEffect(() => {
    api
      .get('/super-admin/usage')
      .then((res) => setDays(res.data))
      .catch((err) => toast(errorMessage(err, t('Could not load usage')), 'error'));
  }, []);

  const shown = clients.filter((c) => !clientId || c.id === Number(clientId));
  const shownDays = days.filter((d) => shown.some((c) => c.id === d.tenant_id));
  const add = (list: UsageDay[]) => ({
    reads: list.reduce((sum, d) => sum + d.reads, 0),
    writes: list.reduce((sum, d) => sum + d.writes, 0),
  });

  const activityRows: ChartRow[] = shown
    .map((c) => {
      const own = days.filter((d) => d.tenant_id === c.id);
      const lastUsed = own[own.length - 1]?.last_used_at;
      return {
        id: c.id,
        label: c.business_name,
        note: (
          <>
            <Badge variant={STATUS_COLORS[c.status]}>{c.status}</Badge>
            <span className="text-slate-500">
              {lastUsed ? t('Last used {time}', { time: formatInTimezone(lastUsed) }) : t('No use recorded yet')}
            </span>
          </>
        ),
        values: add(own),
      };
    })
    .sort((a, b) => b.values.reads + b.values.writes - (a.values.reads + a.values.writes));

  const dates = Array.from({ length: 14 }, (_, i) =>
    new Date(Date.now() - (13 - i) * 86_400_000).toLocaleDateString('en-CA')
  );

  return (
    <div className="space-y-4">
      <select
        aria-label={t('Client')}
        value={clientId}
        onChange={(e) => setClientId(e.target.value)}
        className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs"
      >
        <option value="">{t('All clients')}</option>
        {clients.map((c) => (
          <option key={c.id} value={c.id}>{c.business_name}</option>
        ))}
      </select>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <Card className="p-5">
          <h2 className="text-base font-semibold">{t('Reads and writes per client')}</h2>
          <p className="mb-4 text-xs text-slate-500">
            {t('Last 14 days. A read opens data, a write changes it.')}
          </p>
          <StackedBars
            title={t('Reads and writes per client')}
            series={ACTIVITY}
            format={inOrder}
            rows={activityRows}
          />
        </Card>
        <Card className="p-5">
          <h2 className="text-base font-semibold">{t('Reads and writes per day')}</h2>
          <p className="mb-4 text-xs text-slate-500">{t('Counted from the day this feature was added.')}</p>
          <StackedColumns
            title={t('Reads and writes per day')}
            series={ACTIVITY}
            format={inOrder}
            rows={dates.map((date) => ({
              id: date,
              label: formatDay(date),
              values: add(shownDays.filter((d) => d.date === date)),
            }))}
          />
        </Card>
      </div>
    </div>
  );
}
