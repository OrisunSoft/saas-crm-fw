import { useEffect, useState } from 'react';
import { Search } from 'lucide-react';
import { Action, AuditLog, Changes } from '../../components/ChangeLog';
import { Badge, Card, PageHeader, SkeletonRows, Table, Tabs } from '../../components/ui';
import { useToast } from '../../context/ToastContext';
import { api, errorMessage } from '../../lib/api';
import { useClients } from '../../lib/clients';
import { formatInTimezone } from '../../lib/format';
import { t } from '../../lib/i18n';

interface SignIn {
  id: number;
  login_at: string;
  email_attempted: string;
  clients: string | null;
  login_status: 'SUCCESS' | 'FAILED';
  failure_reason: string | null;
  ip_address: string | null;
}

const TEXTS = {
  client: {
    title: t('Client Login Logs'),
    subtitle: t('Who signed in at your clients, and what they changed'),
  },
  admin: {
    title: t('Super Admin Logs'),
    subtitle: t('Every Super Admin sign-in and change'),
  },
};
const TABS = { signIns: t('Sign-ins'), changes: t('Changes') };
const cell = 'px-4 py-2.5';

function SignIns({ rows, showClient }: { rows: SignIn[]; showClient: boolean }) {
  const headings = [
    t('Time (IST)'), t('Email'), ...(showClient ? [t('Client')] : []),
    t('Result'), t('Reason'), t('IP address'),
  ];
  return (
    <Table headings={headings}>
      {rows.map((l) => (
        <tr key={l.id}>
          <td className={`${cell} whitespace-nowrap text-slate-500`}>{formatInTimezone(l.login_at)}</td>
          <td className={`${cell} font-medium`}>{l.email_attempted}</td>
          {showClient && <td className={`${cell} min-w-48`}>{l.clients || '–'}</td>}
          <td className={cell}>
            <Badge variant={l.login_status === 'SUCCESS' ? 'emerald' : 'rose'}>{l.login_status}</Badge>
          </td>
          <td className={`${cell} text-slate-500`}>
            {l.failure_reason ? <Badge>{l.failure_reason}</Badge> : '–'}
          </td>
          <td className={`${cell} text-slate-500`}>{l.ip_address || '–'}</td>
        </tr>
      ))}
    </Table>
  );
}

function ChangeRows({ rows }: { rows: AuditLog[] }) {
  return (
    <Table headings={[t('Time (IST)'), t('Client'), t('Changed by'), t('Action'), t('Details')]}>
      {rows.map((a) => (
        <tr key={a.id} className="align-top">
          <td className={`${cell} whitespace-nowrap text-slate-500`}>{formatInTimezone(a.created_at)}</td>
          <td className={cell}>{a.business_name || t('Platform')}</td>
          <td className={cell}>{a.email || t('System')}</td>
          <td className={cell}>
            <Action log={a} />
          </td>
          <td className={`${cell} max-w-sm`}>
            <Changes log={a} />
          </td>
        </tr>
      ))}
    </Table>
  );
}

/** Sign-ins and changes, of the clients or of the Super Admins. */
export function PlatformLogsPage({ who }: { who: 'client' | 'admin' }) {
  const { clients } = useClients();
  const { toast } = useToast();
  const [tab, setTab] = useState<keyof typeof TABS>('signIns');
  const [clientId, setClientId] = useState('');
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState('');
  const [signIns, setSignIns] = useState<SignIn[]>([]);
  const [changes, setChanges] = useState<AuditLog[]>([]);
  const [loading, setLoading] = useState(true);
  // A Super Admin signs in to the platform, not to a client.
  const hasClientFilter = who === 'client' || tab === 'changes';

  useEffect(() => {
    const params = { who, q: query, tenantId: hasClientFilter ? clientId : '' };
    let isLatest = true;
    setLoading(true);
    const request =
      tab === 'signIns'
        ? api.get('/super-admin/login-logs', { params }).then((res) => isLatest && setSignIns(res.data))
        : api.get('/super-admin/audit-logs', { params }).then((res) => isLatest && setChanges(res.data));
    request
      .catch((err) => toast(errorMessage(err, t('Could not load the logs')), 'error'))
      .finally(() => isLatest && setLoading(false));
    return () => {
      isLatest = false;
    };
  }, [who, tab, clientId, query]);

  const count = (tab === 'signIns' ? signIns : changes).length;

  return (
    <div>
      <PageHeader {...TEXTS[who]} />
      <div className="flex flex-wrap items-start justify-between gap-x-3">
        <Tabs tabs={TABS} value={tab} onChange={setTab} />
        <div className="mb-4 flex flex-wrap gap-2">
          {hasClientFilter && (
            <select
              aria-label={t('Client')}
              value={clientId}
              onChange={(e) => setClientId(e.target.value)}
              className="max-w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs"
            >
              <option value="">{t('All clients')}</option>
              {clients.map((c) => (
                <option key={c.id} value={c.id}>{c.business_name}</option>
              ))}
            </select>
          )}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              setQuery(search.trim());
            }}
            className="relative"
          >
            <Search className="absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              aria-label={t('Search')}
              placeholder={t('Search logs, press Enter')}
              className="w-56 max-w-full rounded-lg border border-slate-200 bg-white py-2 pl-8 pr-3 text-xs"
            />
          </form>
        </div>
      </div>
      {loading ? (
        <Card>
          <SkeletonRows />
        </Card>
      ) : count === 0 ? (
        <Card className="p-8 text-center text-xs text-slate-500">
          {t('Nothing here yet. Try another client or search.')}
        </Card>
      ) : tab === 'signIns' ? (
        <SignIns rows={signIns} showClient={who === 'client'} />
      ) : (
        <ChangeRows rows={changes} />
      )}
      {!loading && count >= 100 && (
        <p className="mt-3 text-xs text-slate-500">{t('Showing the newest 100. Search to find older ones.')}</p>
      )}
    </div>
  );
}
