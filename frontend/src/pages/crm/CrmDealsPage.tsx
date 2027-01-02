import React, { useEffect, useState } from 'react';
import { api } from '../../lib/api';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { Board } from '../../components/Board';
import { Badge, Card, Modal, PageHeader } from '../../components/ui';
import { FunnelChart } from '../../components/charts';
import { DEAL_STAGES } from '../../lib/crm';
import { formatCurrencyINR, formatDay } from '../../lib/format';
import { Plus } from 'lucide-react';
import { t } from '../../lib/i18n';

interface Deal {
  id: number;
  deal_title: string;
  client_name: string | null;
  deal_value: string;
  probability: number;
  stage: string;
  expected_close_date: string | null;
}

export function CrmDealsPage() {
  const { toast } = useToast();
  const { hasPermission } = useAuth();
  const [deals, setDeals] = useState<Deal[]>([]);
  const [clients, setClients] = useState<Record<string, unknown>[]>([]);
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({
    dealTitle: '',
    clientId: '',
    dealValue: 0,
    probability: 25,
    expectedCloseDate: '',
  });

  const load = async () => {
    const [d, c] = await Promise.all([api.get('/crm/deals'), api.get('/crm/clients')]);
    setDeals(d.data);
    setClients(c.data);
  };

  useEffect(() => {
    load();
  }, []);

  const weightedTotal = deals
    .filter((d) => d.stage !== 'LOST')
    .reduce((acc, d) => acc + (Number(d.deal_value) * Number(d.probability)) / 100, 0);

  const funnelStages = DEAL_STAGES.map((stage) => {
    const inStage = deals.filter((d) => d.stage === stage.key);
    const worth = inStage.reduce((sum, d) => sum + Number(d.deal_value), 0);
    return { ...stage, value: inStage.length, note: formatCurrencyINR(worth) };
  });

  return (
    <div>
      <PageHeader
        title={t('Deals & Pipeline Forecasting')}
        subtitle={t('Expected value of open deals: {amount}', {
          amount: formatCurrencyINR(weightedTotal),
        })}
        actions={
          <button
            onClick={() => setOpen(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-slate-900 text-white rounded-lg text-xs font-medium"
          >
            <Plus className="w-4 h-4" /> {t('New Deal')}
          </button>
        }
      />

      <Card className="mb-4 p-4">
        <div className="mb-2 flex items-center justify-between">
          <h3 className="text-xs font-semibold text-slate-900">{t('Sales Funnel (Deals by Stage)')}</h3>
          {!deals.length && (
            <span className="text-[11px] text-slate-400">
              {t('No deals yet — add your first deal to populate stage counts.')}
            </span>
          )}
        </div>
        <FunnelChart title={t('Sales funnel: deals by stage')} stages={funnelStages} />
      </Card>

      <Board
        stages={DEAL_STAGES}
        items={deals}
        setItems={setDeals}
        stageField="stage"
        save={(id, stage) => api.patch(`/crm/deals/${id}`, { stage })}
        total={(list) => formatCurrencyINR(list.reduce((sum, d) => sum + Number(d.deal_value), 0))}
        canMove={hasPermission('crm.manage')}
        title={(d) => d.deal_title}
      >
        {(d) => (
          <>
            <p className="text-slate-500">{d.client_name || t('No client')}</p>
            <div className="mt-2 flex flex-wrap items-center gap-1.5">
              <span className="mr-auto font-medium">{formatCurrencyINR(d.deal_value)}</span>
              {d.expected_close_date && (
                <span className="text-slate-500">{formatDay(d.expected_close_date.slice(0, 10))}</span>
              )}
              <Badge variant="slate">{d.probability}%</Badge>
            </div>
          </>
        )}
      </Board>

      <Modal open={open} onClose={() => setOpen(false)} title={t('Create Deal')}>
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            await api.post('/crm/deals', {
              ...form,
              clientId: form.clientId ? Number(form.clientId) : null,
              expectedCloseDate: form.expectedCloseDate || null,
            });
            toast(t('Deal created'), 'success');
            setOpen(false);
            load();
          }}
          className="space-y-3 text-xs"
        >
          <input
            required
            value={form.dealTitle}
            onChange={(e) => setForm({ ...form, dealTitle: e.target.value })}
            placeholder={t('Deal Title')}
            className="w-full border border-slate-200 rounded-lg px-3 py-2"
          />
          <select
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
          <div className="grid grid-cols-3 gap-2">
            <input
              type="number"
              value={form.dealValue}
              onChange={(e) => setForm({ ...form, dealValue: Number(e.target.value) })}
              placeholder={t('Value')}
              className="border border-slate-200 rounded-lg px-2 py-2"
            />
            <input
              type="number"
              min={0}
              max={100}
              value={form.probability}
              onChange={(e) => setForm({ ...form, probability: Number(e.target.value) })}
              placeholder={t('Prob %')}
              className="border border-slate-200 rounded-lg px-2 py-2"
            />
            <input
              type="date"
              value={form.expectedCloseDate}
              onChange={(e) => setForm({ ...form, expectedCloseDate: e.target.value })}
              className="border border-slate-200 rounded-lg px-2 py-2"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setOpen(false)} className="px-3 py-2 border border-slate-200 rounded-lg">
              {t('Cancel')}
            </button>
            <button type="submit" className="px-4 py-2 bg-slate-900 text-white rounded-lg font-medium">
              {t('Save Deal')}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
