import React from 'react';
import { Bell } from 'lucide-react';
import { useOutletContext } from 'react-router-dom';
import { NotificationItem } from '../components/NotificationItem';
import { Card, EmptyState, PageHeader, plainButton } from '../components/ui';
import { t } from '../lib/i18n';
import { NotificationBox } from '../lib/notifications';

export function NotificationsPage() {
  const { items, markRead, markAllRead } = useOutletContext<NotificationBox>();
  return (
    <div>
      <PageHeader
        title={t('Notifications Center')}
        subtitle={t('Workspace alerts, approvals, and system updates')}
        actions={
          <button onClick={markAllRead} className={plainButton}>
            {t('Mark all as read')}
          </button>
        }
      />
      {items.length === 0 ? (
        <EmptyState
          icon={Bell}
          title={t('All caught up')}
          description={t('You have no notifications at this time.')}
        />
      ) : (
        <Card className="divide-y divide-slate-100 overflow-hidden">
          {items.map((item) => (
            <NotificationItem key={item.id} item={item} onRead={markRead} />
          ))}
        </Card>
      )}
    </div>
  );
}
