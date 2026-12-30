import React, { useState } from 'react';
import { Building2, KeyRound, Play, Plus, Power, Search, Settings2 } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { Plan, PlanFields, PlanModal } from '../../components/PlanModal';
import {
  Badge, Card, EmptyState, Field, inputClass, Modal, PageHeader, PasswordInput, plainButton, primaryButton, UsageBar,
} from '../../components/ui';
import { useToast } from '../../context/ToastContext';
import { api, errorMessage } from '../../lib/api';
import {
  Client, daysLeft, isStopped, moduleName, MODULES, STATUS_COLORS, useClients,
} from '../../lib/clients';
import { formatBytes } from '../../lib/format';
import { t } from '../../lib/i18n';

const NEW_PLAN: Plan = {
  maxUsers: 25,
  maxManagers: 5,
  storageLimitMb: 1024,
  modules: MODULES.map((m) => ({ moduleCode: m.code, isEnabled: false, expiresOn: null })),
};
const NEW_CLIENT = { businessName: '', slug: '', status: 'TRIAL', timezone: 'Asia/Kolkata' };
const NEW_OWNER = { fullName: '', email: '', password: '' };

export function ClientsPage() {
  const { clients, reload } = useClients();
  const { toast } = useToast();
  const navigate = useNavigate();
  const [search, setSearch] = useState('');
  const [saving, setSaving] = useState(false);

  const [createOpen, setCreateOpen] = useState(false);
  const [newClient, setNewClient] = useState(NEW_CLIENT);
  const [owner, setOwner] = useState(NEW_OWNER);
  const [plan, setPlan] = useState<Plan>(NEW_PLAN);

  const [editing, setEditing] = useState<Client | null>(null);
  const [switching, setSwitching] = useState<Client | null>(null);

  const openCreate = () => {
    setNewClient(NEW_CLIENT);
    setOwner(NEW_OWNER);
    setPlan(NEW_PLAN);
    setCreateOpen(true);
  };

  const save = async (request: () => Promise<string>, close: () => void) => {
    setSaving(true);
    try {
      toast(await request(), 'success');
      close();
      await reload();
    } catch (err) {
      toast(errorMessage(err), 'error');
    } finally {
      setSaving(false);
    }
  };

  const createClient = (e: React.FormEvent) => {
    e.preventDefault();
    save(
      async () => {
        const res = await api.post('/super-admin/tenants', { ...newClient, ...plan, owner });
        return res.data.ownerExisted
          ? t('Client created. This owner already had a login, so their password is unchanged.')
          : t('Client created. The owner can sign in now.');
      },
      () => setCreateOpen(false)
    );
  };

  const switchService = () => {
    const running = isStopped(switching!);
    save(
      async () => {
        await api.post(`/super-admin/tenants/${switching!.id}/service`, { running });
        return running ? t('Services are on again') : t('Services stopped');
      },
      () => setSwitching(null)
    );
  };

  const shownClients = clients.filter((c) =>
    `${c.business_name} ${c.slug}`.toLowerCase().includes(search.trim().toLowerCase())
  );

  return (
    <div>
      <PageHeader
        title={t('Clients')}
        subtitle={t('Modules, limits and services of each client')}
        actions={
          <>
            <div className="relative">
              <Search className="absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                aria-label={t('Search')}
                placeholder={t('Search clients...')}
                className="w-48 rounded-lg border border-slate-200 bg-white py-2 pl-8 pr-3 text-xs"
              />
            </div>
            <button onClick={openCreate} className={primaryButton}>
              <Plus className="h-4 w-4" /> {t('New Client')}
            </button>
          </>
        }
      />

      {shownClients.length === 0 ? (
        <EmptyState
          icon={Building2}
          title={t('No clients found')}
          description={t('Add a client to give a business its own login and modules.')}
        />
      ) : (
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
          {shownClients.map((c) => (
            <Card key={c.id} className="p-5">
              <div className="flex items-start justify-between gap-3 mb-4">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="font-semibold text-slate-900 text-sm">{c.business_name}</h2>
                    <Badge variant={STATUS_COLORS[c.status]}>{c.status}</Badge>
                  </div>
                  <p className="text-xs text-slate-500 mt-0.5">{c.slug}</p>
                </div>
                <button
                  onClick={() => setEditing(c)}
                  className={`shrink-0 ${plainButton}`}
                >
                  <Settings2 className="w-3.5 h-3.5" /> {t('Manage plan')}
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-4">
                <UsageBar label={t('Logins')} used={c.active_logins} max={c.max_users} />
                <UsageBar label={t('Managers')} used={c.manager_logins} max={c.max_managers} />
                <UsageBar
                  label={t('Files')}
                  used={c.file_bytes}
                  max={c.storage_limit_mb * 1024 * 1024}
                  format={formatBytes}
                />
              </div>

              <ul className="border-t border-slate-100 pt-3 space-y-1.5 text-xs">
                {c.modules.filter((m) => m.is_enabled).map((m) => (
                  <li key={m.module_code} className="flex justify-between gap-3">
                    <span className="font-medium text-slate-800">{moduleName(m.module_code)}</span>
                    <span className={m.is_expired ? 'text-rose-600 font-medium' : 'text-slate-500'}>
                      {!m.expires_on
                        ? t('No end date')
                        : m.is_expired
                        ? t('Ended {date}', { date: m.expires_on })
                        : t('Until {date} ({n} days)', {
                            date: m.expires_on,
                            n: daysLeft(m.expires_on),
                          })}
                    </span>
                  </li>
                ))}
                {!c.modules.some((m) => m.is_enabled) && (
                  <li className="text-slate-500">{t('No modules')}</li>
                )}
              </ul>
              <p className="text-xs text-slate-500 mt-3">
                {t('Logins added: {logins} · Database records: {records}, about {size}', {
                  logins: c.total_logins,
                  records: c.database.records,
                  size: formatBytes(c.database.bytes),
                })}
              </p>
              <div className="mt-4 flex flex-wrap gap-2">
                <button
                  onClick={() => navigate(`/super-admin/passwords?client=${c.id}`)}
                  className={`${plainButton}`}
                >
                  <KeyRound className="w-3.5 h-3.5" /> {t('Logins and passwords')}
                </button>
                <button
                  onClick={() => setSwitching(c)}
                  className={`${plainButton} ${
                    isStopped(c) ? '' : 'text-rose-600'
                  }`}
                >
                  {isStopped(c) ? <Play className="w-3.5 h-3.5" /> : <Power className="w-3.5 h-3.5" />}
                  {isStopped(c) ? t('Start services') : t('Stop services')}
                </button>
              </div>
            </Card>
          ))}
        </div>
      )}

      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title={t('New Client')}
        maxWidth="max-w-2xl"
      >
        <form onSubmit={createClient} className="space-y-5 text-xs">
          <fieldset className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <legend className="font-semibold text-slate-900 mb-2">{t('Business')}</legend>
            <Field label={t('Business name')}>
              <input
                required
                minLength={2}
                value={newClient.businessName}
                onChange={(e) =>
                  setNewClient({
                    ...newClient,
                    businessName: e.target.value,
                    slug: e.target.value.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''),
                  })
                }
                className={inputClass}
              />
            </Field>
            <Field label={t('Short name (unique)')}>
              <input
                required
                minLength={2}
                pattern="[a-z0-9\-]+"
                title={t('Small letters, numbers and dashes')}
                value={newClient.slug}
                onChange={(e) => setNewClient({ ...newClient, slug: e.target.value })}
                className={inputClass}
              />
            </Field>
            <Field label={t('Status')}>
              <select
                value={newClient.status}
                onChange={(e) => setNewClient({ ...newClient, status: e.target.value })}
                className={inputClass}
              >
                <option value="TRIAL">{t('Trial')}</option>
                <option value="ACTIVE">{t('Active')}</option>
              </select>
            </Field>
            <Field label={t('Timezone')}>
              <input
                required
                value={newClient.timezone}
                onChange={(e) => setNewClient({ ...newClient, timezone: e.target.value })}
                className={inputClass}
              />
            </Field>
          </fieldset>

          <fieldset className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <legend className="font-semibold text-slate-900 mb-2">{t('Owner login')}</legend>
            <Field label={t('Full name')}>
              <input
                required
                minLength={2}
                value={owner.fullName}
                onChange={(e) => setOwner({ ...owner, fullName: e.target.value })}
                className={inputClass}
              />
            </Field>
            <Field label={t('Email')}>
              <input
                type="email"
                required
                autoComplete="off"
                value={owner.email}
                onChange={(e) => setOwner({ ...owner, email: e.target.value })}
                className={inputClass}
              />
            </Field>
            <Field label={t('Password (8 or more)')}>
              <PasswordInput
                required
                minLength={8}
                autoComplete="new-password"
                value={owner.password}
                onChange={(e) => setOwner({ ...owner, password: e.target.value })}
                className={inputClass}
              />
            </Field>
          </fieldset>

          <PlanFields plan={plan} onChange={setPlan} />
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setCreateOpen(false)} className={plainButton}>
              {t('Cancel')}
            </button>
            <button type="submit" disabled={saving} className={primaryButton}>
              {t('Create client')}
            </button>
          </div>
        </form>
      </Modal>

      <Modal
        open={Boolean(switching)}
        onClose={() => setSwitching(null)}
        title={switching && isStopped(switching) ? t('Start services') : t('Stop services')}
        maxWidth="max-w-md"
      >
        {switching && (
          <div className="space-y-4">
            <p>
              {isStopped(switching)
                ? t('{name} can sign in and work again.', { name: switching.business_name })
                : t(
                    'Everyone at {name} loses access now. Their data is kept, and you can start the services again at any time.',
                    { name: switching.business_name }
                  )}
            </p>
            <div className="flex justify-end gap-2">
              <button onClick={() => setSwitching(null)} className={plainButton}>
                {t('Cancel')}
              </button>
              <button onClick={switchService} disabled={saving} className={primaryButton}>
                {isStopped(switching) ? t('Start services') : t('Stop services')}
              </button>
            </div>
          </div>
        )}
      </Modal>

      <PlanModal client={editing} onClose={() => setEditing(null)} onSaved={reload} />
    </div>
  );
}
