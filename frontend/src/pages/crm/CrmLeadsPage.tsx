import React, { useEffect, useState } from 'react';
import { api, errorMessage } from '../../lib/api';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { Board } from '../../components/Board';
import { Badge, Card, ConfirmDialog, Drawer, Modal, PageHeader } from '../../components/ui';
import { LEAD_STAGES } from '../../lib/crm';
import { formatCurrencyINR, formatInTimezone } from '../../lib/format';
import { Globe, Kanban, List, Lock, Mail, MessageCircle, Phone, Plus, Send, UserCheck, UserPlus } from 'lucide-react';
import { ExportButtons } from '../../components/ExportButtons';
import { t, tCode } from '../../lib/i18n';

interface Lead {
  id: number;
  company_name: string;
  contact_person: string | null;
  email: string | null;
  phone: string | null;
  source: string | null;
  estimated_value: string;
  status: string;
  priority: string;
  next_followup: string | null;
  assigned_to: number | null;
  assigned_to_name: string | null;
  assignment_status?: 'UNASSIGNED' | 'PENDING' | 'ACCEPTED' | 'DECLINED';
  is_converted: number;
}

interface SalesRep {
  user_id: number;
  full_name: string;
  email: string;
  role_name: string;
}

function cleanDialPhone(phone: string | null): string {
  if (!phone) return '';
  return phone.replace(/[^+\d]/g, '');
}

function whatsappHref(phone: string | null, companyName?: string, contactPerson?: string | null): string {
  let digits = (phone || '').replace(/\D/g, '');
  if (!digits) return '#';
  if (digits.length === 11 && digits.startsWith('0')) {
    digits = digits.slice(1);
  }
  const normalized = digits.length === 10 ? `91${digits}` : digits;
  const greeting = contactPerson
    ? `Hello ${contactPerson} (${companyName || ''}), following up from our team regarding your inquiry.`
    : `Hello${companyName ? ` ${companyName}` : ''}, following up from our team regarding your inquiry.`;
  return `https://wa.me/${normalized}?text=${encodeURIComponent(greeting.trim())}`;
}

function LeadContactActions({
  lead,
  myUserId,
  canOverride,
  onClaim,
  onAccept,
  onDecline,
}: {
  lead: Lead;
  myUserId?: number;
  canOverride: boolean;
  onClaim: (lead: Lead) => void;
  onAccept: (lead: Lead) => void;
  onDecline: (lead: Lead) => void;
}) {
  const dial = cleanDialPhone(lead.phone);
  const takenByOther = Boolean(lead.assigned_to && myUserId && lead.assigned_to !== myUserId);
  const isMine = Boolean(lead.assigned_to && myUserId && lead.assigned_to === myUserId);
  const isPendingMine = isMine && lead.assignment_status === 'PENDING';

  return (
    <div
      className="flex flex-wrap items-center gap-1.5"
      onClick={(e) => e.stopPropagation()}
    >
      {!lead.assigned_to && (
        <button
          type="button"
          onClick={() => onClaim(lead)}
          className="inline-flex items-center gap-1 rounded-md bg-slate-900 px-2 py-1 text-[11px] font-medium text-white hover:bg-slate-800"
        >
          <UserPlus className="h-3 w-3" /> {t('Take Lead')}
        </button>
      )}
      {takenByOther && (
        <span className="inline-flex items-center gap-1 rounded-md bg-amber-50 px-2 py-1 text-[11px] font-medium text-amber-800">
          <Lock className="h-3 w-3" /> {t('Taken by {name}', { name: lead.assigned_to_name || 'Rep' })}
          {lead.assignment_status === 'PENDING' ? ` (${t('Pending')})` : ''}
        </span>
      )}
      {isPendingMine && (
        <>
          <button
            type="button"
            onClick={() => onAccept(lead)}
            className="inline-flex items-center gap-1 rounded-md bg-emerald-600 px-2 py-1 text-[11px] font-semibold text-white hover:bg-emerald-700"
          >
            {t('Accept Lead')}
          </button>
          <button
            type="button"
            onClick={() => onDecline(lead)}
            className="inline-flex items-center gap-1 rounded-md border border-rose-200 bg-rose-50 px-2 py-1 text-[11px] font-medium text-rose-700 hover:bg-rose-100"
          >
            {t('Decline')}
          </button>
        </>
      )}
      {isMine && !isPendingMine && (
        <span className="inline-flex items-center gap-1 rounded-md bg-emerald-50 px-2 py-1 text-[11px] font-medium text-emerald-700">
          {t('My Lead')}
        </span>
      )}
      {(!takenByOther || canOverride) && (
        <>
          {dial && (
            <a
              href={`tel:${dial}`}
              onClick={() => {
                if (!lead.assigned_to) onClaim(lead);
              }}
              title={`Call ${lead.phone}`}
              className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-slate-200 bg-white text-slate-700 hover:bg-slate-100 text-[11px]"
            >
              <Phone className="w-3 h-3 text-slate-600" /> Call
            </a>
          )}
          {dial && (
            <a
              href={whatsappHref(lead.phone, lead.company_name, lead.contact_person)}
              onClick={() => {
                if (!lead.assigned_to) onClaim(lead);
              }}
              target="_blank"
              rel="noreferrer"
              title={`WhatsApp ${lead.phone}`}
              className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100 text-[11px]"
            >
              <MessageCircle className="w-3 h-3" /> WhatsApp
            </a>
          )}
          {lead.email && (
            <a
              href={`https://mail.google.com/mail/?view=cm&fs=1&to=${encodeURIComponent(lead.email)}&su=${encodeURIComponent(`Regarding ${lead.company_name}`)}`}
              onClick={() => {
                if (!lead.assigned_to) onClaim(lead);
              }}
              target="_blank"
              rel="noreferrer"
              title={`Send Gmail to ${lead.email}`}
              className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-blue-200 bg-blue-50 text-blue-700 hover:bg-blue-100 text-[11px]"
            >
              <Mail className="w-3 h-3" /> Email
            </a>
          )}
        </>
      )}
    </div>
  );
}

