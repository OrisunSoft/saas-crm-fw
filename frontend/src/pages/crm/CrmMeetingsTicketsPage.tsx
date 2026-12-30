import React, { useEffect, useState } from 'react';
import { api } from '../../lib/api';
import { useToast } from '../../context/ToastContext';
import { Badge, Card, Modal, PageHeader } from '../../components/ui';
import { Plus, Video } from 'lucide-react';
import { t, tCode } from '../../lib/i18n';

export function CrmMeetingsPage() {
  const { toast } = useToast();
  const [meetings, setMeetings] = useState<Record<string, unknown>[]>([]);
  const [clients, setClients] = useState<Record<string, unknown>[]>([]);
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({
    meetingTitle: '',
    clientId: '',
    meetingDate: '',
    startTime: '11:00',
    location: '',
    meetingLink: '',
  });

  const load = async () => {
    const [m, c] = await Promise.all([api.get('/crm/meetings'), api.get('/crm/clients')]);
    setMeetings(m.data);
    setClients(c.data);
  };

  useEffect(() => {
    load();
  }, []);

  return (
    <div>
      <PageHeader
        title={t('CRM Meetings')}
        subtitle={t('Schedule and track client and project meetings')}
        actions={
          <button
            onClick={() => setOpen(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-slate-900 text-white rounded-lg text-xs font-medium"
          >
            <Plus className="w-4 h-4" /> {t('Schedule Meeting')}
          </button>
        }
      />
      <Card className="overflow-hidden">
        <table className="w-full text-left text-xs">
          <thead>
            <tr className="bg-slate-50 border-b border-slate-200 text-slate-500 uppercase text-2xs">
              <th className="px-4 py-3">{t('Date & Time')}</th>
              <th className="px-4 py-3">{t('Title')}</th>
              <th className="px-4 py-3">{t('Client')}</th>
              <th className="px-4 py-3">Join Link</th>
              <th className="px-4 py-3">{t('Status')}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {meetings.map((m) => (
              <tr key={String(m.id)}>
                <td className="px-4 py-3 font-mono">
                  {String(m.meeting_date).slice(0, 10)} {String(m.start_time).slice(0, 5)}
                </td>
                <td className="px-4 py-3 font-medium">{String(m.meeting_title)}</td>
                <td className="px-4 py-3 text-slate-500">{String(m.client_name || 'Internal')}</td>
                <td className="px-4 py-3">
                  {m.meeting_link ? (
                    <a
                      href={String(m.meeting_link)}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-indigo-600 text-white text-[11px] font-medium hover:bg-indigo-700"
                    >
                      <Video className="w-3 h-3" /> Join
                    </a>
                  ) : (
                    <span className="text-slate-400">{String(m.location || '—')}</span>
                  )}
                </td>
                <td className="px-4 py-3">
                  <Badge variant="blue">{String(m.status)}</Badge>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>

      <Modal open={open} onClose={() => setOpen(false)} title={t('Schedule Meeting')}>
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            await api.post('/crm/meetings', {
              ...form,
              clientId: form.clientId ? Number(form.clientId) : null,
            });
            toast(t('Meeting scheduled'), 'success');
            setOpen(false);
            load();
          }}
          className="space-y-3 text-xs"
        >
          <input
            required
            value={form.meetingTitle}
            onChange={(e) => setForm({ ...form, meetingTitle: e.target.value })}
            placeholder={t('Meeting Title')}
            className="w-full border border-slate-200 rounded-lg px-3 py-2"
          />
          <select
            value={form.clientId}
            onChange={(e) => setForm({ ...form, clientId: e.target.value })}
            className="w-full border border-slate-200 rounded-lg px-3 py-2"
          >
            <option value="">{t('Internal / No Client')}</option>
            {clients.map((c) => (
              <option key={String(c.id)} value={String(c.id)}>
                {String(c.company_name)}
              </option>
            ))}
          </select>
          <div className="grid grid-cols-2 gap-3">
            <input
              type="date"
              required
              value={form.meetingDate}
              onChange={(e) => setForm({ ...form, meetingDate: e.target.value })}
              className="border border-slate-200 rounded-lg px-3 py-2"
            />
            <input
              type="time"
              required
              value={form.startTime}
              onChange={(e) => setForm({ ...form, startTime: e.target.value })}
              className="border border-slate-200 rounded-lg px-3 py-2"
            />
          </div>
          <input
            type="url"
            value={form.meetingLink}
            onChange={(e) => setForm({ ...form, meetingLink: e.target.value })}
            placeholder="Join Link (Google Meet, Zoom, Teams URL)"
            className="w-full border border-slate-200 rounded-lg px-3 py-2"
          />
          <input
            value={form.location}
            onChange={(e) => setForm({ ...form, location: e.target.value })}
            placeholder="Location (optional)"
            className="w-full border border-slate-200 rounded-lg px-3 py-2"
          />
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setOpen(false)} className="px-3 py-2 border border-slate-200 rounded-lg">
              {t('Cancel')}
            </button>
            <button type="submit" className="px-4 py-2 bg-slate-900 text-white rounded-lg font-medium">
              {t('Schedule')}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}

export function CrmTicketsPage() {
  const { toast } = useToast();
  const [tickets, setTickets] = useState<Record<string, unknown>[]>([]);
  const [clients, setClients] = useState<Record<string, unknown>[]>([]);
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({
    ticketNumber: `TKT-${Date.now().toString().slice(-5)}`,
    clientId: '',
    subject: '',
    priority: 'MEDIUM',
  });

  const load = async () => {
    const [ticketList, c] = await Promise.all([api.get('/crm/tickets'), api.get('/crm/clients')]);
    setTickets(ticketList.data);
    setClients(c.data);
  };

  useEffect(() => {
    load();
  }, []);

  return (
    <div>
      <PageHeader
        title={t('Support Tickets')}
        subtitle={t('Client helpdesk, SLA priorities, and issue resolution')}
        actions={
          <button
            onClick={() => setOpen(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-slate-900 text-white rounded-lg text-xs font-medium"
          >
            <Plus className="w-4 h-4" /> {t('New Ticket')}
          </button>
        }
      />

      <Card className="overflow-hidden">
        <table className="w-full text-left text-xs">
          <thead>
            <tr className="bg-slate-50 border-b border-slate-200 text-slate-500 uppercase text-2xs">
              <th className="px-4 py-3">{t('Ticket #')}</th>
              <th className="px-4 py-3">{t('Subject & Client')}</th>
              <th className="px-4 py-3">{t('Priority')}</th>
              <th className="px-4 py-3">{t('Status')}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {tickets.map((ticket) => (
              <tr key={String(ticket.id)}>
                <td className="px-4 py-3 font-mono">{String(ticket.ticket_number)}</td>
                <td className="px-4 py-3">
                  <p className="font-medium text-slate-900">{String(ticket.subject)}</p>
                  <p className="text-slate-500">{String(ticket.client_name)}</p>
                </td>
                <td className="px-4 py-3">
                  <Badge variant={ticket.priority === 'URGENT' || ticket.priority === 'HIGH' ? 'rose' : 'slate'}>
                    {String(ticket.priority)}
                  </Badge>
                </td>
                <td className="px-4 py-3">
                  <select
                    value={String(ticket.status)}
                    onChange={async (e) => {
                      await api.patch(`/crm/tickets/${ticket.id}`, { status: e.target.value });
                      toast(t('Ticket status updated'), 'success');
                      load();
                    }}
                    className="border border-slate-200 rounded px-2 py-1 bg-white"
                  >
                    <option value="OPEN">{tCode('OPEN')}</option>
                    <option value="IN_PROGRESS">{tCode('IN_PROGRESS')}</option>
                    <option value="WAITING_FOR_CLIENT">{tCode('WAITING_FOR_CLIENT')}</option>
                    <option value="RESOLVED">{tCode('RESOLVED')}</option>
                    <option value="CLOSED">{tCode('CLOSED')}</option>
                  </select>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>

      <Modal open={open} onClose={() => setOpen(false)} title={t('Create Support Ticket')}>
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            await api.post('/crm/tickets', {
              ...form,
              clientId: Number(form.clientId),
            });
            toast(t('Ticket created'), 'success');
            setOpen(false);
            load();
          }}
          className="space-y-3 text-xs"
        >
          <select
            required
            value={form.clientId}
            onChange={(e) => setForm({ ...form, clientId: e.target.value })}
            className="w-full border border-slate-200 rounded-lg px-3 py-2"
          >
            <option value="">{t('Select Client...')}</option>
            {clients.map((c) => (
              <option key={String(c.id)} value={String(c.id)}>
                {String(c.company_name)}
              </option>
            ))}
          </select>
          <input
            required
            value={form.subject}
            onChange={(e) => setForm({ ...form, subject: e.target.value })}
            placeholder={t('Subject')}
            className="w-full border border-slate-200 rounded-lg px-3 py-2"
          />
          <select
            value={form.priority}
            onChange={(e) => setForm({ ...form, priority: e.target.value })}
            className="w-full border border-slate-200 rounded-lg px-3 py-2"
          >
            <option value="LOW">{t('LOW')}</option>
            <option value="MEDIUM">{tCode('MEDIUM')}</option>
            <option value="HIGH">{tCode('HIGH')}</option>
            <option value="URGENT">{tCode('URGENT')}</option>
          </select>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setOpen(false)} className="px-3 py-2 border border-slate-200 rounded-lg">
              {t('Cancel')}
            </button>
            <button type="submit" className="px-4 py-2 bg-slate-900 text-white rounded-lg font-medium">
              {t('Create Ticket')}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
