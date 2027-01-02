import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, errorMessage, resolveFileUrl } from '../../lib/api';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { Badge, Card, ConfirmDialog, Modal, PageHeader } from '../../components/ui';
import { formatCurrencyINR } from '../../lib/format';
import { ArrowRightLeft, Pencil, Plus, Printer, Trash2 } from 'lucide-react';
import { t, tCode } from '../../lib/i18n';

const DEFAULT_QUOTE_PHRASE =
  'Dear Valued Client, thank you for the opportunity. Please find below our itemized quotation for your review and approval.';

export function CrmProposalsPage() {
  const navigate = useNavigate();
  const { tenant } = useAuth();
  const { toast } = useToast();
  const [tab, setTab] = useState<'proposals' | 'services'>('proposals');
  const [proposals, setProposals] = useState<Record<string, unknown>[]>([]);
  const [services, setServices] = useState<Record<string, unknown>[]>([]);
  const [deals, setDeals] = useState<Record<string, unknown>[]>([]);
  const [clients, setClients] = useState<Record<string, unknown>[]>([]);
  const [biz, setBiz] = useState<Record<string, unknown> | null>(null);
  const [printProposal, setPrintProposal] = useState<Record<string, unknown> | null>(null);
  const [editingPropId, setEditingPropId] = useState<number | null>(null);
  const [deletePropTarget, setDeletePropTarget] = useState<Record<string, unknown> | null>(null);
  const [deletingProp, setDeletingProp] = useState(false);

  const [svcOpen, setSvcOpen] = useState(false);
  const [svcForm, setSvcForm] = useState({
    serviceName: '',
    category: '',
    basePrice: 0,
    billingType: 'ONE_TIME',
  });

  const emptyPropForm = () => ({
    dealId: '',
    clientId: '',
    proposalNumber: `QUO-${Date.now().toString().slice(-5)}`,
    title: '',
    description: DEFAULT_QUOTE_PHRASE,
    termsConditions: '1. 50% advance upon approval, 50% on delivery.\n2. Quotation valid for 15 days.',
    validUntil: '',
    taxAmount: 0,
    discountAmount: 0,
    items: [{ serviceName: '', description: '', quantity: 1, unitPrice: 0 }],
  });
  const [propOpen, setPropOpen] = useState(false);
  const [propForm, setPropForm] = useState(emptyPropForm);

  const load = async () => {
    const [p, s, d, c, b] = await Promise.all([
      api.get('/crm/proposals'),
      api.get('/crm/services'),
      api.get('/crm/deals'),
      api.get('/crm/clients'),
      api.get('/business').catch(() => ({ data: null })),
    ]);
    setProposals(p.data);
    setServices(s.data);
    setDeals(d.data);
    setClients(c.data);
    if (b?.data) setBiz(b.data);
  };

  useEffect(() => {
    load();
  }, []);

  const subtotal = propForm.items.reduce((acc, it) => acc + it.quantity * it.unitPrice, 0);
  const finalTotal = Math.max(0, subtotal + propForm.taxAmount - propForm.discountAmount);

  if (printProposal) {
    const items = (printProposal.items as Record<string, unknown>[]) || [];
    const logoSrc = resolveFileUrl((biz?.logo_url as string) || tenant?.logoUrl);
    return (
      <div className="bg-white p-8 max-w-3xl mx-auto border border-slate-200 rounded-xl shadow-sm">
        <div className="flex justify-between items-start border-b-2 border-slate-900 pb-5 mb-6">
          <div className="flex items-start gap-3.5">
            {logoSrc && (
              <img src={logoSrc} alt={tenant?.tenantName} className="h-14 w-auto max-w-[150px] object-contain" />
            )}
            <div className="text-xs">
              <h1 className="text-2xl font-bold text-slate-900 tracking-tight">QUOTATION / PROPOSAL</h1>
              <p className="font-semibold text-slate-900 mt-0.5">
                {String(biz?.legal_name || tenant?.tenantName || '')}
              </p>
              <p className="text-[11px] text-slate-500 font-mono">Quotation #{String(printProposal.proposal_number)}</p>
              {Boolean(biz?.gstin || biz?.pan) && (
                <p className="text-[11px] text-slate-600 mt-0.5">
                  {biz?.gstin ? `GSTIN: ${String(biz.gstin)}` : ''}
                  {biz?.gstin && biz?.pan ? ' · ' : ''}
                  {biz?.pan ? `PAN: ${String(biz.pan)}` : ''}
                </p>
              )}
              {Boolean(biz?.phone || biz?.email) && (
                <p className="text-[11px] text-slate-600">
                  {[biz?.phone, biz?.email, biz?.website].filter(Boolean).map(String).join(' · ')}
                </p>
              )}
              {Boolean(biz?.address) && <p className="text-[11px] text-slate-500">{String(biz?.address)}</p>}
            </div>
          </div>
          <div className="flex gap-2 no-print">
            <button
              onClick={() => window.print()}
              className="px-3 py-1.5 bg-slate-900 text-white rounded-lg text-xs font-medium"
            >
              Print / Save PDF
            </button>
            <button
              onClick={() => setPrintProposal(null)}
              className="px-3 py-1.5 border border-slate-200 rounded-lg text-xs font-medium"
            >
              Back
            </button>
          </div>
        </div>
        <div className="mb-5 text-xs space-y-1">
          <p className="font-semibold text-sm text-slate-900">{String(printProposal.title)}</p>
          <p className="text-slate-600">Prepared For: <strong>{String(printProposal.client_name)}</strong></p>
          {Boolean(printProposal.valid_until) && (
            <p className="text-slate-500">Valid Until: {String(printProposal.valid_until).slice(0, 10)}</p>
          )}
        </div>
        <div className="mb-5 rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 text-xs text-slate-700 leading-relaxed">
          {String(printProposal.description || DEFAULT_QUOTE_PHRASE)}
        </div>
        <table className="w-full text-left text-xs border-collapse mb-6">
          <thead>
            <tr className="bg-slate-900 text-white">
              <th className="py-2.5 px-3 rounded-tl-lg">#</th>
              <th className="py-2.5 px-3">Service &amp; Description</th>
              <th className="py-2.5 px-3 text-right">Qty</th>
              <th className="py-2.5 px-3 text-right">Unit Price</th>
              <th className="py-2.5 px-3 text-right rounded-tr-lg">Total</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200 border-b border-slate-200">
            {items.map((it, idx) => (
              <tr key={String(it.id)}>
                <td className="py-2.5 px-3 text-slate-500">{idx + 1}</td>
                <td className="py-2.5 px-3">
                  <p className="font-medium text-slate-900">{String(it.service_name)}</p>
                  {Boolean(it.description) && <p className="text-[11px] text-slate-500">{String(it.description)}</p>}
                </td>
                <td className="py-2.5 px-3 text-right">{String(it.quantity)}</td>
                <td className="py-2.5 px-3 text-right">{formatCurrencyINR(Number(it.unit_price))}</td>
                <td className="py-2.5 px-3 text-right font-semibold">{formatCurrencyINR(Number(it.total_price))}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="ml-auto w-72 text-xs space-y-1.5 mb-6">
          <div className="flex justify-between">
            <span className="text-slate-600">Subtotal</span>
            <span>{formatCurrencyINR(Number(printProposal.total_amount))}</span>
          </div>
          <div className="flex justify-between">
            <span className="text-slate-600">Tax (GST)</span>
            <span>{formatCurrencyINR(Number(printProposal.tax_amount))}</span>
          </div>
          <div className="flex justify-between">
            <span className="text-slate-600">Discount</span>
            <span>-{formatCurrencyINR(Number(printProposal.discount_amount))}</span>
          </div>
          <div className="flex justify-between font-bold text-sm pt-2 border-t-2 border-slate-900">
            <span>Final Amount</span>
            <span>{formatCurrencyINR(Number(printProposal.final_amount))}</span>
          </div>
        </div>
        {Boolean(printProposal.terms_conditions) && (
          <div className="border-t border-slate-200 pt-4 text-xs text-slate-600 whitespace-pre-line">
            <p className="font-semibold text-slate-800 mb-1">Terms &amp; Conditions</p>
            {String(printProposal.terms_conditions)}
          </div>
        )}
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
              onClick={() => {
                setEditingPropId(null);
                setPropForm(emptyPropForm());
                setPropOpen(true);
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-slate-900 text-white rounded-lg text-xs font-medium"
            >
              <Plus className="w-4 h-4" /> {t('New Quotation')}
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
                <th className="px-4 py-3 text-right">{t('Actions')}</th>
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
                    <Badge variant={p.status === 'ACCEPTED' ? 'emerald' : 'blue'}>{String(p.status)}</Badge>
                  </td>
                  <td className="px-4 py-3 text-right">
                    <div className="inline-flex items-center justify-end gap-1.5 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => {
                          const rawItems = (p.items as Record<string, unknown>[]) || [];
                          setEditingPropId(Number(p.id));
                          setPropForm({
                            dealId: String(p.deal_id || ''),
                            clientId: String(p.client_id || ''),
                            proposalNumber: String(p.proposal_number || ''),
                            title: String(p.title || ''),
                            description: String(p.description || DEFAULT_QUOTE_PHRASE),
                            termsConditions: String(p.terms_conditions || ''),
                            validUntil: p.valid_until ? String(p.valid_until).slice(0, 10) : '',
                            taxAmount: Number(p.tax_amount || 0),
                            discountAmount: Number(p.discount_amount || 0),
                            items: rawItems.length
                              ? rawItems.map((it) => ({
                                  serviceName: String(it.service_name || ''),
                                  description: String(it.description || ''),
                                  quantity: Number(it.quantity || 1),
                                  unitPrice: Number(it.unit_price || 0),
                                }))
                              : [{ serviceName: '', description: '', quantity: 1, unitPrice: 0 }],
                          });
                          setPropOpen(true);
                        }}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                      >
                        <Pencil className="w-3 h-3" /> {t('Edit')}
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            const res = await api.post(`/crm/proposals/${p.id}/convert-to-invoice`);
                            toast(`Converted to Invoice #${res.data.invoiceNumber}`, 'success');
                            load();
                            navigate('/crm/invoices');
                          } catch (err) {
                            toast(errorMessage(err, 'Could not convert to invoice'), 'error');
                          }
                        }}
                        className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-xs font-medium text-emerald-700 hover:bg-emerald-100"
                      >
                        <ArrowRightLeft className="w-3 h-3" /> {t('Convert to Invoice')}
                      </button>
                      <button
                        type="button"
                        onClick={() => setPrintProposal(p)}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                      >
                        <Printer className="w-3 h-3" /> {t('PDF')}
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeletePropTarget(p)}
                        className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1 text-xs font-medium text-rose-600 hover:bg-rose-100"
                      >
                        <Trash2 className="w-3 h-3" /> {t('Delete')}
                      </button>
                    </div>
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

      <Modal
        open={propOpen}
        onClose={() => {
          setPropOpen(false);
          setEditingPropId(null);
        }}
        title={editingPropId ? t('Edit Quotation / Proposal') : t('Create Quotation / Proposal')}
        maxWidth="max-w-2xl"
      >
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            const payload = {
              ...propForm,
              dealId: Number(propForm.dealId),
              clientId: Number(propForm.clientId),
              validUntil: propForm.validUntil || null,
            };
            if (editingPropId) {
              await api.patch(`/crm/proposals/${editingPropId}`, payload);
              toast(t('Quotation updated'), 'success');
            } else {
              await api.post('/crm/proposals', payload);
              toast(t('Quotation created'), 'success');
            }
            setPropOpen(false);
            setEditingPropId(null);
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
              placeholder={t('Quotation Title')}
              className="border border-slate-200 rounded-lg px-3 py-2"
            />
          </div>
          <div>
            <label className="mb-1 block font-medium text-slate-700">
              {t('Opening Phrase / Description (Shown on PDF before price table)')}
            </label>
            <textarea
              rows={2}
              value={propForm.description}
              onChange={(e) => setPropForm({ ...propForm, description: e.target.value })}
              placeholder={DEFAULT_QUOTE_PHRASE}
              className="w-full border border-slate-200 rounded-lg px-3 py-2"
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
                    items: [...propForm.items, { serviceName: '', description: '', quantity: 1, unitPrice: 0 }],
                  })
                }
                className="text-slate-900 underline font-medium"
              >
                {t('+ Add Item')}
              </button>
            </div>
            {propForm.items.map((it, idx) => (
              <div key={idx} className="grid grid-cols-6 gap-2">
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
                  value={it.description}
                  onChange={(e) => {
                    const copy = [...propForm.items];
                    copy[idx].description = e.target.value;
                    setPropForm({ ...propForm, items: copy });
                  }}
                  placeholder={t('Item description')}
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
              {editingPropId ? t('Save Changes') : t('Create Quotation')}
            </button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(deletePropTarget)}
        title={t('Move Quotation to Recycle Bin?')}
        message={t('"{name}" will be moved to the 7-Day Recycle Bin and can be restored within 7 days.', {
          name: String(deletePropTarget?.title || deletePropTarget?.proposal_number || ''),
        })}
        busy={deletingProp}
        onCancel={() => setDeletePropTarget(null)}
        onConfirm={async () => {
          if (!deletePropTarget) return;
          setDeletingProp(true);
          try {
            await api.post('/recycle-bin/soft-delete', {
              entityType: 'proposal',
              entityId: Number(deletePropTarget.id),
            });
            toast(t('Quotation moved to 7-Day Recycle Bin'), 'success');
            setDeletePropTarget(null);
            load();
          } catch (err) {
            toast(errorMessage(err, t('Could not delete quotation')), 'error');
          } finally {
            setDeletingProp(false);
          }
        }}
      />
    </div>
  );
}
