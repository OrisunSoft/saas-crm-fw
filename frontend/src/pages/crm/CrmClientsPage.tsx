import React, { useEffect, useState } from 'react';
import { api } from '../../lib/api';
import { useToast } from '../../context/ToastContext';
import { Badge, Card, Modal, PageHeader } from '../../components/ui';
import { Plus } from 'lucide-react';
import { t, tCode } from '../../lib/i18n';

export function CrmClientsPage() {
  const { toast } = useToast();
  const [clients, setClients] = useState<Record<string, unknown>[]>([]);
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({
    companyName: '',
    contactPerson: '',
    email: '',
    phone: '',
    gstNumber: '',
    billingAddress: '',
    city: '',
    state: '',
  });

  const load = () => api.get('/crm/clients').then((res) => setClients(res.data));

  useEffect(() => {
    load();
  }, []);

  return (
    <div>
      <PageHeader
        title={t('Clients & Accounts')}
        subtitle={t('Manage active B2B accounts, GSTINs, and billing addresses')}
        actions={
          <button
            onClick={() => setOpen(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-slate-900 text-white rounded-lg text-xs font-medium"
          >
            <Plus className="w-4 h-4" /> {t('New Client')}
          </button>
        }
      />

      <Card className="overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-slate-500 uppercase text-2xs">
                <th className="px-4 py-3">{t('Company')}</th>
                <th className="px-4 py-3">{t('Contact')}</th>
                <th className="px-4 py-3">{tCode('GSTIN')}</th>
                <th className="px-4 py-3">{t('Location')}</th>
                <th className="px-4 py-3">{t('Status')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {clients.map((c) => (
                <tr key={String(c.id)}>
                  <td className="px-4 py-3 font-medium text-slate-900">{String(c.company_name)}</td>
                  <td className="px-4 py-3 text-slate-600">
                    {String(c.contact_person || '—')} • {String(c.phone || '—')}
                  </td>
                  <td className="px-4 py-3 font-mono">{String(c.gst_number || '—')}</td>
                  <td className="px-4 py-3 text-slate-500">
                    {String(c.city || '')} {c.state ? `, ${String(c.state)}` : ''}
                  </td>
                  <td className="px-4 py-3">
                    <Badge variant={c.status === 'ACTIVE' ? 'emerald' : 'slate'}>
                      {String(c.status)}
                    </Badge>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      <Modal open={open} onClose={() => setOpen(false)} title={t('Create Client')}>
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            await api.post('/crm/clients', form);
            toast(t('Client created'), 'success');
            setOpen(false);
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
              value={form.gstNumber}
              onChange={(e) => setForm({ ...form, gstNumber: e.target.value })}
              placeholder={t('GST Number')}
              className="border border-slate-200 rounded-lg px-3 py-2"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <input
              value={form.city}
              onChange={(e) => setForm({ ...form, city: e.target.value })}
              placeholder={t('City')}
              className="border border-slate-200 rounded-lg px-3 py-2"
            />
            <input
              value={form.state}
              onChange={(e) => setForm({ ...form, state: e.target.value })}
              placeholder={t('State')}
              className="border border-slate-200 rounded-lg px-3 py-2"
            />
          </div>
          <textarea
            value={form.billingAddress}
            onChange={(e) => setForm({ ...form, billingAddress: e.target.value })}
            placeholder={t('Billing Address')}
            className="w-full border border-slate-200 rounded-lg px-3 py-2"
          />
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setOpen(false)} className="px-3 py-2 border border-slate-200 rounded-lg">
              {t('Cancel')}
            </button>
            <button type="submit" className="px-4 py-2 bg-slate-900 text-white rounded-lg font-medium">
              {t('Create Client')}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
