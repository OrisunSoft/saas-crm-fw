import React, { useEffect, useState } from 'react';
import { KeyRound, SlidersHorizontal, UserCog, UserPlus } from 'lucide-react';
import { LoginReady, makePassword, NewLogin, PasswordField, ResetPassword } from '../components/LoginCard';
import {
  Badge, Card, EmptyState, Field, inputClass, Modal, PageHeader, plainButton, primaryButton,
  SkeletonRows, Table, UsageBar,
} from '../components/ui';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { api, errorMessage } from '../lib/api';
import { formatInTimezone } from '../lib/format';
import { t } from '../lib/i18n';
import { clientMenu } from '../lib/menu';
import { MODULE_NAMES, PERMISSION_LABELS, SCOPES, togglePermission } from '../lib/permissions';

type Scope = keyof typeof SCOPES;

interface Manager {
  user_id: number;
  role_id: number;
  full_name: string;
  email: string;
  data_scope: Scope;
  account_status: string;
  last_login_at: string | null;
  is_manager: number;
}

interface PageData {
  managers: Manager[];
  roles: { id: number; role_name: string; permissions: string[] }[];
  features: { code: string; module_code: string }[];
  plan: { manager_logins: number; max_managers: number };
}

const NEW_MANAGER = { fullName: '', email: '', password: '' };

/** One tick per feature, sorted by module. The box of a module ticks all of it. */
function FeatureTicks({ features, chosen, onChange }: {
  features: PageData['features'];
  chosen: string[];
  onChange: (chosen: string[]) => void;
}) {
  const order = Object.keys(PERMISSION_LABELS);
  const modules = Object.keys(MODULE_NAMES).map((module) => ({
    module,
    codes: features
      .filter((f) => f.module_code === module)
      .map((f) => f.code)
      .sort((a, b) => order.indexOf(a) - order.indexOf(b)),
  }));
  return (
    <div className="grid gap-x-6 gap-y-4 sm:grid-cols-2">
      {modules.filter(({ codes }) => codes.length > 0).map(({ module, codes }) => {
        const ticked = codes.filter((code) => chosen.includes(code)).length;
        const others = chosen.filter((code) => !codes.includes(code));
        return (
          <fieldset key={module} className="min-w-0">
            <label className="flex cursor-pointer items-center gap-2.5 border-b border-slate-200 pb-1.5 font-semibold">
              <input
                type="checkbox"
                className="h-4 w-4 accent-slate-900"
                checked={ticked === codes.length}
                ref={(box) => {
                  if (box) box.indeterminate = ticked > 0 && ticked < codes.length;
                }}
                onChange={() => onChange(ticked === codes.length ? others : [...others, ...codes])}
              />
              {MODULE_NAMES[module]}
              <span className="ml-auto text-xs font-normal text-slate-500">
                {ticked} / {codes.length}
              </span>
            </label>
            {codes.map((code) => (
              <label key={code} className="flex cursor-pointer items-start gap-2.5 py-1.5 text-xs">
                <input
                  type="checkbox"
                  className="h-4 w-4 shrink-0 accent-slate-900"
                  checked={chosen.includes(code)}
                  onChange={() => onChange(togglePermission(chosen, code))}
                />
                {PERMISSION_LABELS[code] ?? code}
              </label>
            ))}
          </fieldset>
        );
      })}
    </div>
  );
}

