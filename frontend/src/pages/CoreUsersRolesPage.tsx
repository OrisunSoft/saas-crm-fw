import React, { useEffect, useState } from 'react';
import { api, errorMessage } from '../lib/api';
import { useToast } from '../context/ToastContext';
import { LoginReady, makePassword, NewLogin, PasswordField, ResetPassword } from '../components/LoginCard';
import {
  Card, Field, inputClass, Modal, PageHeader, plainButton, primaryButton, UsageBar,
} from '../components/ui';
import { formatBytes } from '../lib/format';
import { MODULE_NAMES, PERMISSION_LABELS, SCOPES } from '../lib/permissions';
import { Eye, EyeOff, KeyRound, MessageCircle, Pencil, Shield, UserPlus } from 'lucide-react';
import { t, tCode } from '../lib/i18n';

interface PlanUsage {
  max_users: number;
  max_managers: number;
  storage_limit_mb: number;
  active_logins: number;
  manager_logins: number;
  file_bytes: number;
}

interface MemberRow {
  user_id: number;
  role_id: number;
  full_name: string;
  email: string;
  data_scope: string;
  account_status: string;
}

interface RoleRow {
  id: number;
  /** Set when the role belongs to one manager. The Managers page changes those. */
  user_id: number | null;
  role_name: string;
  description: string | null;
  is_system: boolean | number;
  permissions: string[];
}

const NEW_PERSON = { fullName: '', email: '', password: '', roleId: '', dataScope: 'TEAM' };

