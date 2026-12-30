import React from 'react';
import { Check, CircleAlert, CircleCheck, Info, TriangleAlert } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { formatInTimezone } from '../lib/format';
import { t } from '../lib/i18n';
import { messageOf, Notification, pageOf } from '../lib/notifications';

const ICONS = {
  INFO: { Icon: Info, colour: 'text-slate-500' },
  SUCCESS: { Icon: CircleCheck, colour: 'text-emerald-600' },
  WARNING: { Icon: TriangleAlert, colour: 'text-amber-600' },
  ALERT: { Icon: CircleAlert, colour: 'text-rose-600' },
};

interface Props {
  item: Notification;
  onRead: (id: number) => void;
  onOpen?: () => void;
}

/** One notification. A click marks it as read and opens the page it is about. */
export function NotificationItem({ item, onRead, onOpen }: Props) {
  const { tenant } = useAuth();
  const navigate = useNavigate();
  const { Icon, colour } = ICONS[item.notification_type];

  const open = () => {
    if (!item.read_at) onRead(item.id);
    const page = pageOf(item);
    if (page) navigate(page);
    onOpen?.();
  };
  return (
    <div className={`flex items-start gap-1 ${item.read_at ? 'bg-white' : 'bg-slate-50'}`}>
      <button onClick={open} className="flex min-w-0 flex-1 gap-3 p-3.5 text-left hover:bg-slate-100">
        <Icon className={`mt-0.5 h-4 w-4 shrink-0 ${colour}`} aria-hidden />
        <span className="min-w-0">
          <span className={`block text-xs text-slate-900 ${item.read_at ? '' : 'font-semibold'}`}>
            {t(item.title)}
          </span>
          <span className="mt-0.5 block text-xs text-slate-600">{messageOf(item)}</span>
          {(() => {
            const match = messageOf(item).match(/https?:\/\/\S+/);
            return match ? (
              <a
                href={match[0]}
                target="_blank"
                rel="noreferrer"
                onClick={(e) => e.stopPropagation()}
                className="mt-1 inline-flex items-center rounded-md bg-slate-900 px-2 py-0.5 text-[10px] font-medium text-white hover:bg-slate-800"
              >
                {t('Open Meeting Link')}
              </a>
            ) : null;
          })()}
          <span className="mt-1 block text-2xs text-slate-500">
            {formatInTimezone(item.created_at, tenant?.timezone)}
          </span>
        </span>
      </button>
      {!item.read_at && (
        <button
          onClick={() => onRead(item.id)}
          aria-label={t('Mark read')}
          title={t('Mark read')}
          className="m-2 rounded-md p-2 text-slate-500 hover:bg-white hover:text-emerald-700"
        >
          <Check className="h-4 w-4" />
        </button>
      )}
    </div>
  );
}
