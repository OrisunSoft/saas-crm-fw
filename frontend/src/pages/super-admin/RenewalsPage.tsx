import { useState } from 'react';
import { CalendarCheck } from 'lucide-react';
import { PlanModal } from '../../components/PlanModal';
import { Badge, EmptyState, PageHeader, plainButton, Table, Tabs } from '../../components/ui';
import {
  Client, ClientModule, daysLeft, getRenewals, moduleName, STATUS_COLORS, useClients,
} from '../../lib/clients';
import { formatDay } from '../../lib/format';
import { t } from '../../lib/i18n';

function TimeLeft({ module }: { module: ClientModule }) {
  if (!module.expires_on) return <Badge>{t('No end date')}</Badge>;
  if (module.is_expired) return <Badge variant="rose">{t('Ended')}</Badge>;
  const days = daysLeft(module.expires_on);
  return <Badge variant={days <= 30 ? 'amber' : 'emerald'}>{t('{n} days left', { n: days })}</Badge>;
}

export function RenewalsPage() {
  const { clients, reload } = useClients();
  const [tab, setTab] = useState<'due' | 'all'>('due');
  const [editing, setEditing] = useState<Client | null>(null);

  const all = getRenewals(clients);
  const due = all.filter((r) => r.isDue);
  const shown = tab === 'due' ? due : all;

  return (
    <div>
      <PageHeader title={t('Renewals')} subtitle={t('When the paid time of each module ends')} />
      <Tabs
        tabs={{ due: `${t('Due in 30 days')} (${due.length})`, all: `${t('All modules')} (${all.length})` }}
        value={tab}
        onChange={setTab}
      />
      {shown.length === 0 ? (
        <EmptyState
          icon={CalendarCheck}
          title={t('Nothing to renew')}
          description={t('No module has ended or ends in the next 30 days.')}
        />
      ) : (
        <Table headings={[t('Client'), t('Module'), t('Paid until'), t('Time left'), '']}>
          {shown.map(({ client, module }) => (
            <tr key={`${client.id}-${module.module_code}`}>
              <td className="px-4 py-2.5">
                <span className="mr-2 font-medium">{client.business_name}</span>
                <Badge variant={STATUS_COLORS[client.status]}>{client.status}</Badge>
              </td>
              <td className="px-4 py-2.5">{moduleName(module.module_code)}</td>
              <td className="whitespace-nowrap px-4 py-2.5">
                {module.expires_on ? `${formatDay(module.expires_on)} ${module.expires_on.slice(0, 4)}` : '–'}
              </td>
              <td className="px-4 py-2.5">
                <TimeLeft module={module} />
              </td>
              <td className="px-4 py-2.5 text-right">
                <button onClick={() => setEditing(client)} className={plainButton}>
                  {t('Renew')}
                </button>
              </td>
            </tr>
          ))}
        </Table>
      )}
      <PlanModal client={editing} onClose={() => setEditing(null)} onSaved={reload} />
    </div>
  );
}
