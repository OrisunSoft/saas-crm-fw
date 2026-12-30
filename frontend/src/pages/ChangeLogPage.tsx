import React, { useEffect, useState } from 'react';
import { Action, AuditLog, Changes } from '../components/ChangeLog';
import { ExportButtons } from '../components/ExportButtons';
import { PageHeader, SkeletonRows, Table } from '../components/ui';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { api, errorMessage } from '../lib/api';
import { formatInTimezone } from '../lib/format';
import { t } from '../lib/i18n';

interface Member {
  user_id: number;
  full_name: string;
  role_name: string;
}

/** Who changed what in this business. The owner uses it to follow the managers. */
export function ChangeLogPage() {
  const { tenant } = useAuth();
  const { toast } = useToast();
  const [logs, setLogs] = useState<AuditLog[] | null>(null);
  const [members, setMembers] = useState<Member[]>([]);
  const [userId, setUserId] = useState('');

  useEffect(() => {
    // The list still works for someone who may not see all logins.
    api.get('/core/memberships').then((res) => setMembers(res.data)).catch(() => {});
  }, []);
  useEffect(() => {
    api
      .get('/core/audit-logs', { params: { userId: userId || undefined } })
      .then((res) => setLogs(res.data))
      .catch((err) => toast(errorMessage(err), 'error'));
  }, [userId]);

  const time = (log: AuditLog) => formatInTimezone(log.created_at, tenant?.timezone);

  return (
    <div>
      <PageHeader
        title={t('Change Log')}
        subtitle={t('Every change by managers and staff, newest first. Shows the last 200.')}
        actions={
          <>
            <select
              aria-label={t('Person')}
              value={userId}
              onChange={(e) => setUserId(e.target.value)}
              className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs"
            >
              <option value="">{t('Everyone')}</option>
              {members.map((m) => (
                <option key={m.user_id} value={m.user_id}>
                  {m.full_name} ({m.role_name})
                </option>
              ))}
            </select>
            <ExportButtons
              name="change-log"
              rows={() =>
                (logs ?? []).map((log) => ({
                  Time: time(log),
                  Person: log.full_name ?? '',
                  Role: log.role_name ?? '',
                  Action: log.action,
                  Record: `${log.entity_type} ${log.entity_id ?? ''}`.trim(),
                  Before: log.old_values ? JSON.stringify(log.old_values) : '',
                  After: log.new_values ? JSON.stringify(log.new_values) : '',
                }))
              }
            />
          </>
        }
      />
      {!logs ? (
        <SkeletonRows />
      ) : (
        <Table headings={[t('Time'), t('Person'), t('Action'), t('Details')]}>
          {logs.map((log) => (
            <tr key={log.id} className="align-top">
              <td className="whitespace-nowrap px-4 py-3 text-slate-500">{time(log)}</td>
              <td className="px-4 py-3">
                <p className="font-medium">{log.full_name ?? t('System')}</p>
                <p className="text-slate-500">{log.role_name}</p>
              </td>
              <td className="px-4 py-3">
                <Action log={log} />
              </td>
              <td className="max-w-sm px-4 py-3">
                <Changes log={log} />
              </td>
            </tr>
          ))}
          {logs.length === 0 && (
            <tr>
              <td colSpan={4} className="px-4 py-8 text-center text-slate-500">
                {t('No changes yet')}
              </td>
            </tr>
          )}
        </Table>
      )}
    </div>
  );
}
