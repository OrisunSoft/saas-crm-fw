import { useSearchParams } from 'react-router-dom';
import { ClientLogins } from '../../components/ClientLogins';
import { Card, Field, inputClass, PageHeader } from '../../components/ui';
import { useClients } from '../../lib/clients';
import { t } from '../../lib/i18n';

export function ClientPasswordsPage() {
  const { clients } = useClients();
  const [params, setParams] = useSearchParams();
  const client = clients.find((c) => String(c.id) === params.get('client')) ?? clients[0];

  return (
    <div className="max-w-3xl">
      <PageHeader
        title={t('Client Passwords')}
        subtitle={t('Set a new password for a client login. You confirm it with your own password.')}
      />
      {client ? (
        <Card className="space-y-5 p-5">
          <Field label={t('Client')}>
            <select
              value={client.id}
              onChange={(e) => setParams({ client: e.target.value }, { replace: true })}
              className={inputClass}
            >
              {clients.map((c) => (
                <option key={c.id} value={c.id}>{c.business_name}</option>
              ))}
            </select>
          </Field>
          <ClientLogins key={client.id} clientId={client.id} />
        </Card>
      ) : (
        <Card className="p-8 text-center text-xs text-slate-500">{t('No clients found')}</Card>
      )}
    </div>
  );
}
