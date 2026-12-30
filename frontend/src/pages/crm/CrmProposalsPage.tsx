import React, { useEffect, useState } from 'react';
import { api } from '../../lib/api';
import { useToast } from '../../context/ToastContext';
import { Badge, Card, Modal, PageHeader } from '../../components/ui';
import { formatCurrencyINR } from '../../lib/format';
import { Plus, Printer } from 'lucide-react';
import { t, tCode } from '../../lib/i18n';

export function CrmProposalsPage() {
  const { toast } = useToast();
  const [tab, setTab] = useState<'proposals' | 'services'>('proposals');
  const [proposals, setProposals] = useState<Record<string, unknown>[]>([]);
  const [services, setServices] = useState<Record<string, unknown>[]>([]);
  const [deals, setDeals] = useState<Record<string, unknown>[]>([]);
  const [clients, setClients] = useState<Record<string, unknown>[]>([]);
  const [printProposal, setPrintProposal] = useState<Record<string, unknown> | null>(null);

  const [svcOpen, setSvcOpen] = useState(false);
  const [svcForm, setSvcForm] = useState({
    serviceName: '',
    category: '',
    basePrice: 0,
    billingType: 'ONE_TIME',
  });

  const [propOpen, setPropOpen] = useState(false);
  const [propForm, setPropForm] = useState({
    dealId: '',
    clientId: '',
    proposalNumber: `PROP-${Date.now().toString().slice(-5)}`,
    title: '',
    taxAmount: 0,
    discountAmount: 0,
    items: [{ serviceName: '', quantity: 1, unitPrice: 0 }],
  });

  const load = async () => {
    const [p, s, d, c] = await Promise.all([
      api.get('/crm/proposals'),
      api.get('/crm/services'),
      api.get('/crm/deals'),
      api.get('/crm/clients'),
    ]);
    setProposals(p.data);
    setServices(s.data);
    setDeals(d.data);
    setClients(c.data);
  };

  useEffect(() => {
    load();
  }, []);

  const subtotal = propForm.items.reduce((acc, it) => acc + it.quantity * it.unitPrice, 0);
  const finalTotal = Math.max(0, subtotal + propForm.taxAmount - propForm.discountAmount);

  if (printProposal) {
    const items = (printProposal.items as Record<string, unknown>[]) || [];
    return (
      <div className="bg-white p-8 max-w-3xl mx-auto border border-slate-200 rounded-xl">
        <div className="flex justify-between items-start mb-6">
          <div>
            <h1 className="text-2xl font-bold text-slate-900">PROPOSAL</h1>
            <p className="text-xs text-slate-500">#{String(printProposal.proposal_number)}</p>
          </div>
          <div className="flex gap-2 no-print">
            <button
              onClick={() => window.print()}
              className="px-3 py-1.5 bg-slate-900 text-white rounded-lg text-xs"
            >
              Print / Save PDF
            </button>
            <button
              onClick={() => setPrintProposal(null)}
              className="px-3 py-1.5 border border-slate-200 rounded-lg text-xs"
            >
              Back
            </button>
          </div>
        </div>
        <div className="mb-6 text-xs">
          <p className="font-semibold text-slate-900">{String(printProposal.title)}</p>
          <p className="text-slate-600">Client: {String(printProposal.client_name)}</p>
        </div>
        <table className="w-full text-left text-xs border-collapse mb-6">
          <thead>
            <tr className="border-b border-slate-300 text-slate-500">
              <th className="py-2">Service</th>
              <th className="py-2 text-right">Qty</th>
              <th className="py-2 text-right">Unit Price</th>
              <th className="py-2 text-right">Total</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {items.map((it) => (
              <tr key={String(it.id)}>
                <td className="py-2 font-medium">{String(it.service_name)}</td>
                <td className="py-2 text-right">{String(it.quantity)}</td>
                <td className="py-2 text-right">{formatCurrencyINR(Number(it.unit_price))}</td>
                <td className="py-2 text-right">{formatCurrencyINR(Number(it.total_price))}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="ml-auto w-64 text-xs space-y-1">
          <div className="flex justify-between">
            <span>Subtotal</span>
            <span>{formatCurrencyINR(Number(printProposal.total_amount))}</span>
          </div>
          <div className="flex justify-between">
            <span>Tax (GST)</span>
            <span>{formatCurrencyINR(Number(printProposal.tax_amount))}</span>
          </div>
          <div className="flex justify-between">
            <span>Discount</span>
            <span>-{formatCurrencyINR(Number(printProposal.discount_amount))}</span>
          </div>
          <div className="flex justify-between font-bold text-sm pt-2 border-t border-slate-200">
            <span>Final Amount</span>
            <span>{formatCurrencyINR(Number(printProposal.final_amount))}</span>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div>
      <PageHeader
        title={t('Services & Proposals')}
        subtitle={t('Manage service catalog and build itemized client proposals')}
        actions={
          <div className="flex gap-2">
            <button
              onClick={() => setSvcOpen(true)}
              className="px-3 py-2 border border-slate-200 bg-white rounded-lg text-xs font-medium"
            >
              {t('+ Add Service')}
            </button>
            <button
              onClick={() => setPropOpen(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-slate-900 text-white rounded-lg text-xs font-medium"
            >
              <Plus className="w-4 h-4" /> {t('New Proposal')}
            </button>
          </div>
        }
      />

      <div className="flex gap-1 bg-white border border-slate-200 p-1 rounded-lg w-fit mb-4">
        <button
          onClick={() => setTab('proposals')}
          className={`px-3 py-1.5 rounded-md text-xs font-medium ${
            tab === 'proposals' ? 'bg-slate-900 text-white' : 'text-slate-600'
          }`}
        >
          {t('Proposals')} ({proposals.length})
        </button>
        <button
          onClick={() => setTab('services')}
          className={`px-3 py-1.5 rounded-md text-xs font-medium ${
            tab === 'services' ? 'bg-slate-900 text-white' : 'text-slate-600'
          }`}
        >
          {t('Services Catalog')} ({services.length})
        </button>
      </div>

      {tab === 'proposals' ? (
        <Card className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-slate-500 uppercase text-2xs">
                <th className="px-4 py-3">{t('Proposal #')}</th>
                <th className="px-4 py-3">{t('Title & Client')}</th>
                <th className="px-4 py-3">{t('Final Amount')}</th>
                <th className="px-4 py-3">{t('Status')}</th>
                <th className="px-4 py-3 text-right">{t('PDF')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {proposals.map((p) => (
                <tr key={String(p.id)}>
                  <td className="px-4 py-3 font-mono">{String(p.proposal_number)}</td>
                  <td className="px-4 py-3">
                    <p className="font-medium text-slate-900">{String(p.title)}</p>
                    <p className="text-slate-500">{String(p.client_name)}</p>
                  </td>
                  <td className="px-4 py-3 font-semibold">{formatCurrencyINR(Number(p.final_amount))}</td>
                  <td className="px-4 py-3">
                    <Badge variant="blue">{String(p.status)}</Badge>
                  </td>
                  <td className="px-4 py-3 text-right">
                    <button
                      onClick={() => setPrintProposal(p)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 border border-slate-200 rounded-md hover:bg-slate-50"
                    >
                      <Printer className="w-3.5 h-3.5" /> {t('Print PDF')}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      ) : (
        <Card className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-slate-500 uppercase text-2xs">
                <th className="px-4 py-3">{t('Service')}</th>
                <th className="px-4 py-3">{t('Category')}</th>
                <th className="px-4 py-3">{t('Billing')}</th>
                <th className="px-4 py-3">{t('Base Price')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {services.map((s) => (
                <tr key={String(s.id)}>
                  <td className="px-4 py-3 font-medium">{String(s.service_name)}</td>
                  <td className="px-4 py-3 text-slate-500">{String(s.category || '—')}</td>
                  <td className="px-4 py-3">
                    <Badge>{String(s.billing_type)}</Badge>
                  </td>
                  <td className="px-4 py-3 font-medium">{formatCurrencyINR(Number(s.base_price))}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}

      <Modal open={svcOpen} onClose={() => setSvcOpen(false)} title={t('Add Service')}>
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            await api.post('/crm/services', svcForm);
            toast(t('Service added'), 'success');
            setSvcOpen(false);
            load();
          }}
          className="space-y-3 text-xs"
        >
          <input
            required
            value={svcForm.serviceName}
            onChange={(e) => setSvcForm({ ...svcForm, serviceName: e.target.value })}
            placeholder={t('Service Name')}
            className="w-full border border-slate-200 rounded-lg px-3 py-2"
          />
          <div className="grid grid-cols-2 gap-3">
            <input
              type="number"
              value={svcForm.basePrice}
              onChange={(e) => setSvcForm({ ...svcForm, basePrice: Number(e.target.value) })}
              placeholder={t('Base Price')}
              className="border border-slate-200 rounded-lg px-3 py-2"
            />
            <select
              value={svcForm.billingType}
              onChange={(e) => setSvcForm({ ...svcForm, billingType: e.target.value })}
              className="border border-slate-200 rounded-lg px-3 py-2"
            >
              <option value="ONE_TIME">{tCode('ONE_TIME')}</option>
              <option value="MONTHLY">{tCode('MONTHLY')}</option>
              <option value="YEARLY">{tCode('YEARLY')}</option>
              <option value="CUSTOM">{tCode('CUSTOM')}</option>
            </select>
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setSvcOpen(false)} className="px-3 py-2 border border-slate-200 rounded-lg">
              {t('Cancel')}
            </button>
            <button type="submit" className="px-4 py-2 bg-slate-900 text-white rounded-lg font-medium">
              {t('Save')}
            </button>
          </div>
        </form>
      </Modal>

      <Modal open={propOpen} onClose={() => setPropOpen(false)} title={t('Create Proposal')} maxWidth="max-w-2xl">
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            await api.post('/crm/proposals', {
              ...propForm,
              dealId: Number(propForm.dealId),
              clientId: Number(propForm.clientId),
            });
            toast(t('Proposal created'), 'success');
            setPropOpen(false);
            load();
          }}
          className="space-y-3 text-xs"
        >
          <div className="grid grid-cols-2 gap-3">
            <select
              required
              value={propForm.clientId}
              onChange={(e) => setPropForm({ ...propForm, clientId: e.target.value })}
              className="border border-slate-200 rounded-lg px-3 py-2"
            >
              <option value="">{t('Select Client...')}</option>
              {clients.map((c) => (
                <option key={String(c.id)} value={String(c.id)}>
                  {String(c.company_name)}
                </option>
              ))}
            </select>
            <select
              required
              value={propForm.dealId}
              onChange={(e) => setPropForm({ ...propForm, dealId: e.target.value })}
              className="border border-slate-200 rounded-lg px-3 py-2"
            >
              <option value="">{t('Select Deal...')}</option>
              {deals.map((d) => (
                <option key={String(d.id)} value={String(d.id)}>
                  {String(d.deal_title)}
                </option>
              ))}
            </select>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <input
              required
              value={propForm.proposalNumber}
              onChange={(e) => setPropForm({ ...propForm, proposalNumber: e.target.value })}
              placeholder={t('Proposal #')}
              className="border border-slate-200 rounded-lg px-3 py-2"
            />
            <input
              required
              value={propForm.title}
              onChange={(e) => setPropForm({ ...propForm, title: e.target.value })}
              placeholder={t('Proposal Title')}
              className="border border-slate-200 rounded-lg px-3 py-2"
            />
          </div>
          <div className="space-y-2 border-t border-b border-slate-200 py-3">
            <div className="flex justify-between items-center">
              <span className="font-semibold">{t('Line Items')}</span>
              <button
                type="button"
                onClick={() =>
                  setPropForm({
                    ...propForm,
                    items: [...propForm.items, { serviceName: '', quantity: 1, unitPrice: 0 }],
                  })
                }
                className="text-slate-900 underline font-medium"
              >
                {t('+ Add Item')}
              </button>
            </div>
            {propForm.items.map((it, idx) => (
              <div key={idx} className="grid grid-cols-4 gap-2">
                <input
                  required
                  value={it.serviceName}
                  onChange={(e) => {
                    const copy = [...propForm.items];
                    copy[idx].serviceName = e.target.value;
                    setPropForm({ ...propForm, items: copy });
                  }}
                  placeholder={t('Service')}
                  className="col-span-2 border border-slate-200 rounded px-2 py-1.5"
                />
                <input
                  type="number"
                  min={1}
                  value={it.quantity}
                  onChange={(e) => {
                    const copy = [...propForm.items];
                    copy[idx].quantity = Number(e.target.value);
                    setPropForm({ ...propForm, items: copy });
                  }}
                  className="border border-slate-200 rounded px-2 py-1.5"
                />
                <input
                  type="number"
                  min={0}
                  value={it.unitPrice}
                  onChange={(e) => {
                    const copy = [...propForm.items];
                    copy[idx].unitPrice = Number(e.target.value);
                    setPropForm({ ...propForm, items: copy });
                  }}
                  className="border border-slate-200 rounded px-2 py-1.5"
                />
              </div>
            ))}
          </div>
          <div className="grid grid-cols-3 gap-3 items-center">
            <input
              type="number"
              value={propForm.taxAmount}
              onChange={(e) => setPropForm({ ...propForm, taxAmount: Number(e.target.value) })}
              placeholder={t('Tax (INR)')}
              className="border border-slate-200 rounded-lg px-3 py-2"
            />
            <input
              type="number"
              value={propForm.discountAmount}
              onChange={(e) => setPropForm({ ...propForm, discountAmount: Number(e.target.value) })}
              placeholder={t('Discount (INR)')}
              className="border border-slate-200 rounded-lg px-3 py-2"
            />
            <div className="text-right font-semibold">{t('Final')}: {formatCurrencyINR(finalTotal)}</div>
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setPropOpen(false)} className="px-3 py-2 border border-slate-200 rounded-lg">
              {t('Cancel')}
            </button>
            <button type="submit" className="px-4 py-2 bg-slate-900 text-white rounded-lg font-medium">
              {t('Create Proposal')}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
