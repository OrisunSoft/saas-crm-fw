import React, { useEffect, useState } from 'react';
import { api, errorMessage, resolveFileUrl } from '../../lib/api';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { Badge, Card, ConfirmDialog, Modal, PageHeader } from '../../components/ui';
import { formatCurrencyINR, formatInTimezone } from '../../lib/format';
import { CreditCard, Plus, Printer, Trash2 } from 'lucide-react';
import { ExportButtons } from '../../components/ExportButtons';
import { t, tCode } from '../../lib/i18n';

const DEFAULT_INVOICE_PHRASE =
  'Thank you for choosing us. Please find below the itemized tax invoice for the services and deliverables provided.';

export function CrmInvoicesPage() {
  const { tenant } = useAuth();
  const { toast } = useToast();
  const [invoices, setInvoices] = useState<Record<string, unknown>[]>([]);
  const [clients, setClients] = useState<Record<string, unknown>[]>([]);
  const [biz, setBiz] = useState<Record<string, unknown> | null>(null);
  const [printInv, setPrintInv] = useState<Record<string, unknown> | null>(null);
  const [deleteInvTarget, setDeleteInvTarget] = useState<Record<string, unknown> | null>(null);
  const [deletingInv, setDeletingInv] = useState(false);

  const [invOpen, setInvOpen] = useState(false);
  const [invForm, setInvForm] = useState({
    clientId: '',
    invoiceNumber: `INV-${Date.now().toString().slice(-5)}`,
    issueDate: new Date().toISOString().slice(0, 10),
    dueDate: '',
    taxAmount: 0,
    discountAmount: 0,
    notes: DEFAULT_INVOICE_PHRASE,
    items: [{ itemDescription: '', quantity: 1, unitPrice: 0 }],
  });

  const [payInv, setPayInv] = useState<Record<string, unknown> | null>(null);
  const [payForm, setPayForm] = useState({
    amount: 0,
    paymentMethod: 'UPI',
    transactionId: '',
  });

  const load = async () => {
    const [i, c, b] = await Promise.all([
      api.get('/crm/invoices'),
      api.get('/crm/clients'),
      api.get('/business').catch(() => ({ data: null })),
    ]);
    setInvoices(i.data);
    setClients(c.data);
    if (b?.data) setBiz(b.data);
  };

  useEffect(() => {
    load();
  }, []);

  if (printInv) {
    const items = (printInv.items as Record<string, unknown>[]) || [];
    const payments = (printInv.payments as Record<string, unknown>[]) || [];
    const logoSrc = resolveFileUrl((biz?.logo_url as string) || tenant?.logoUrl);
    const balance = Number(printInv.balance_due || 0);
    const isSettled = printInv.status === 'PAID' || balance <= 0;
    return (
      <div className="bg-white p-8 max-w-3xl mx-auto border border-slate-200 rounded-xl shadow-sm">
        <div className="flex justify-between items-start border-b-2 border-slate-900 pb-5 mb-6">
          <div className="flex items-start gap-3.5">
            {logoSrc && (
              <img src={logoSrc} alt={tenant?.tenantName} className="h-14 w-auto max-w-[150px] object-contain" />
            )}
            <div className="text-xs">
              <h1 className="text-2xl font-bold text-slate-900 tracking-tight">TAX INVOICE</h1>
              <p className="font-semibold text-slate-900 mt-0.5">
                {String(biz?.legal_name || tenant?.tenantName || '')}
              </p>
              <p className="text-[11px] text-slate-500 font-mono">Invoice #{String(printInv.invoice_number)}</p>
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
          <div className="flex flex-col items-end gap-2">
            <Badge variant={isSettled ? 'emerald' : Number(printInv.amount_paid) > 0 ? 'blue' : 'amber'}>
              {isSettled ? 'SETTLED / PAID IN FULL' : Number(printInv.amount_paid) > 0 ? 'PARTIALLY PAID' : 'PAYMENT DUE'}
            </Badge>
            <div className="flex gap-2 no-print">
              <button
                onClick={() => window.print()}
                className="px-3 py-1.5 bg-slate-900 text-white rounded-lg text-xs font-medium"
              >
                Print / Save PDF
              </button>
              <button
                onClick={() => setPrintInv(null)}
                className="px-3 py-1.5 border border-slate-200 rounded-lg text-xs font-medium"
              >
                Back
              </button>
            </div>
          </div>
        </div>

        <div className="grid sm:grid-cols-2 gap-4 mb-5 text-xs">
          <div className="space-y-1">
            <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Billed To</p>
            <p className="font-semibold text-sm text-slate-900">{String(printInv.client_name)}</p>
            {Boolean(printInv.client_gst) && <p>GSTIN: {String(printInv.client_gst)}</p>}
            {Boolean(printInv.billing_address) && <p className="text-slate-600">{String(printInv.billing_address)}</p>}
          </div>
          <div className="sm:text-right space-y-1">
            <p>Issue Date: <span className="font-medium">{String(printInv.issue_date).slice(0, 10)}</span></p>
            {Boolean(printInv.due_date) && (
              <p>Due Date: <span className="font-medium">{String(printInv.due_date).slice(0, 10)}</span></p>
            )}
          </div>
        </div>

        {/* Starting Phrase / Description before price table */}
        <div className="mb-5 rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 text-xs text-slate-700 leading-relaxed">
          {String(printInv.notes || DEFAULT_INVOICE_PHRASE)}
        </div>

        <table className="w-full text-left text-xs border-collapse mb-6">
          <thead>
            <tr className="bg-slate-900 text-white">
              <th className="py-2.5 px-3 rounded-tl-lg">#</th>
              <th className="py-2.5 px-3">Item &amp; Description</th>
              <th className="py-2.5 px-3 text-right">Qty</th>
              <th className="py-2.5 px-3 text-right">Rate</th>
              <th className="py-2.5 px-3 text-right rounded-tr-lg">Amount</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200 border-b border-slate-200">
            {items.map((it, idx) => (
              <tr key={String(it.id)}>
                <td className="py-2.5 px-3 text-slate-500">{idx + 1}</td>
                <td className="py-2.5 px-3 font-medium text-slate-900">{String(it.item_description)}</td>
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
            <span>{formatCurrencyINR(Number(printInv.subtotal))}</span>
          </div>
          <div className="flex justify-between">
            <span className="text-slate-600">GST / Tax</span>
            <span>{formatCurrencyINR(Number(printInv.tax_amount))}</span>
          </div>
          {Number(printInv.discount_amount || 0) > 0 && (
            <div className="flex justify-between text-emerald-700">
              <span>Discount</span>
              <span>-{formatCurrencyINR(Number(printInv.discount_amount))}</span>
            </div>
          )}
          <div className="flex justify-between font-semibold border-t border-slate-200 pt-1.5">
            <span>Invoice Total</span>
            <span>{formatCurrencyINR(Number(printInv.total_amount))}</span>
          </div>
          <div className="flex justify-between text-emerald-700">
            <span>Total Paid (Part / Full)</span>
            <span>{formatCurrencyINR(Number(printInv.amount_paid))}</span>
          </div>
          <div className="flex justify-between font-bold text-sm pt-2 border-t-2 border-slate-900">
            <span>Balance Due</span>
            <span>{formatCurrencyINR(balance)}</span>
          </div>
        </div>

        {/* Part-Payment & Settlement Ledger */}
        <div className="border-t border-slate-200 pt-4">
          <h3 className="text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-2">
            Payment &amp; Settlement History
          </h3>
          {payments.length === 0 ? (
            <p className="text-xs text-slate-400">No payments recorded yet.</p>
          ) : (
            <table className="w-full text-left text-[11px] border border-slate-200">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                  <th className="py-1.5 px-2.5">Date</th>
                  <th className="py-1.5 px-2.5">Method</th>
                  <th className="py-1.5 px-2.5">Reference / UTR</th>
                  <th className="py-1.5 px-2.5 text-right">Amount Paid</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {payments.map((p) => (
                  <tr key={String(p.id)}>
                    <td className="py-1.5 px-2.5">{formatInTimezone(String(p.payment_date), tenant?.timezone)}</td>
                    <td className="py-1.5 px-2.5">{String(p.payment_method)}</td>
                    <td className="py-1.5 px-2.5 font-mono">{String(p.transaction_id || p.payment_reference || '—')}</td>
                    <td className="py-1.5 px-2.5 text-right font-semibold text-emerald-700">
                      {formatCurrencyINR(Number(p.amount))}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
    );
  }

  return (
    <div>
      <PageHeader
        title={t('GST Invoices & Payments')}
        subtitle={t('Generate GST invoices, record UPI/Bank/Cash payments, and track balance due')}
        actions={
          <div className="flex flex-wrap gap-2">
            <ExportButtons
              name="gst-invoices"
              rows={() =>
                invoices.map((i) => ({
                Invoice: i.invoice_number,
                Client: i.client_name,
                IssueDate: String(i.issue_date).slice(0, 10),
                Total: i.total_amount,
                Paid: i.amount_paid,
                BalanceDue: i.balance_due,
                Status: i.status,
              }))
              }
            />
            <button
              onClick={() => setInvOpen(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-slate-900 text-white rounded-lg text-xs font-medium"
            >
              <Plus className="w-4 h-4" /> {t('New Invoice')}
            </button>
          </div>
        }
      />

      <Card className="overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-slate-500 uppercase text-2xs">
                <th className="px-4 py-3">{t('Invoice #')}</th>
                <th className="px-4 py-3">{t('Client')}</th>
                <th className="px-4 py-3">{t('Total / Paid')}</th>
                <th className="px-4 py-3">{t('Balance Due')}</th>
                <th className="px-4 py-3">{t('Status')}</th>
                <th className="px-4 py-3 text-right">{t('Actions')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {invoices.map((inv) => (
                <tr key={String(inv.id)}>
                  <td className="px-4 py-3 font-mono">{String(inv.invoice_number)}</td>
                  <td className="px-4 py-3">
                    <p className="font-medium text-slate-900">{String(inv.client_name)}</p>
                    <p className="text-slate-500">{String(inv.issue_date).slice(0, 10)}</p>
                  </td>
                  <td className="px-4 py-3">
                    {formatCurrencyINR(Number(inv.total_amount))} /{' '}
                    <span className="text-emerald-700">{formatCurrencyINR(Number(inv.amount_paid))}</span>
                  </td>
                  <td className="px-4 py-3 font-semibold text-rose-700">
                    {formatCurrencyINR(Number(inv.balance_due))}
                  </td>
                  <td className="px-4 py-3">
                    <Badge variant={inv.status === 'PAID' ? 'emerald' : 'amber'}>
                      {String(inv.status)}
                    </Badge>
                  </td>
                  <td className="px-4 py-3 text-right space-x-1.5">
                    {Number(inv.balance_due) > 0 && (
                      <button
                        onClick={() => {
                          setPayInv(inv);
                          setPayForm({
                            amount: Number(inv.balance_due),
                            paymentMethod: 'UPI',
                            transactionId: '',
                          });
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1 bg-emerald-600 text-white rounded-md"
                      >
                        <CreditCard className="w-3 h-3" /> {t('Pay')}
                      </button>
                    )}
                    <button
                      onClick={() => setPrintInv(inv)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 border border-slate-200 rounded-md hover:bg-slate-50"
                    >
                      <Printer className="w-3 h-3" /> {t('PDF')}
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeleteInvTarget(inv)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 border border-rose-200 bg-rose-50 text-rose-600 rounded-md hover:bg-rose-100"
                    >
                      <Trash2 className="w-3 h-3" /> {t('Delete')}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      <Modal open={invOpen} onClose={() => setInvOpen(false)} title={t('Create GST Invoice')} maxWidth="max-w-2xl">
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            await api.post('/crm/invoices', {
              ...invForm,
              clientId: Number(invForm.clientId),
              dueDate: invForm.dueDate || null,
            });
            toast(t('Invoice created'), 'success');
            setInvOpen(false);
            load();
          }}
          className="space-y-3 text-xs"
        >
          <div className="grid grid-cols-2 gap-3">
            <select
              required
              value={invForm.clientId}
              onChange={(e) => setInvForm({ ...invForm, clientId: e.target.value })}
              className="border border-slate-200 rounded-lg px-3 py-2"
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
              value={invForm.invoiceNumber}
              onChange={(e) => setInvForm({ ...invForm, invoiceNumber: e.target.value })}
              placeholder={t('Invoice #')}
              className="border border-slate-200 rounded-lg px-3 py-2"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <input
              type="date"
              required
              value={invForm.issueDate}
              onChange={(e) => setInvForm({ ...invForm, issueDate: e.target.value })}
              className="border border-slate-200 rounded-lg px-3 py-2"
            />
            <input
              type="number"
              value={invForm.taxAmount}
              onChange={(e) => setInvForm({ ...invForm, taxAmount: Number(e.target.value) })}
              placeholder={t('GST Tax Amount (INR)')}
              className="border border-slate-200 rounded-lg px-3 py-2"
            />
          </div>
          <div>
            <label className="mb-1 block font-medium text-slate-700">
              {t('Opening Phrase / Description (Shown on PDF before price table)')}
            </label>
            <textarea
              rows={2}
              value={invForm.notes}
              onChange={(e) => setInvForm({ ...invForm, notes: e.target.value })}
              placeholder={DEFAULT_INVOICE_PHRASE}
              className="w-full border border-slate-200 rounded-lg px-3 py-2"
            />
          </div>
          <div className="space-y-2 border-t border-b border-slate-200 py-3">
            <div className="flex justify-between">
              <span className="font-semibold">{t('Line Items')}</span>
              <button
                type="button"
                onClick={() =>
                  setInvForm({
                    ...invForm,
                    items: [...invForm.items, { itemDescription: '', quantity: 1, unitPrice: 0 }],
                  })
                }
                className="text-slate-900 underline font-medium"
              >
                {t('+ Add Item')}
              </button>
            </div>
            {invForm.items.map((it, idx) => (
              <div key={idx} className="grid grid-cols-4 gap-2">
                <input
                  required
                  value={it.itemDescription}
                  onChange={(e) => {
                    const copy = [...invForm.items];
                    copy[idx].itemDescription = e.target.value;
                    setInvForm({ ...invForm, items: copy });
                  }}
                  placeholder={t('Description')}
                  className="col-span-2 border border-slate-200 rounded px-2 py-1.5"
                />
                <input
                  type="number"
                  min={1}
                  value={it.quantity}
                  onChange={(e) => {
                    const copy = [...invForm.items];
                    copy[idx].quantity = Number(e.target.value);
                    setInvForm({ ...invForm, items: copy });
                  }}
                  className="border border-slate-200 rounded px-2 py-1.5"
                />
                <input
                  type="number"
                  min={0}
                  value={it.unitPrice}
                  onChange={(e) => {
                    const copy = [...invForm.items];
                    copy[idx].unitPrice = Number(e.target.value);
                    setInvForm({ ...invForm, items: copy });
                  }}
                  className="border border-slate-200 rounded px-2 py-1.5"
                />
              </div>
            ))}
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setInvOpen(false)} className="px-3 py-2 border border-slate-200 rounded-lg">
              {t('Cancel')}
            </button>
            <button type="submit" className="px-4 py-2 bg-slate-900 text-white rounded-lg font-medium">
              {t('Create Invoice')}
            </button>
          </div>
        </form>
      </Modal>

      <Modal
        open={Boolean(payInv)}
        onClose={() => setPayInv(null)}
        title={`${t('Record Payment')} — #${String(payInv?.invoice_number || '')}`}
      >
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (!payInv) return;
            await api.post('/crm/payments', {
              invoiceId: Number(payInv.id),
              clientId: Number(payInv.client_id),
              ...payForm,
            });
            toast(t('Payment recorded'), 'success');
            setPayInv(null);
            load();
          }}
          className="space-y-3 text-xs"
        >
          {payInv && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 p-2.5">
              <span>
                {t('Remaining')}: <strong>{formatCurrencyINR(Number(payInv.balance_due))}</strong>
              </span>
              <div className="flex gap-1.5">
                <button
                  type="button"
                  onClick={() => setPayForm({ ...payForm, amount: Number((Number(payInv.balance_due) / 2).toFixed(2)) })}
                  className="rounded border border-slate-200 bg-white px-2 py-0.5 font-medium hover:bg-slate-100"
                >
                  {t('50% Part Payment')}
                </button>
                <button
                  type="button"
                  onClick={() => setPayForm({ ...payForm, amount: Number(payInv.balance_due) })}
                  className="rounded border border-slate-200 bg-white px-2 py-0.5 font-medium hover:bg-slate-100"
                >
                  {t('Full Settlement')}
                </button>
              </div>
            </div>
          )}
          <input
            type="number"
            step="0.01"
            required
            value={payForm.amount}
            onChange={(e) => setPayForm({ ...payForm, amount: Number(e.target.value) })}
            placeholder={t('Amount')}
            className="w-full border border-slate-200 rounded-lg px-3 py-2"
          />
          <select
            value={payForm.paymentMethod}
            onChange={(e) => setPayForm({ ...payForm, paymentMethod: e.target.value })}
            className="w-full border border-slate-200 rounded-lg px-3 py-2"
          >
            <option value="UPI">{t('UPI')}</option>
            <option value="BANK_TRANSFER">{tCode('BANK_TRANSFER')}</option>
            <option value="CASH">{tCode('CASH')}</option>
            <option value="CARD">{tCode('CARD')}</option>
            <option value="CHEQUE">{tCode('CHEQUE')}</option>
          </select>
          <input
            value={payForm.transactionId}
            onChange={(e) => setPayForm({ ...payForm, transactionId: e.target.value })}
            placeholder={t('UTR / Transaction ID')}
            className="w-full border border-slate-200 rounded-lg px-3 py-2"
          />
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setPayInv(null)} className="px-3 py-2 border border-slate-200 rounded-lg">
              {t('Cancel')}
            </button>
            <button type="submit" className="px-4 py-2 bg-emerald-600 text-white rounded-lg font-medium">
              {t('Record Payment')}
            </button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteInvTarget)}
        title={t('Move Invoice to Recycle Bin?')}
        message={t('Invoice #{name} will be moved to the 7-Day Recycle Bin and can be restored within 7 days.', {
          name: String(deleteInvTarget?.invoice_number || ''),
        })}
        busy={deletingInv}
        onCancel={() => setDeleteInvTarget(null)}
        onConfirm={async () => {
          if (!deleteInvTarget) return;
          setDeletingInv(true);
          try {
            await api.post('/recycle-bin/soft-delete', {
              entityType: 'invoice',
              entityId: Number(deleteInvTarget.id),
            });
            toast(t('Invoice moved to 7-Day Recycle Bin'), 'success');
            setDeleteInvTarget(null);
            load();
          } catch (err) {
            toast(errorMessage(err, t('Could not delete invoice')), 'error');
          } finally {
            setDeletingInv(false);
          }
        }}
      />
    </div>
  );
}