export function CoreUsersRolesPage() {
  const { toast } = useToast();
  const [tab, setTab] = useState<'users' | 'pending' | 'roles' | 'credentials'>('users');
  const [memberships, setMemberships] = useState<MemberRow[]>([]);
  const [pendingSignups, setPendingSignups] = useState<Record<string, unknown>[]>([]);
  const [companyCode, setCompanyCode] = useState<string>('');
  const [credentials, setCredentials] = useState<Record<string, unknown>[]>([]);
  const [revealedIds, setRevealedIds] = useState<Record<number, boolean>>({});
  const [editingCred, setEditingCred] = useState<Record<string, unknown> | null>(null);
  const [credForm, setCredForm] = useState({ email: '', phone: '', password: '' });
  const [allRoles, setAllRoles] = useState<RoleRow[]>([]);
  const roles = allRoles.filter((r) => !r.user_id);
  const [allPerms, setAllPerms] = useState<{ code: string; module_code: string }[]>([]);

  const [plan, setPlan] = useState<PlanUsage | null>(null);

  const [inviteOpen, setInviteOpen] = useState(false);
  const [inviteForm, setInviteForm] = useState(NEW_PERSON);
  const [newLogin, setNewLogin] = useState<NewLogin | null>(null);
  const [resetting, setResetting] = useState<MemberRow | null>(null);

  const [roleOpen, setRoleOpen] = useState(false);
  const [roleName, setRoleName] = useState('');

  const loadData = async () => {
    try {
      const [mRes, rRes, pRes, planRes, cRes, limRes, pendRes] = await Promise.all([
        api.get('/core/memberships'),
        api.get('/core/roles'),
        api.get('/core/permissions'),
        api.get('/core/plan'),
        api.get('/core/credentials').catch(() => ({ data: [] })),
        api.get('/core/login-limits').catch(() => ({ data: null })),
        api.get('/core/pending-signups').catch(() => ({ data: [] })),
      ]);
      setMemberships(mRes.data);
      setAllRoles(rRes.data);
      setAllPerms(pRes.data);
      setPlan(planRes.data);
      setCredentials(cRes.data || []);
      if (limRes.data?.companyCode) setCompanyCode(limRes.data.companyCode);
      setPendingSignups(pendRes.data || []);
    } catch {
      toast(t('Failed to load users and roles'), 'error');
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const handleInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await api.post('/core/memberships', {
        ...inviteForm,
        roleId: Number(inviteForm.roleId),
      });
      if (res.data.existingUser) {
        toast(t('User added. They already had a login, so their password is unchanged.'), 'success');
      } else {
        const { fullName: name, email, password } = inviteForm;
        setNewLogin({ name, email, password });
      }
      setInviteOpen(false);
      loadData();
    } catch (err: unknown) {
      toast(errorMessage(err, t('Failed to add user')), 'error');
    }
  };

  const openInvite = () => {
    // Most new logins are for managers, so that role is chosen first.
    const manager = roles.find((r) => r.role_name === 'Manager');
    setInviteForm({ ...NEW_PERSON, password: makePassword(), roleId: manager ? String(manager.id) : '' });
    setInviteOpen(true);
  };

  const updateMember = async (userId: unknown, change: Record<string, unknown>) => {
    try {
      await api.patch(`/core/memberships/${userId}`, change);
      toast(t('User updated'), 'success');
      loadData();
    } catch (err) {
      toast(errorMessage(err, t('Failed to update user')), 'error');
    }
  };

  const toggleRolePermission = async (role: RoleRow, permCode: string) => {
    const exists = role.permissions.includes(permCode);
    const updated = exists
      ? role.permissions.filter((p) => p !== permCode)
      : [...role.permissions, permCode];

    try {
      await api.put(`/core/roles/${role.id}/permissions`, { permissions: updated });
      toast(t('Permissions updated'), 'success');
      loadData();
    } catch (err) {
      toast(errorMessage(err, t('Failed to update permissions')), 'error');
    }
  };

  return (
    <div>
      <PageHeader
        title={t('Logins & Access')}
        subtitle={t('Create logins for managers and staff, and choose what each role may do')}
        actions={
          <div className="flex gap-2">
            <button onClick={() => setRoleOpen(true)} className={plainButton}>
              <Shield className="w-4 h-4" /> {t('New Role')}
            </button>
            <button onClick={openInvite} className={primaryButton}>
              <UserPlus className="w-4 h-4" /> {t('Create login')}
            </button>
          </div>
        }
      />

      {plan && (
        <Card className="p-4 mb-4 space-y-3">
          {companyCode && (
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2.5 text-xs">
              <span className="text-slate-600">
                {t('Company Invite Code (for Employee Self-Signup):')}{' '}
                <strong className="font-mono bg-slate-100 px-2 py-0.5 rounded text-slate-900">{companyCode}</strong>
              </span>
              <span className="text-slate-500">
                {t('Logins Used: {used} / {max}', { used: plan.active_logins, max: plan.max_users })}
              </span>
            </div>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <UsageBar label={t('Active logins')} used={plan.active_logins} max={plan.max_users} />
            <UsageBar label={t('Manager logins')} used={plan.manager_logins} max={plan.max_managers} />
            <UsageBar
              label={t('File storage')}
              used={plan.file_bytes}
              max={plan.storage_limit_mb * 1024 * 1024}
              format={formatBytes}
            />
          </div>
        </Card>
      )}

      <div className="flex flex-wrap gap-1 bg-white border border-slate-200 p-1 rounded-lg w-fit mb-4">
        <button
          onClick={() => setTab('users')}
          className={`px-3 py-1.5 rounded-md text-xs font-medium ${
            tab === 'users' ? 'bg-slate-900 text-white' : 'text-slate-600'
          }`}
        >
          {t('Logins')} ({memberships.length})
        </button>
        <button
          onClick={() => setTab('pending')}
          className={`px-3 py-1.5 rounded-md text-xs font-medium ${
            tab === 'pending' ? 'bg-slate-900 text-white' : 'text-slate-600'
          }`}
        >
          {t('Pending Signups')} ({pendingSignups.length})
        </button>
        <button
          onClick={() => setTab('roles')}
          className={`px-3 py-1.5 rounded-md text-xs font-medium ${
            tab === 'roles' ? 'bg-slate-900 text-white' : 'text-slate-600'
          }`}
        >
          {t('What roles may do')} ({roles.length})
        </button>
        <button
          onClick={() => setTab('credentials')}
          className={`px-3 py-1.5 rounded-md text-xs font-medium ${
            tab === 'credentials' ? 'bg-slate-900 text-white' : 'text-slate-600'
          }`}
        >
          {t('IDs & Passwords')} ({credentials.length})
        </button>
      </div>

      {tab === 'pending' ? (
        <Card className="p-4">
          {pendingSignups.length === 0 ? (
            <p className="text-xs text-slate-500 py-6 text-center">{t('No pending employee signups.')}</p>
          ) : (
            <div className="divide-y divide-slate-100">
              {pendingSignups.map((p) => (
                <div key={String(p.membership_id)} className="py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
                  <div className="flex items-center gap-3">
                    {p.profile_photo ? (
                      <img src={String(p.profile_photo)} alt="" className="h-10 w-10 rounded-full object-cover border" />
                    ) : (
                      <div className="h-10 w-10 rounded-full bg-slate-100 flex items-center justify-center font-semibold text-slate-600">
                        {String(p.full_name || 'E')[0]}
                      </div>
                    )}
                    <div>
                      <p className="font-semibold text-slate-900">{String(p.full_name)} · {String(p.employee_code || '')}</p>
                      <p className="text-slate-500">{String(p.email)} {p.phone ? `· ${String(p.phone)}` : ''}</p>
                      {Boolean(p.id_proof_type || p.id_proof_number) && (
                        <p className="text-[11px] text-slate-500">
                          KYC: {String(p.id_proof_type || '')} {String(p.id_proof_number || '')}
                        </p>
                      )}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          await api.post(`/core/pending-signups/${p.membership_id}/approve`);
                          toast(t('Employee approved & activated'), 'success');
                          void loadData();
                        } catch (err) {
                          toast(errorMessage(err, t('Could not approve')), 'error');
                        }
                      }}
                      className="rounded-lg bg-slate-900 px-3 py-1.5 font-medium text-white hover:bg-slate-800"
                    >
                      {t('Accept')}
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          await api.post(`/core/pending-signups/${p.membership_id}/reject`);
                          toast(t('Signup rejected'), 'info');
                          void loadData();
                        } catch (err) {
                          toast(errorMessage(err), 'error');
                        }
                      }}
                      className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-1.5 font-medium text-rose-700 hover:bg-rose-100"
                    >
                      {t('Reject')}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>
      ) : tab === 'users' ? (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-500 uppercase text-2xs">
                  <th className="px-4 py-3">{t('User')}</th>
                  <th className="px-4 py-3">{t('Role')}</th>
                  <th className="px-4 py-3">{t('Can see')}</th>
                  <th className="px-4 py-3">{t('Status')}</th>
                  <th className="px-4 py-3" />
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {memberships.map((m) => (
                  <tr key={String(m.user_id)}>
                    <td className="px-4 py-3">
                      <p className="font-medium text-slate-900">{String(m.full_name)}</p>
                      <p className="text-slate-500">{String(m.email)}</p>
                    </td>
                    <td className="px-4 py-3">
                      <select
                        value={String(m.role_id)}
                        aria-label={t('Role')}
                        onChange={(e) => updateMember(m.user_id, { roleId: Number(e.target.value) })}
                        className="border border-slate-200 rounded-md px-2 py-1 bg-white"
                      >
                        {!roles.some((r) => r.id === m.role_id) && (
                          <option value={m.role_id}>{t('Manager with own features')}</option>
                        )}
                        {roles.map((r) => (
                          <option key={r.id} value={r.id}>
                            {r.role_name}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="px-4 py-3">
                      <select
                        value={String(m.data_scope)}
                        aria-label={t('Can see')}
                        onChange={(e) => updateMember(m.user_id, { dataScope: e.target.value })}
                        className="border border-slate-200 rounded-md px-2 py-1 bg-white"
                      >
                        {Object.entries(SCOPES).map(([scope, label]) => (
                          <option key={scope} value={scope}>{label}</option>
                        ))}
                      </select>
                    </td>
                    <td className="px-4 py-3">
                      <select
                        value={String(m.account_status)}
                        aria-label={t('Login status')}
                        onChange={(e) => updateMember(m.user_id, { accountStatus: e.target.value })}
                        className="border border-slate-200 rounded-md px-2 py-1 bg-white"
                      >
                        <option value="ACTIVE">{tCode('ACTIVE')}</option>
                        <option value="INACTIVE">{tCode('INACTIVE')}</option>
                        <option value="PENDING">{tCode('PENDING')}</option>
                        <option value="REJECTED">{tCode('REJECTED')}</option>
                      </select>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <button onClick={() => setResetting(m)} className={plainButton}>
                        <KeyRound className="w-4 h-4" /> {t('New password')}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      ) : tab === 'credentials' ? (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-500 uppercase text-2xs">
                  <th className="px-4 py-3">{t('Person')}</th>
                  <th className="px-4 py-3">{t('Contact / Username')}</th>
                  <th className="px-4 py-3">{t('Email')}</th>
                  <th className="px-4 py-3">{t('Password')}</th>
                  <th className="px-4 py-3 text-right">{t('Actions')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {credentials.map((c) => {
                  const uid = Number(c.user_id);
                  const shown = Boolean(revealedIds[uid]);
                  const phone = String(c.phone || c.employee_phone || '');
                  const pass = c.plain_password ? String(c.plain_password) : '';
                  const digits = phone.replace(/\D/g, '');
                  const waPhone = digits.length === 10 ? `91${digits}` : digits;
                  const waText = encodeURIComponent(
                    `Hello ${String(c.full_name)},\nYour login details for ${window.location.origin}/login:\nUsername / Contact: ${phone || String(c.email)}\nPassword: ${pass || '(Use your password)'}`
                  );
                  return (
                    <tr key={uid}>
                      <td className="px-4 py-3">
                        <p className="font-medium text-slate-900">{String(c.full_name)}</p>
                        <p className="text-[11px] text-slate-500">{String(c.role_name)}</p>
                      </td>
                      <td className="px-4 py-3 font-mono">{phone || '—'}</td>
                      <td className="px-4 py-3 font-mono">{String(c.email)}</td>
                      <td className="px-4 py-3">
                        {pass ? (
                          <div className="inline-flex items-center gap-1.5">
                            <span className="font-mono">{shown ? pass : '••••••••'}</span>
                            <button
                              type="button"
                              onClick={() => setRevealedIds((p) => ({ ...p, [uid]: !p[uid] }))}
                              className="p-1 text-slate-500 hover:text-slate-900"
                              title={shown ? t('Hide') : t('Show')}
                            >
                              {shown ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                            </button>
                          </div>
                        ) : (
                          <span className="text-slate-400">{t('Not stored (click Edit to set)')}</span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              setEditingCred(c);
                              setCredForm({
                                email: String(c.email || ''),
                                phone,
                                password: '',
                              });
                            }}
                            className={plainButton}
                          >
                            <Pencil className="h-3.5 w-3.5" /> {t('Edit / Change')}
                          </button>
                          {waPhone && (
                            <a
                              href={`https://wa.me/${waPhone}?text=${waText}`}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-1 rounded-md border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 text-xs font-medium text-emerald-700 hover:bg-emerald-100"
                            >
                              <MessageCircle className="h-3.5 w-3.5" /> {t('WhatsApp')}
                            </a>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Card>
      ) : (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-500 uppercase text-2xs">
                  <th className="px-4 py-3">{t('Permission')}</th>
                  {roles.map((r) => (
                    <th key={r.id} className="px-4 py-3 text-center">
                      {r.role_name}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {allPerms.map((p, i) => (
                  <React.Fragment key={p.code}>
                    {p.module_code !== allPerms[i - 1]?.module_code && (
                      <tr className="bg-slate-50">
                        <th colSpan={roles.length + 1} className="px-4 py-2 text-left font-semibold">
                          {MODULE_NAMES[p.module_code]}
                        </th>
                      </tr>
                    )}
                    <tr className="hover:bg-slate-50">
                      <td className="px-4 py-2.5">{PERMISSION_LABELS[p.code] ?? p.code}</td>
                      {roles.map((r) => (
                        <td key={r.id} className="px-4 py-2.5 text-center">
                          <input
                            type="checkbox"
                            checked={r.permissions.includes(p.code)}
                            disabled={Boolean(r.is_system)}
                            aria-label={`${r.role_name}: ${PERMISSION_LABELS[p.code] ?? p.code}`}
                            onChange={() => toggleRolePermission(r, p.code)}
                          />
                        </td>
                      ))}
                    </tr>
                  </React.Fragment>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      <Modal open={inviteOpen} onClose={() => setInviteOpen(false)} title={t('Create login')}>
        <form onSubmit={handleInvite} className="space-y-4">
          <Field label={t('Full Name')}>
            <input
              required
              minLength={2}
              value={inviteForm.fullName}
              onChange={(e) => setInviteForm({ ...inviteForm, fullName: e.target.value })}
              className={inputClass}
            />
          </Field>
          <Field label={t('Email')}>
            <input
              type="email"
              required
              autoComplete="off"
              value={inviteForm.email}
              onChange={(e) => setInviteForm({ ...inviteForm, email: e.target.value })}
              className={inputClass}
            />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label={t('Role')}>
              <select
                required
                value={inviteForm.roleId}
                onChange={(e) => setInviteForm({ ...inviteForm, roleId: e.target.value })}
                className={inputClass}
              >
                <option value="">{t('Select role...')}</option>
                {roles.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.role_name}
                  </option>
                ))}
              </select>
            </Field>
            <Field label={t('Can see')}>
              <select
                value={inviteForm.dataScope}
                onChange={(e) => setInviteForm({ ...inviteForm, dataScope: e.target.value })}
                className={inputClass}
              >
                {Object.entries(SCOPES).map(([scope, label]) => (
                  <option key={scope} value={scope}>{label}</option>
                ))}
              </select>
            </Field>
          </div>
          <p className="text-xs text-slate-500">
            {t('For "Their own team" or "Their branch", link this login on the profile of the employee. A kiosk needs "The whole business".')}
          </p>
          <PasswordField
            value={inviteForm.password}
            onChange={(password) => setInviteForm({ ...inviteForm, password })}
          />
          <button type="submit" className={`w-full ${primaryButton}`}>
            {t('Create login')}
          </button>
        </form>
      </Modal>

      <LoginReady login={newLogin} onClose={() => setNewLogin(null)} />
      <ResetPassword person={resetting} onClose={() => setResetting(null)} />

      <Modal open={roleOpen} onClose={() => setRoleOpen(false)} title={t('Create Custom Role')}>
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            try {
              await api.post('/core/roles', { roleName });
              toast(t('Role created'), 'success');
              setRoleName('');
              setRoleOpen(false);
              loadData();
            } catch (err) {
              toast(errorMessage(err), 'error');
            }
          }}
          className="space-y-3 text-xs"
        >
          <div>
            <label className="block font-medium mb-1">{t('Role Name')}</label>
            <input
              required
              value={roleName}
              onChange={(e) => setRoleName(e.target.value)}
              placeholder={t('e.g. Plant Supervisor')}
              className="w-full border border-slate-200 rounded-lg px-3 py-2"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setRoleOpen(false)} className="px-3 py-2 border border-slate-200 rounded-lg">
              {t('Cancel')}
            </button>
            <button type="submit" className="px-4 py-2 bg-slate-900 text-white rounded-lg font-medium">
              {t('Create')}
            </button>
          </div>
        </form>
      </Modal>

      <Modal
        open={Boolean(editingCred)}
        onClose={() => setEditingCred(null)}
        title={t('Edit ID & Password: {name}', { name: String(editingCred?.full_name || '') })}
      >
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (!editingCred) return;
            try {
              await api.patch(`/core/credentials/${editingCred.user_id}`, {
                email: credForm.email.trim(),
                phone: credForm.phone.trim() || null,
                ...(credForm.password.trim() ? { password: credForm.password.trim() } : {}),
              });
              toast(t('Credentials updated'), 'success');
              setEditingCred(null);
              loadData();
            } catch (err) {
              toast(errorMessage(err, t('Failed to update credentials')), 'error');
            }
          }}
          className="space-y-3 text-xs"
        >
          <div>
            <label className="mb-1 block font-medium text-slate-700">{t('Contact Phone (Username)')}</label>
            <input
              value={credForm.phone}
              onChange={(e) => setCredForm({ ...credForm, phone: e.target.value })}
              placeholder="9876543210"
              className="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono"
            />
          </div>
          <div>
            <label className="mb-1 block font-medium text-slate-700">{t('Email')}</label>
            <input
              type="email"
              required
              value={credForm.email}
              onChange={(e) => setCredForm({ ...credForm, email: e.target.value })}
              className="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono"
            />
          </div>
          <div>
            <label className="mb-1 block font-medium text-slate-700">
              {t('New Password (leave blank to keep current)')}
            </label>
            <input
              minLength={6}
              value={credForm.password}
              onChange={(e) => setCredForm({ ...credForm, password: e.target.value })}
              placeholder="••••••••"
              className="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setEditingCred(null)}
              className="rounded-lg border border-slate-200 px-3 py-2"
            >
              {t('Cancel')}
            </button>
            <button type="submit" className="rounded-lg bg-slate-900 px-4 py-2 font-medium text-white">
              {t('Save Changes')}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