const PRIORITY_COLORS: Record<string, 'rose' | 'amber' | 'slate'> = {
  HIGH: 'rose',
  MEDIUM: 'amber',
  LOW: 'slate',
};

export function CrmLeadsPage() {
  const { user, tenant, hasPermission } = useAuth();
  const { toast } = useToast();
  const [view, setView] = useState<'kanban' | 'list'>('kanban');
  const [scopeFilter, setScopeFilter] = useState<'ALL' | 'MINE' | 'POOL'>('ALL');
  const [leads, setLeads] = useState<Lead[]>([]);
  const [salesReps, setSalesReps] = useState<SalesRep[]>([]);
  const [selectedLead, setSelectedLead] = useState<Lead | null>(null);
  const [activities, setActivities] = useState<Record<string, unknown>[]>([]);
  const [actForm, setActForm] = useState({
    activityType: 'CALL',
    description: '',
    nextFollowup: '',
  });

  const [createOpen, setCreateOpen] = useState(false);
  const [apiDocsOpen, setApiDocsOpen] = useState(false);
  const [form, setForm] = useState({
    companyName: '',
    contactPerson: '',
    email: '',
    phone: '',
    source: 'Website',
    estimatedValue: 0,
    priority: 'MEDIUM',
  });

  const [repOpen, setRepOpen] = useState(false);
  const [repForm, setRepForm] = useState({
    fullName: '',
    email: '',
    phone: '',
    password: Math.random().toString(36).slice(-8) + 'S1!',
    allowedStages: LEAD_STAGES.map((s) => s.key),
  });
  const [accessOpen, setAccessOpen] = useState(false);
  const [salesAccessList, setSalesAccessList] = useState<
    { user_id: number; full_name: string; email: string; role_name: string; has_crm: boolean; allowed_stages: string[] }[]
  >([]);
  const [myStages, setMyStages] = useState<string[]>(LEAD_STAGES.map((s) => s.key));
  const [funnelOpen, setFunnelOpen] = useState(false);
  const [funnelForm, setFunnelForm] = useState({
    assignedTo: '',
    status: 'NEW',
    onlyUnassigned: true,
  });

  const load = async () => {
    const [lRes, rRes, meRes] = await Promise.all([
      api.get('/crm/leads'),
      api.get('/crm/sales-reps').catch(() => ({ data: [] })),
      api.get('/crm/sales-access/me').catch(() => ({ data: { allowedStages: LEAD_STAGES.map((s) => s.key) } })),
    ]);
    setLeads(lRes.data);
    setSalesReps(rRes.data || []);
    setMyStages(meRes.data?.allowedStages || LEAD_STAGES.map((s) => s.key));
  };

  const openSalesAccess = async () => {
    setAccessOpen(true);
    try {
      const res = await api.get('/crm/sales-access');
      setSalesAccessList(res.data || []);
    } catch (err) {
      toast(errorMessage(err, t('Failed to load sales access')), 'error');
    }
  };

  useEffect(() => {
    load();
  }, []);

  const claimLead = async (lead: Lead) => {
    try {
      const res = await api.post(`/crm/leads/${lead.id}/claim`);
      setLeads((prev) =>
        prev.map((x) =>
          x.id === lead.id
            ? {
                ...x,
                assigned_to: res.data.assignedTo,
                assigned_to_name: res.data.assignedToName,
                assignment_status: 'ACCEPTED',
              }
            : x
        )
      );
      toast(t('Lead added to My Leads'), 'success');
    } catch (err) {
      toast(errorMessage(err, t('Could not claim lead')), 'error');
      load();
    }
  };

  const acceptLead = async (lead: Lead) => {
    try {
      await api.post(`/crm/leads/${lead.id}/accept`);
      setLeads((prev) =>
        prev.map((x) => (x.id === lead.id ? { ...x, assignment_status: 'ACCEPTED' } : x))
      );
      setSelectedLead((prev) =>
        prev && prev.id === lead.id ? { ...prev, assignment_status: 'ACCEPTED' } : prev
      );
      toast(t('Lead accepted'), 'success');
    } catch (err) {
      toast(errorMessage(err, t('Could not accept lead')), 'error');
      load();
    }
  };

  const declineLead = async (lead: Lead) => {
    try {
      await api.post(`/crm/leads/${lead.id}/decline`);
      setLeads((prev) =>
        prev.map((x) =>
          x.id === lead.id
            ? { ...x, assigned_to: null, assigned_to_name: null, assignment_status: 'UNASSIGNED' }
            : x
        )
      );
      if (selectedLead?.id === lead.id) setSelectedLead(null);
      toast(t('Lead declined and returned to pool'), 'success');
    } catch (err) {
      toast(errorMessage(err, t('Could not decline lead')), 'error');
      load();
    }
  };

  const assignLeadFromList = async (leadId: number, assignedTo: number | null) => {
    try {
      await api.patch(`/crm/leads/${leadId}`, { assignedTo });
      const rep = assignedTo ? salesReps.find((r) => r.user_id === assignedTo) : null;
      const nextStatus: Lead['assignment_status'] = !assignedTo
        ? 'UNASSIGNED'
        : assignedTo === user?.id
          ? 'ACCEPTED'
          : 'PENDING';
      setLeads((prev) =>
        prev.map((x) =>
          x.id === leadId
            ? {
                ...x,
                assigned_to: assignedTo,
                assigned_to_name: rep ? rep.full_name : null,
                assignment_status: nextStatus,
              }
            : x
        )
      );
      toast(assignedTo ? t('Lead assigned') : t('Lead moved to Unassigned Pool'), 'success');
    } catch (err) {
      toast(errorMessage(err, t('Could not update lead access')), 'error');
      load();
    }
  };

  const visibleLeads = leads.filter((l) => {
    if (scopeFilter === 'MINE') return l.assigned_to === user?.id;
    if (scopeFilter === 'POOL') return !l.assigned_to;
    return true;
  });

  const openDrawer = async (lead: Lead) => {
    setSelectedLead(lead);
    const res = await api.get(`/crm/leads/${lead.id}/activities`);
    setActivities(res.data);
  };

  const [deleteLeadTarget, setDeleteLeadTarget] = useState<Lead | null>(null);
  const [deletingLead, setDeletingLead] = useState(false);

  const convertToClient = async (leadId: number) => {
    await api.post(`/crm/leads/${leadId}/convert`);
    toast(t('Lead converted to Client!'), 'success');
    setSelectedLead(null);
    load();
  };

  const isOverdue = (l: Lead) =>
    l.next_followup !== null && new Date(l.next_followup).getTime() < Date.now();

  return (
    <div>
      <PageHeader
        title={t('CRM Leads')}
        subtitle={t('Track prospects across 7 stages, log follow-ups, and convert to clients')}
        actions={
          <div className="flex flex-wrap gap-2">
            <div className="flex bg-white border border-slate-200 p-0.5 rounded-lg">
              <button
                onClick={() => setView('kanban')}
                className={`p-1.5 rounded ${view === 'kanban' ? 'bg-slate-900 text-white' : 'text-slate-600'}`}
              >
                <Kanban className="w-4 h-4" />
              </button>
              <button
                onClick={() => setView('list')}
                className={`p-1.5 rounded ${view === 'list' ? 'bg-slate-900 text-white' : 'text-slate-600'}`}
              >
                <List className="w-4 h-4" />
              </button>
            </div>
            <button
              type="button"
              onClick={() => setApiDocsOpen(true)}
              className="inline-flex items-center gap-1.5 px-3 py-2 border border-slate-200 bg-white text-slate-800 rounded-lg text-xs font-medium hover:bg-slate-50"
            >
              <Globe className="w-4 h-4" /> {t('Website Form API')}
            </button>
            <ExportButtons
              name="crm-leads"
              rows={() =>
                leads.map((l) => ({
                Company: l.company_name,
                Contact: l.contact_person || '',
                Phone: l.phone || '',
                Stage: l.status,
                Priority: l.priority,
                Value: l.estimated_value,
                Source: l.source || '',
              }))
              }
            />
            {hasPermission('users.manage') && (
              <button
                onClick={() => {
                  setRepForm({
                    fullName: '',
                    email: '',
                    phone: '',
                    password: Math.random().toString(36).slice(-8) + 'S1!',
                    allowedStages: LEAD_STAGES.map((s) => s.key),
                  });
                  setRepOpen(true);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-2 border border-slate-200 bg-white text-slate-800 rounded-lg text-xs font-medium hover:bg-slate-50"
              >
                <UserPlus className="w-4 h-4" /> {t('Add Sales Rep')}
              </button>
            )}
            {hasPermission('crm.manage') && tenant?.dataScope === 'ALL' && (
              <>
                <button
                  onClick={openSalesAccess}
                  className="inline-flex items-center gap-1.5 px-3 py-2 border border-slate-200 bg-white text-slate-800 rounded-lg text-xs font-medium hover:bg-slate-50"
                >
                  <UserCheck className="w-4 h-4" /> {t('Sales Access')}
                </button>
                <button
                  onClick={() => setFunnelOpen(true)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 border border-slate-200 bg-white text-slate-800 rounded-lg text-xs font-medium hover:bg-slate-50"
                >
                  <Send className="w-4 h-4" /> {t('Send Funnel')}
                </button>
              </>
            )}
            <button
              onClick={() => setCreateOpen(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-slate-900 text-white rounded-lg text-xs font-medium"
            >
              <Plus className="w-4 h-4" /> {t('New Lead')}
            </button>
          </div>
        }
      />

      <div className="mb-4 flex flex-wrap items-center gap-1.5">
        {(
          [
            ['ALL', t('All Leads')],
            ['MINE', t('My Leads')],
            ['POOL', t('Available Pool')],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => setScopeFilter(key)}
            className={`rounded-full px-3 py-1 text-xs font-medium transition-colors ${
              scopeFilter === key
                ? 'bg-slate-900 text-white'
                : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {view === 'kanban' ? (
        <Board
          stages={LEAD_STAGES.filter((s) => myStages.includes(s.key))}
          items={visibleLeads}
          setItems={setLeads}
          stageField="status"
          save={(id, status) => api.patch(`/crm/leads/${id}`, { status })}
          total={(list) =>
            formatCurrencyINR(list.reduce((sum, l) => sum + Number(l.estimated_value), 0))
          }
          canMove={hasPermission('crm.manage')}
          title={(l) => l.company_name}
          onOpen={openDrawer}
        >
          {(l) => (
            <>
              <p className="text-slate-500">{l.contact_person || t('No contact')}</p>
              <div className="mt-2 flex flex-wrap items-center gap-1.5">
                <span className="mr-auto font-medium">{formatCurrencyINR(l.estimated_value)}</span>
                {isOverdue(l) && <Badge variant="rose">{t('Overdue')}</Badge>}
                <Badge variant={PRIORITY_COLORS[l.priority]}>{l.priority}</Badge>
              </div>
              <div className="mt-2 pt-2 border-t border-slate-100 space-y-2">
                {tenant?.dataScope === 'ALL' && (
                  <div onClick={(e) => e.stopPropagation()}>
                    <select
                      aria-label={t('Assign lead access')}
                      value={l.assigned_to ? String(l.assigned_to) : ''}
                      onChange={(e) =>
                        assignLeadFromList(l.id, e.target.value ? Number(e.target.value) : null)
                      }
                      className="w-full rounded-md border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] text-slate-800 focus:border-slate-400 focus:bg-white focus:outline-none"
                    >
                      <option value="">{t('Unassigned (Pool)')}</option>
                      {salesReps.map((rep) => (
                        <option key={rep.user_id} value={String(rep.user_id)}>
                          {rep.full_name}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
                <LeadContactActions
                  lead={l}
                  myUserId={user?.id}
                  canOverride={tenant?.dataScope === 'ALL'}
                  onClaim={claimLead}
                  onAccept={acceptLead}
                  onDecline={declineLead}
                />
              </div>
            </>
          )}
        </Board>
      ) : (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-500 uppercase text-2xs">
                  <th className="px-4 py-3">{t('Company')}</th>
                  <th className="px-4 py-3">{t('Stage')}</th>
                  <th className="px-4 py-3">{t('Value')}</th>
                  <th className="px-4 py-3">{t('Priority')}</th>
                  <th className="px-4 py-3">{t('Lead Access')}</th>
                  <th className="px-4 py-3">{t('Follow-up')}</th>
                  <th className="px-4 py-3">Contact Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {visibleLeads.map((l) => (
                  <tr
                    key={String(l.id)}
                    onClick={() => openDrawer(l)}
                    className="hover:bg-slate-50 cursor-pointer"
                  >
                    <td className="px-4 py-3">
                      <p className="font-medium text-slate-900">{String(l.company_name)}</p>
                      <p className="text-slate-500">{String(l.contact_person || '')}</p>
                    </td>
                    <td className="px-4 py-3">
                      <Badge variant="blue">{String(l.status)}</Badge>
                    </td>
                    <td className="px-4 py-3 font-medium">{formatCurrencyINR(Number(l.estimated_value))}</td>
                    <td className="px-4 py-3">{tCode(l.priority)}</td>
                    <td className="px-4 py-3" onClick={(e) => e.stopPropagation()}>
                      {tenant?.dataScope === 'ALL' ? (
                        <select
                          aria-label={t('Assign lead access')}
                          value={l.assigned_to ? String(l.assigned_to) : ''}
                          onChange={(e) =>
                            assignLeadFromList(l.id, e.target.value ? Number(e.target.value) : null)
                          }
                          className="rounded-md border border-slate-200 bg-white px-2 py-1 text-xs text-slate-800 focus:border-slate-400 focus:outline-none"
                        >
                          <option value="">{t('Unassigned (Pool)')}</option>
                          {salesReps.map((rep) => (
                            <option key={rep.user_id} value={String(rep.user_id)}>
                              {rep.full_name}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <span className="text-slate-600">
                          {l.assigned_to_name || t('Unassigned')}
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      {l.next_followup
                        ? formatInTimezone(String(l.next_followup), tenant?.timezone)
                        : '—'}
                    </td>
                    <td className="px-4 py-3">
                      <LeadContactActions
                        lead={l}
                        myUserId={user?.id}
                        canOverride={tenant?.dataScope === 'ALL'}
                        onClaim={claimLead}
                        onAccept={acceptLead}
                        onDecline={declineLead}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      <Drawer
        open={Boolean(selectedLead)}
        onClose={() => setSelectedLead(null)}
        title={String(selectedLead?.company_name || 'Lead Details')}
      >
        {selectedLead && (
          <div className="space-y-5 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-200">
              <div>
                <p className="text-slate-500">
                  {String(selectedLead.contact_person || '—')} • {String(selectedLead.phone || '—')}
                </p>
                <p className="font-semibold text-sm mt-0.5">
                  {formatCurrencyINR(Number(selectedLead.estimated_value))}
                </p>
                <div className="mt-2">
                  <LeadContactActions
                    lead={selectedLead}
                    myUserId={user?.id}
                    canOverride={tenant?.dataScope === 'ALL'}
                    onClaim={claimLead}
                    onAccept={acceptLead}
                    onDecline={declineLead}
                  />
                </div>
              </div>
              {!selectedLead.is_converted && (
                <button
                  onClick={() => convertToClient(Number(selectedLead.id))}
                  className="inline-flex items-center gap-1.5 px-3 py-2 bg-emerald-600 text-white rounded-lg font-medium hover:bg-emerald-700"
                >
                  <UserCheck className="w-4 h-4" /> {t('Convert to Client')}
                </button>
              )}
              <button
                type="button"
                onClick={() => setDeleteLeadTarget(selectedLead)}
                className="inline-flex items-center gap-1.5 px-3 py-2 border border-rose-200 bg-rose-50 text-rose-600 rounded-lg font-medium hover:bg-rose-100"
              >
                {t('Delete Lead')}
              </button>
            </div>

            <form
              onSubmit={async (e) => {
                e.preventDefault();
                await api.post(`/crm/leads/${selectedLead.id}/activities`, {
                  ...actForm,
                  nextFollowup: actForm.nextFollowup || null,
                });
                toast(t('Activity logged'), 'success');
                setActForm({ activityType: 'CALL', description: '', nextFollowup: '' });
                openDrawer(selectedLead);
              }}
              className="space-y-2.5 bg-slate-50 p-3.5 rounded-xl border border-slate-200"
            >
              <p className="font-semibold text-slate-800">{t('Log Activity')}</p>
              <div className="grid grid-cols-2 gap-2">
                <select
                  value={actForm.activityType}
                  onChange={(e) => setActForm({ ...actForm, activityType: e.target.value })}
                  className="border border-slate-200 rounded-lg px-2 py-1.5 bg-white"
                >
                  <option value="CALL">{tCode('CALL')}</option>
                  <option value="EMAIL">{tCode('EMAIL')}</option>
                  <option value="WHATSAPP">{tCode('WHATSAPP')}</option>
                  <option value="MEETING">{tCode('MEETING')}</option>
                  <option value="FOLLOW_UP">{tCode('FOLLOW_UP')}</option>
                  <option value="NOTE">{tCode('NOTE')}</option>
                </select>
                <input
                  type="datetime-local"
                  value={actForm.nextFollowup}
                  onChange={(e) => setActForm({ ...actForm, nextFollowup: e.target.value })}
                  className="border border-slate-200 rounded-lg px-2 py-1.5 bg-white"
                />
              </div>
              <textarea
                required
                value={actForm.description}
                onChange={(e) => setActForm({ ...actForm, description: e.target.value })}
                placeholder={t('Notes from call or meeting...')}
                className="w-full border border-slate-200 rounded-lg px-3 py-2 bg-white"
              />
              <button type="submit" className="px-3 py-1.5 bg-slate-900 text-white rounded-lg font-medium">
                {t('Save Activity')}
              </button>
            </form>

            <div className="space-y-2.5">
              <p className="font-semibold text-slate-800">{t('Activity Timeline')}</p>
              {activities.map((a) => (
                <div key={String(a.id)} className="p-3 border border-slate-200 rounded-lg">
                  <div className="flex justify-between">
                    <Badge variant="indigo">{String(a.activity_type)}</Badge>
                    <span className="text-slate-400">
                      {formatInTimezone(String(a.activity_date), tenant?.timezone)}
                    </span>
                  </div>
                  <p className="mt-1.5 text-slate-700">{String(a.description)}</p>
                </div>
              ))}
            </div>
          </div>
        )}
      </Drawer>

      <Modal open={createOpen} onClose={() => setCreateOpen(false)} title={t('Create New Lead')}>
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            await api.post('/crm/leads', form);
            toast(t('Lead created'), 'success');
            setCreateOpen(false);
            load();
          }}
          className="space-y-3 text-xs"
        >
          <input
            required
            value={form.companyName}
            onChange={(e) => setForm({ ...form, companyName: e.target.value })}
            placeholder={t('Company Name')}
            className="w-full border border-slate-200 rounded-lg px-3 py-2"
          />
          <div className="grid grid-cols-2 gap-3">
            <input
              value={form.contactPerson}
              onChange={(e) => setForm({ ...form, contactPerson: e.target.value })}
              placeholder={t('Contact Person')}
              className="border border-slate-200 rounded-lg px-3 py-2"
            />
            <input
              value={form.phone}
              onChange={(e) => setForm({ ...form, phone: e.target.value })}
              placeholder={t('Phone')}
              className="border border-slate-200 rounded-lg px-3 py-2"
            />
          </div>
          <input
            type="email"
            value={form.email}
            onChange={(e) => setForm({ ...form, email: e.target.value })}
            placeholder="Email"
            className="w-full border border-slate-200 rounded-lg px-3 py-2"
          />
          <div className="grid grid-cols-2 gap-3">
            <input
              type="number"
              value={form.estimatedValue}
              onChange={(e) => setForm({ ...form, estimatedValue: Number(e.target.value) })}
              placeholder={t('Estimated Value (INR)')}
              className="border border-slate-200 rounded-lg px-3 py-2"
            />
            <select
              value={form.priority}
              onChange={(e) => setForm({ ...form, priority: e.target.value })}
              className="border border-slate-200 rounded-lg px-3 py-2"
            >
              <option value="LOW">{t('LOW')}</option>
              <option value="MEDIUM">{tCode('MEDIUM')}</option>
              <option value="HIGH">{tCode('HIGH')}</option>
            </select>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setCreateOpen(false)} className="px-3 py-2 border border-slate-200 rounded-lg">
              {t('Cancel')}
            </button>
            <button type="submit" className="px-4 py-2 bg-slate-900 text-white rounded-lg font-medium">
              {t('Create Lead')}
            </button>
          </div>
        </form>
      </Modal>

      <Modal open={repOpen} onClose={() => setRepOpen(false)} title={t('Add Sales Employee Login')}>
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            try {
              const mRes = await api.post('/core/memberships', {
                fullName: repForm.fullName.trim(),
                email: repForm.email.trim(),
                phone: repForm.phone.trim() || undefined,
                password: repForm.password,
                permissions: ['crm.view', 'crm.manage', 'chat.use'],
                dataScope: 'TEAM',
              });
              await api.put(`/crm/sales-access/${mRes.data.userId}`, {
                allowedStages: repForm.allowedStages,
              });
              toast(t('Sales employee login created'), 'success');
              setRepOpen(false);
              load();
            } catch (err) {
              toast(errorMessage(err, t('Failed to add sales employee')), 'error');
            }
          }}
          className="space-y-3 text-xs"
        >
          <p className="text-slate-500">
            {t('Select which sales funnel stages this employee can view, claim, and update.')}
          </p>
          <div className="grid grid-cols-2 gap-2.5">
            <input
              required
              value={repForm.fullName}
              onChange={(e) => setRepForm({ ...repForm, fullName: e.target.value })}
              placeholder={t('Sales Rep Name')}
              className="w-full rounded-lg border border-slate-200 px-3 py-2"
            />
            <input
              value={repForm.phone}
              onChange={(e) => setRepForm({ ...repForm, phone: e.target.value })}
              placeholder={t('Contact Phone (Username)')}
              className="w-full rounded-lg border border-slate-200 px-3 py-2"
            />
          </div>
          <div className="grid grid-cols-2 gap-2.5">
            <input
              type="email"
              required
              value={repForm.email}
              onChange={(e) => setRepForm({ ...repForm, email: e.target.value })}
              placeholder={t('Work Email')}
              className="w-full rounded-lg border border-slate-200 px-3 py-2"
            />
            <input
              required
              minLength={8}
              value={repForm.password}
              onChange={(e) => setRepForm({ ...repForm, password: e.target.value })}
              placeholder={t('Password')}
              className="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono"
            />
          </div>
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
            <p className="mb-2 font-semibold text-slate-800">{t('Allowed Sales Funnel Stages')}</p>
            <div className="grid grid-cols-2 gap-1.5">
              {LEAD_STAGES.map((st) => {
                const checked = repForm.allowedStages.includes(st.key);
                return (
                  <label key={st.key} className="flex items-center gap-1.5 text-slate-700">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() =>
                        setRepForm((prev) => ({
                          ...prev,
                          allowedStages: checked
                            ? prev.allowedStages.filter((k) => k !== st.key)
                            : [...prev.allowedStages, st.key],
                        }))
                      }
                    />
                    {st.label}
                  </label>
                );
              })}
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setRepOpen(false)} className="rounded-lg border border-slate-200 px-3 py-2">
              {t('Cancel')}
            </button>
            <button type="submit" className="rounded-lg bg-slate-900 px-4 py-2 font-medium text-white">
              {t('Create Sales Login')}
            </button>
          </div>
        </form>
      </Modal>

      <Modal open={accessOpen} onClose={() => setAccessOpen(false)} title={t('Sales Employees & Funnel Access')}>
        <div className="max-h-[70vh] space-y-3 overflow-y-auto text-xs">
          {salesAccessList.map((emp) => (
            <div key={emp.user_id} className="rounded-xl border border-slate-200 p-3 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="font-semibold text-slate-900">{emp.full_name}</p>
                  <p className="text-[11px] text-slate-500">
                    {emp.email} · {emp.role_name}
                  </p>
                </div>
                {!emp.has_crm && hasPermission('users.manage') && (
                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        await api.post('/core/memberships', {
                          fullName: emp.full_name,
                          email: emp.email,
                          permissions: ['attendance.punch', 'attendance.view', 'leave.apply', 'chat.use', 'crm.view', 'crm.manage'],
                          dataScope: 'TEAM',
                        });
                        toast(t('Sales access granted'), 'success');
                        openSalesAccess();
                        load();
                      } catch (err) {
                        toast(errorMessage(err, t('Failed to grant sales access')), 'error');
                      }
                    }}
                    className="rounded-lg bg-slate-900 px-2.5 py-1 text-[11px] font-medium text-white"
                  >
                    {t('Grant Sales Access')}
                  </button>
                )}
              </div>

              <div className="grid grid-cols-2 gap-1.5 border-t border-slate-100 pt-2">
                {LEAD_STAGES.map((st) => {
                  const stages = Array.isArray(emp.allowed_stages) ? emp.allowed_stages : [];
                  const checked = stages.includes(st.key);
                  return (
                    <label key={st.key} className="flex items-center gap-1.5 text-slate-700">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() =>
                          setSalesAccessList((prev) =>
                            prev.map((x) =>
                              x.user_id === emp.user_id
                                ? {
                                    ...x,
                                    allowed_stages: checked
                                      ? (x.allowed_stages || []).filter((k) => k !== st.key)
                                      : [...(x.allowed_stages || []), st.key],
                                  }
                                : x
                            )
                          )
                        }
                      />
                      {st.label}
                    </label>
                  );
                })}
              </div>

              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      await api.put(`/crm/sales-access/${emp.user_id}`, {
                        allowedStages: emp.allowed_stages,
                      });
                      toast(t('Funnel access saved'), 'success');
                    } catch (err) {
                      toast(errorMessage(err, t('Failed to save funnel access')), 'error');
                    }
                  }}
                  className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-1 font-medium text-slate-800 hover:bg-slate-100"
                >
                  {t('Save Access')}
                </button>
              </div>
            </div>
          ))}
        </div>
      </Modal>

      <Modal open={funnelOpen} onClose={() => setFunnelOpen(false)} title={t('Send Sales Funnel to Sales Rep')}>
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            try {
              const res = await api.post('/crm/leads/assign-funnel', {
                assignedTo: Number(funnelForm.assignedTo),
                status: funnelForm.status || undefined,
                onlyUnassigned: funnelForm.onlyUnassigned,
              });
              toast(t('Sent {n} lead(s) to sales rep', { n: String(res.data.updated) }), 'success');
              setFunnelOpen(false);
              load();
            } catch (err) {
              toast(errorMessage(err, t('Failed to assign funnel')), 'error');
            }
          }}
          className="space-y-3 text-xs"
        >
          <div>
            <label className="mb-1 block font-medium text-slate-700">{t('Sales Employee')}</label>
            <select
              required
              value={funnelForm.assignedTo}
              onChange={(e) => setFunnelForm({ ...funnelForm, assignedTo: e.target.value })}
              className="w-full rounded-lg border border-slate-200 px-3 py-2"
            >
              <option value="">{t('Select sales rep...')}</option>
              {salesReps.map((r) => (
                <option key={r.user_id} value={r.user_id}>
                  {r.full_name} ({r.role_name})
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="mb-1 block font-medium text-slate-700">{t('Funnel Stage')}</label>
            <select
              value={funnelForm.status}
              onChange={(e) => setFunnelForm({ ...funnelForm, status: e.target.value })}
              className="w-full rounded-lg border border-slate-200 px-3 py-2"
            >
              <option value="">{t('All Stages')}</option>
              {LEAD_STAGES.map((s) => (
                <option key={s.key} value={s.key}>
                  {s.label}
                </option>
              ))}
            </select>
          </div>
          <label className="flex items-center gap-2 text-slate-700">
            <input
              type="checkbox"
              checked={funnelForm.onlyUnassigned}
              onChange={(e) => setFunnelForm({ ...funnelForm, onlyUnassigned: e.target.checked })}
            />
            {t('Only send unassigned leads (do not reassign taken leads)')}
          </label>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setFunnelOpen(false)} className="rounded-lg border border-slate-200 px-3 py-2">
              {t('Cancel')}
            </button>
            <button type="submit" className="rounded-lg bg-slate-900 px-4 py-2 font-medium text-white">
              {t('Send Funnel Leads')}
            </button>
          </div>
        </form>
      </Modal>

      <Modal open={apiDocsOpen} onClose={() => setApiDocsOpen(false)} title={t('Website Form → Sales Funnel API')}>
        <div className="space-y-3 text-xs">
          <p className="text-slate-600">
            {t('Connect any website contact form, landing page, or ad webhook directly to your CRM Leads funnel:')}
          </p>
          <div className="rounded-lg bg-slate-900 text-slate-100 p-3 font-mono text-[11px] overflow-x-auto">
            <div>POST {(api.defaults.baseURL || (import.meta.env.VITE_API_URL ? String(import.meta.env.VITE_API_URL).replace(/\/$/, '') + '/api' : `${window.location.origin}/api`)).replace(/\/$/, '')}/crm/public/leads/{tenant?.tenantSlug || `PTS-${tenant?.tenantId}`}</div>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="font-semibold text-slate-800">{t('Sample JSON Body:')}</p>
            <button
              type="button"
              onClick={async () => {
                try {
                  const code = tenant?.tenantSlug || `PTS-${tenant?.tenantId}`;
                  const res = await api.post(`/crm/public/leads/${code}`, {
                    fullName: 'Website Test Lead',
                    email: 'testlead@example.com',
                    phone: '+91 9876543210',
                    companyName: 'Test Website Corp',
                    source: 'WEBSITE_FORM',
                    requirement: 'Testing live website form to CRM pipeline webhook',
                    estimatedValue: 25000,
                    createDeal: true,
                  });
                  toast(`Test Lead #${res.data.leadId}${res.data.dealId ? ` & Deal #${res.data.dealId}` : ''} created!`, 'success');
                  load();
                } catch (err) {
                  toast(errorMessage(err, 'Test webhook failed'), 'error');
                }
              }}
              className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-black"
            >
              {t('Send Test Lead to Pipeline')}
            </button>
          </div>
          <pre className="rounded-lg border border-slate-200 bg-slate-50 p-3 font-mono text-[11px] overflow-x-auto">{`{
  "fullName": "Amit Verma",
  "email": "amit@company.in",
  "phone": "+91 9876543210",
  "companyName": "Verma Enterprises",
  "source": "WEBSITE_FORM",
  "requirement": "Need CRM + HRMS for 25 staff",
  "estimatedValue": 50000
}`}</pre>
          <p className="text-[11px] text-slate-500">
            {t('Tip: Enable "Checked-In Sales Rep Lead Auto-Assignment" in Automation Center to auto-assign incoming website leads round-robin to active staff.')}
          </p>
        </div>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteLeadTarget)}
        title={t('Move Lead to Recycle Bin?')}
        message={t('"{name}" will be moved to the 7-Day Recycle Bin and can be restored within 7 days.', {
          name: deleteLeadTarget?.company_name || deleteLeadTarget?.contact_person || '',
        })}
        busy={deletingLead}
        onCancel={() => setDeleteLeadTarget(null)}
        onConfirm={async () => {
          if (!deleteLeadTarget) return;
          setDeletingLead(true);
          try {
            await api.post('/recycle-bin/soft-delete', {
              entityType: 'lead',
              entityId: Number(deleteLeadTarget.id),
            });
            toast(t('Lead moved to 7-Day Recycle Bin'), 'success');
            setDeleteLeadTarget(null);
            setSelectedLead(null);
            load();
          } catch (err) {
            toast(errorMessage(err, t('Could not delete lead')), 'error');
          } finally {
            setDeletingLead(false);
          }
        }}
      />
    </div>
  );
}