/** Creates a manager, or changes the features of one. */
function ManagerForm({ manager, data, onSaved }: {
  manager: Manager | null;
  data: PageData;
  onSaved: (login?: NewLogin) => void;
}) {
  const { tenant } = useAuth();
  const { toast } = useToast();
  const [form, setForm] = useState({ ...NEW_MANAGER, password: makePassword() });
  const [scope, setScope] = useState<Scope>(manager?.data_scope ?? 'ALL');
  const [saving, setSaving] = useState(false);
  const [chosen, setChosen] = useState<string[]>(() => {
    const role = data.roles.find((r) => (manager ? r.id === manager.role_id : r.role_name === 'Manager'));
    return (role?.permissions ?? ['chat.use']).filter((code) => tenant!.permissions.includes(code));
  });
  const menu = clientMenu({ ...tenant!, permissions: chosen, dataScope: scope, employeeId: null });

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    const access = { permissions: chosen, dataScope: scope };
    try {
      if (manager) {
        await api.patch(`/core/memberships/${manager.user_id}`, access);
        toast(t('Features saved'), 'success');
        onSaved();
      } else {
        const res = await api.post('/core/memberships', { ...form, ...access });
        if (res.data.existingUser) {
          toast(t('User added. They already had a login, so their password is unchanged.'), 'success');
          onSaved();
        } else {
          onSaved({ name: form.fullName, email: form.email, password: form.password });
        }
      }
    } catch (err) {
      toast(errorMessage(err), 'error');
      setSaving(false);
    }
  };

  return (
    <form onSubmit={save} className="space-y-5">
      {!manager && (
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label={t('Full Name')}>
            <input
              required
              minLength={2}
              value={form.fullName}
              onChange={(e) => setForm({ ...form, fullName: e.target.value })}
              className={inputClass}
            />
          </Field>
          <Field label={t('Email')}>
            <input
              type="email"
              required
              autoComplete="off"
              value={form.email}
              onChange={(e) => setForm({ ...form, email: e.target.value })}
              className={inputClass}
            />
          </Field>
          <div className="sm:col-span-2">
            <PasswordField value={form.password} onChange={(password) => setForm({ ...form, password })} />
          </div>
        </div>
      )}

      <div>
        <Field label={t('Which people can they see?')}>
          <select value={scope} onChange={(e) => setScope(e.target.value as Scope)} className={inputClass}>
            {Object.entries(SCOPES).map(([value, label]) => (
              <option key={value} value={value}>{label}</option>
            ))}
          </select>
        </Field>
        {scope !== 'ALL' && (
          <p className="mt-1.5 text-xs text-slate-500">
            {t('Link this login on the profile of the employee, or they see nobody. Payroll needs "The whole business".')}
          </p>
        )}
      </div>

      <section>
        <h3 className="mb-3 font-semibold">{t('Tick what this manager can see and do')}</h3>
        <FeatureTicks features={data.features} chosen={chosen} onChange={setChosen} />
      </section>

      <section className="metal rounded-xl border border-slate-200 p-4">
        <h3 className="mb-2 text-xs font-semibold text-slate-500">{t('Their menu will show')}</h3>
        <div className="flex flex-wrap gap-x-4 gap-y-2 text-xs">
          {menu.flatMap((group) => group.items).map((item) => (
            <span key={item.to} className="flex items-center gap-1.5">
              <item.icon className="h-3.5 w-3.5 text-slate-500" /> {item.label}
            </span>
          ))}
        </div>
      </section>

      <button type="submit" disabled={saving || chosen.length === 0} className={`w-full ${primaryButton}`}>
        {manager ? t('Save features') : t('Create manager')}
      </button>
    </form>
  );
}

