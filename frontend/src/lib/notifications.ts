import { useCallback, useEffect, useState } from 'react';
import { api } from './api';
import { formatDay, formatMonth } from './format';
import { t } from './i18n';

export interface Notification {
  id: number;
  title: string;
  /** English text with {names}, filled from message_values. */
  message: string;
  message_values: Record<string, string | number> | null;
  notification_type: 'INFO' | 'SUCCESS' | 'WARNING' | 'ALERT';
  reference_type: string | null;
  read_at: string | null;
  created_at: string;
}

const PAGES: Record<string, string> = {
  leave: '/attendance/leaves',
  correction: '/attendance/leaves',
  hours: '/attendance/check-in',
  late: '/attendance/overview',
  punch: '/attendance/punches',
  payslip: '/payroll/mine',
  advance: '/payroll/mine',
  lead: '/crm/leads',
  deal: '/crm/deals',
  task: '/crm/calendar',
  meeting: '/crm/calendar',
  employee_meeting: '/attendance/overview',
  ticket: '/crm/tickets',
  invoice: '/crm/invoices',
  plan: '/core/business',
  chat: '/chat',
};

/** The page a notification is about, if there is one. */
export const pageOf = (n: Notification) => PAGES[n.reference_type ?? ''];

export function messageOf(n: Notification): string {
  const values = { ...n.message_values };
  if (values.date) values.date = formatDay(String(values.date));
  if (values.month) values.month = formatMonth(String(values.month));
  return t(n.message, values);
}

const REFRESH_MS = 60_000;

/** The notifications of the signed-in person, kept up to date while the app is on screen. */
export function useNotifications(tenantId: number | undefined) {
  const [items, setItems] = useState<Notification[]>([]);

  const load = useCallback(() => {
    if (!tenantId || document.hidden) return;
    // The next try comes in a minute, so a failed one needs no message.
    api.get('/core/notifications').then((res) => setItems(res.data)).catch(() => {});
  }, [tenantId]);

  useEffect(() => {
    setItems([]);
    load();
    const timer = setInterval(load, REFRESH_MS);
    document.addEventListener('visibilitychange', load);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', load);
    };
  }, [load]);

  const markRead = async (id: number) => {
    await api.patch(`/core/notifications/${id}/read`);
    load();
  };
  const markAllRead = async () => {
    await api.post('/core/notifications/read-all');
    load();
  };
  return { items, markRead, markAllRead };
}

export type NotificationBox = ReturnType<typeof useNotifications>;