export function ManagersPage() {
  const { tenant } = useAuth();
  const { toast } = useToast();
  const [data, setData] = useState<PageData | null>(null);
  const [editing, setEditing] = useState<Manager | 'new' | null>(null);
  const [resetting, setResetting] = useState<Manager | null>(null);
  const [newLogin, setNewLogin] = useState<NewLogin | null>(null);

  const load = async () => {
    try {
      const [members, roles, features, plan] = await Promise.all(
        ['memberships', 'roles', 'permissions', 'plan'].map((path) => api.get(`/core/${path}`))
      );
      setData({
        managers: members.data.filter((m: Manager) => m.is_manager),
        roles: roles.data,
        // Nobody can give a feature that they do not have.
        features: features.data.filter((f: { code: string }) => tenant!.permissions.includes(f.code)),
        plan: plan.data,
      });
    } catch (err) {
      toast(errorMessage(err), 'error');
    }
  };
  useEffect(() => {
    load();
  }, []);

  const setStatus = async (manager: Manager, accountStatus: string) => {
    try {
      await api.patch(`/core/memberships/${manager.user_id}`, { accountStatus });
      load();
    } catch (err) {
      toast(errorMessage(err), 'error');
    }
  };

  if (!data) return <SkeletonRows />;
  const featuresOf = (manager: Manager) => {
    const has = data.roles.find((r) => r.id === manager.role_id)?.permissions ?? [];
    return data.features.filter((f) => has.includes(f.code));
  };

  return (
    <div>
      <PageHeader
        title={t('Managers')}
        subtitle={t('Create a login for each manager and tick the features they can see')}
        actions={
          <button onClick={() => setEditing('new')} className={primaryButton}>
            <UserPlus className="h-4 w-4" /> {t('Create manager')}
          </button>
        }
      />
      <Card className="mb-4 max-w-sm p-4">
        <UsageBar
          label={t('Manager logins, with the main account')}
          used={data.plan.manager_logins}
          max={data.plan.max_managers}
        />
      </Card>

      {data.managers.length === 0 ? (
        <EmptyState
          icon={UserCog}
          title={t('No managers yet')}
          description={t('Create a login for each manager and tick the features they can see')}
        />
      ) : (
        <Table headings={[t('Manager'), t('Features'), t('Login'), '']}>
          {data.managers.map((manager) => {
            const features = featuresOf(manager);
            const isActive = manager.account_status === 'ACTIVE';
            return (
              <tr key={manager.user_id}>
                <td className="px-4 py-3">
                  <p className="font-medium text-slate-900">{manager.full_name}</p>
                  <p className="text-slate-500">{manager.email}</p>
                  <p className="text-slate-500">
                    {t('Last login')}: {formatInTimezone(manager.last_login_at, tenant?.timezone)}
                  </p>
                </td>
                <td className="px-4 py-3">
                  <div className="flex flex-wrap gap-1">
                    {Object.keys(MODULE_NAMES).map((module) => {
                      const count = features.filter((f) => f.module_code === module).length;
                      return count > 0 && <Badge key={module}>{`${MODULE_NAMES[module]} ${count}`}</Badge>;
                    })}
                  </div>
                  <p className="mt-1 text-slate-500">
                    {t('Can see')}: {SCOPES[manager.data_scope]}
                  </p>
                </td>
                <td className="px-4 py-3">
                  <label className="flex cursor-pointer items-center gap-2 whitespace-nowrap">
                    <input
                      type="checkbox"
                      className="h-4 w-4 accent-slate-900"
                      checked={isActive}
                      onChange={() => setStatus(manager, isActive ? 'INACTIVE' : 'ACTIVE')}
                    />
                    {isActive ? t('On') : t('Off')}
                  </label>
                </td>
                <td className="px-4 py-3">
                  <div className="flex justify-end gap-2">
                    <button onClick={() => setEditing(manager)} className={plainButton}>
                      <SlidersHorizontal className="h-4 w-4" /> {t('Features')}
                    </button>
                    <button
                      onClick={() => setResetting(manager)}
                      aria-label={`${t('New password')}: ${manager.full_name}`}
                      title={t('New password')}
                      className={plainButton}
                    >
                      <KeyRound className="h-4 w-4" />
                    </button>
                  </div>
                </td>
              </tr>
            );
          })}
        </Table>
      )}

      <Modal
        open={Boolean(editing)}
        onClose={() => setEditing(null)}
        title={editing && editing !== 'new' ? editing.full_name : t('Create manager')}
        maxWidth="max-w-3xl"
      >
        {editing && (
          <ManagerForm
            key={editing === 'new' ? 'new' : editing.user_id}
            manager={editing === 'new' ? null : editing}
            data={data}
            onSaved={(login) => {
              setEditing(null);
              if (login) setNewLogin(login);
              load();
            }}
          />
        )}
      </Modal>
      <LoginReady login={newLogin} onClose={() => setNewLogin(null)} />
      <ResetPassword person={resetting} onClose={() => setResetting(null)} />
    </div>
  );
}
