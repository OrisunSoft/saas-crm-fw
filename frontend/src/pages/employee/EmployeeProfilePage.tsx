import React, { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { api, errorMessage, resolveFileUrl } from '../../lib/api';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { EmployeeCard } from '../../components/EmployeeCard';
import { Badge, Card, ConfirmDialog, Modal, PageHeader } from '../../components/ui';
import { formatInTimezone } from '../../lib/format';
import { Check, FileUp, Trash2, UserPlus, X } from 'lucide-react';
import { t, tCode } from '../../lib/i18n';

export function EmployeeProfilePage() {
  const { id } = useParams();
  const { tenant, hasModule, hasPermission } = useAuth();
  const canManage = hasPermission('employee.manage');
  const [shifts, setShifts] = useState<{ id: number; shift_name: string }[]>([]);
  const [members, setMembers] = useState<Record<string, unknown>[]>([]);
  const { toast } = useToast();
  const [tab, setTab] = useState<'overview' | 'documents' | 'contacts' | 'history'>('overview');
  const [data, setData] = useState<{
    employee: Record<string, unknown>;
    documents: Record<string, unknown>[];
    emergencyContacts: Record<string, unknown>[];
    statusHistory: Record<string, unknown>[];
  } | null>(null);

  const [statusModal, setStatusModal] = useState(false);
  const [statusForm, setStatusForm] = useState({ newStatus: 'ACTIVE', reason: '' });

  const [loginModal, setLoginModal] = useState(false);
  const [loginForm, setLoginForm] = useState({ email: '', password: '', allowKiosk: false });
  const [creatingLogin, setCreatingLogin] = useState(false);

  const [contactModal, setContactModal] = useState(false);
  const [contactForm, setContactForm] = useState({
    contactName: '',
    relationship: '',
    phone: '',
    alternatePhone: '',
  });

  const [docFile, setDocFile] = useState<File | null>(null);
  const [docType, setDocType] = useState('Aadhaar / PAN');
  const [deleteDocTarget, setDeleteDocTarget] = useState<Record<string, unknown> | null>(null);
  const [deletingDoc, setDeletingDoc] = useState(false);

  const load = async () => {
    const res = await api.get(`/employees/${id}`);
    setData(res.data);
    setStatusForm((f) => ({ ...f, newStatus: String(res.data.employee.employment_status) }));
  };

  useEffect(() => {
    load();
    if (canManage) {
      api.get('/core/memberships').then((res) => setMembers(res.data));
      api.get('/core/shifts').then((res) => setShifts(res.data));
    }
  }, [id]);

  const change = async (body: Record<string, number>, saved: string) => {
    try {
      await api.patch(`/employees/${id}`, body);
      toast(saved, 'success');
      load();
    } catch (err) {
      toast(errorMessage(err), 'error');
    }
  };

  if (!data) return <div className="p-6 text-xs text-slate-500">{t('Loading profile...')}</div>;
  const emp = data.employee;

  return (
    <div>
      <PageHeader
        title={String(emp.full_name)}
        subtitle={`${String(emp.employee_code)} • ${String(emp.branch_name || 'No branch')} • ${String(
          emp.department_name || 'No department'
        )}`}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant={emp.employment_status === 'ACTIVE' ? 'emerald' : 'amber'}>
              {String(emp.employment_status)}
            </Badge>
            {hasModule('employee') && canManage && (
              <button
                onClick={() => setStatusModal(true)}
                className="px-3 py-1.5 border border-slate-200 bg-white rounded-lg text-xs font-medium hover:bg-slate-50"
              >
                {t('Change Status')}
              </button>
            )}
          </div>
        }
      />

      <div className="flex flex-wrap gap-1 bg-white border border-slate-200 p-1 rounded-lg w-fit mb-4">
        {(hasModule('employee')
          ? (['overview', 'documents', 'contacts', 'history'] as const)
          : (['overview', 'contacts'] as const)
        ).map((name) => (
          <button
            key={name}
            onClick={() => setTab(name)}
            className={`px-3 py-1.5 rounded-md text-xs font-medium capitalize ${
              tab === name ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            {name === 'contacts' ? t('Emergency Contacts') : name === 'history' ? t('Status History') : tCode(name)}
          </button>
        ))}
      </div>

      {tab === 'overview' && (
        <div className="grid grid-cols-[minmax(0,1fr)] gap-4 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] items-start">
          <EmployeeCard employeeId={Number(id)} onChanged={load} />
          <Card className="p-5 text-xs">
            <h3 className="font-semibold text-slate-900 mb-3">{t('Job Details')}</h3>
            <dl className="space-y-2">
              <div className="flex justify-between py-1 border-b border-slate-100">
                <dt className="text-slate-500">{t('Employment Type')}</dt>
                <dd className="font-medium">{tCode(emp.employment_type)}</dd>
              </div>
              <div className="flex justify-between py-1 border-b border-slate-100">
                <dt className="text-slate-500">{t('Work Location')}</dt>
                <dd className="font-medium">{String(emp.work_location || '—')}</dd>
              </div>
              <div className="flex justify-between py-1 border-b border-slate-100">
                <dt className="text-slate-500">{t('Position')}</dt>
                <dd className="font-medium">{String(emp.designation_name || '—')}</dd>
              </div>
              <div className="flex justify-between items-center py-1 border-b border-slate-100">
                <dt className="text-slate-500">{t('Shift')}</dt>
                <dd className="font-medium">
                  {canManage ? (
                    <select
                      value={String(emp.shift_id ?? '')}
                      aria-label={t('Shift')}
                      onChange={(e) =>
                        change({ shiftId: Number(e.target.value) }, t('Shift changed'))
                      }
                      className="border border-slate-200 rounded-md px-2 py-1 bg-white"
                    >
                      <option value="" disabled>{t('Choose a shift')}</option>
                      {shifts.map((s) => (
                        <option key={s.id} value={s.id}>{s.shift_name}</option>
                      ))}
                    </select>
                  ) : (
                    String(emp.shift_name || '—')
                  )}
                </dd>
              </div>
              <div className="flex justify-between items-center py-1">
                <dt className="text-slate-500">{t('App Login')}</dt>
                <dd className="min-w-0 break-words pl-3 text-right font-medium">
                  {emp.user_id || !canManage ? (
                    String(emp.user_email || '—')
                  ) : (
                    <div className="flex flex-wrap items-center justify-end gap-2">
                      <select
                        value=""
                        aria-label={t('Link an app login')}
                        onChange={(e) => change({ userId: Number(e.target.value) }, t('Login linked'))}
                        className="border border-slate-200 rounded-md px-2 py-1 bg-white"
                      >
                        <option value="">{t('Link a login...')}</option>
                        {members.map((m) => (
                          <option key={String(m.user_id)} value={String(m.user_id)}>
                            {String(m.full_name)}
                          </option>
                        ))}
                      </select>
                      {hasPermission('users.manage') && (
                        <button
                          type="button"
                          onClick={() => {
                            setLoginForm({
                              email: String(emp.email || ''),
                              password: Math.random().toString(36).slice(-8) + 'A1!',
                              allowKiosk: false,
                            });
                            setLoginModal(true);
                          }}
                          className="inline-flex items-center gap-1 rounded-md bg-slate-900 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-slate-800"
                        >
                          <UserPlus className="h-3 w-3" /> {t('Create Login')}
                        </button>
                      )}
                    </div>
                  )}
                </dd>
              </div>
            </dl>
          </Card>
        </div>
      )}

      {tab === 'documents' && (
        <div className="space-y-4">
          {(hasPermission('employee.manage') || Number(id) === tenant?.employeeId) && (
            <Card className="p-4 flex flex-wrap items-center gap-3 text-xs">
              <input
                value={docType}
                onChange={(e) => setDocType(e.target.value)}
                placeholder={t('Document Type')}
                className="border border-slate-200 rounded-lg px-3 py-1.5"
              />
              <input
                type="file"
                onChange={(e) => setDocFile(e.target.files?.[0] || null)}
                className="text-xs"
              />
              <button
                onClick={async () => {
                  if (!docFile) return;
                  const fd = new FormData();
                  fd.append('file', docFile);
                  fd.append('documentType', docType);
                  try {
                    await api.post(`/employees/${id}/documents`, fd);
                    toast(t('Document uploaded'), 'success');
                    setDocFile(null);
                    load();
                  } catch (err) {
                    toast(errorMessage(err, t('Upload failed')), 'error');
                  }
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-slate-900 text-white rounded-lg font-medium"
              >
                <FileUp className="w-3.5 h-3.5" /> {t('Upload KYC')}
              </button>
            </Card>
          )}
          <Card className="overflow-hidden">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-500 uppercase text-2xs">
                  <th className="px-4 py-3">{t('Document')}</th>
                  <th className="px-4 py-3">{t('Type')}</th>
                  <th className="px-4 py-3">{t('Status')}</th>
                  <th className="px-4 py-3 text-right">{t('Actions')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.documents.map((d) => (
                  <tr key={String(d.id)}>
                    <td className="px-4 py-3">
                      <a
                        href={resolveFileUrl(String(d.file_path)) ?? String(d.file_path)}
                        target="_blank"
                        rel="noreferrer"
                        className="font-medium text-slate-900 underline"
                      >
                        {String(d.document_name)}
                      </a>
                    </td>
                    <td className="px-4 py-3">{String(d.document_type)}</td>
                    <td className="px-4 py-3">
                      <Badge
                        variant={
                          d.verification_status === 'VERIFIED'
                            ? 'emerald'
                            : d.verification_status === 'REJECTED'
                            ? 'rose'
                            : 'amber'
                        }
                      >
                        {String(d.verification_status)}
                      </Badge>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex items-center justify-end gap-1.5 whitespace-nowrap">
                        <a
                          href={resolveFileUrl(String(d.file_path)) ?? String(d.file_path)}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                        >
                          {t('View')}
                        </a>
                        <a
                          href={resolveFileUrl(String(d.file_path)) ?? String(d.file_path)}
                          download={String(d.document_name)}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                        >
                          {t('Download')}
                        </a>
                        {hasPermission('employee.documents.verify') && (
                          <>
                            <button
                              onClick={async () => {
                                await api.patch(`/employees/${id}/documents/${d.id}/verify`, {
                                  verificationStatus: 'VERIFIED',
                                });
                                toast(t('Document verified'), 'success');
                                load();
                              }}
                              className="rounded-lg border border-emerald-200 bg-emerald-50 p-1.5 text-emerald-600 hover:bg-emerald-100"
                              title={t('Verify')}
                            >
                              <Check className="w-3.5 h-3.5" />
                            </button>
                            <button
                              onClick={async () => {
                                await api.patch(`/employees/${id}/documents/${d.id}/verify`, {
                                  verificationStatus: 'REJECTED',
                                });
                                toast(t('Document rejected'), 'info');
                                load();
                              }}
                              className="rounded-lg border border-rose-200 bg-rose-50 p-1.5 text-rose-600 hover:bg-rose-100"
                              title={t('Reject')}
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </>
                        )}
                        {(hasPermission('employee.manage') || Number(id) === tenant?.employeeId) && (
                          <button
                            onClick={() => setDeleteDocTarget(d)}
                            className="rounded-lg border border-rose-200 bg-rose-50 p-1.5 text-rose-600 hover:bg-rose-100"
                            title={t('Delete')}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
        </div>
      )}

      {tab === 'contacts' && (
        <div className="space-y-3">
          {hasPermission('employee.manage') && (
            <div className="flex justify-end">
              <button
                onClick={() => setContactModal(true)}
                className="px-3 py-1.5 bg-slate-900 text-white rounded-lg text-xs font-medium"
              >
                {t('+ Add Contact')}
              </button>
            </div>
          )}
          <Card className="divide-y divide-slate-100 text-xs">
            {data.emergencyContacts.map((c) => (
              <div key={String(c.id)} className="p-4 flex items-center justify-between">
                <div>
                  <p className="font-medium text-slate-900">
                    {String(c.contact_name)} ({String(c.relationship)})
                  </p>
                  <p className="text-slate-500">{String(c.phone)}</p>
                </div>
                <button
                  onClick={async () => {
                    await api.delete(`/employees/${id}/emergency-contacts/${c.id}`);
                    load();
                  }}
                  className="p-1.5 text-rose-600 hover:bg-rose-50 rounded"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            ))}
          </Card>
        </div>
      )}

      {tab === 'history' && (
        <Card className="divide-y divide-slate-100 text-xs">
          {data.statusHistory.map((h) => (
            <div key={String(h.id)} className="p-4 flex items-start justify-between">
              <div>
                <p className="font-medium text-slate-900">
                  {tCode(h.previous_status || 'NEW')} → {tCode(h.new_status)}
                </p>
                <p className="text-slate-600 mt-0.5">{String(h.reason || '—')}</p>
              </div>
              <span className="text-slate-400">
                {formatInTimezone(String(h.changed_at), tenant?.timezone)}
              </span>
            </div>
          ))}
        </Card>
      )}

      <Modal open={statusModal} onClose={() => setStatusModal(false)} title={t('Change Employment Status')}>
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            await api.post(`/employees/${id}/status`, statusForm);
            toast(t('Status updated'), 'success');
            setStatusModal(false);
            load();
          }}
          className="space-y-3 text-xs"
        >
          <select
            value={statusForm.newStatus}
            onChange={(e) => setStatusForm({ ...statusForm, newStatus: e.target.value })}
            className="w-full border border-slate-200 rounded-lg px-3 py-2"
          >
            <option value="ACTIVE">{tCode('ACTIVE')}</option>
            <option value="PROBATION">{tCode('PROBATION')}</option>
            <option value="NOTICE_PERIOD">{tCode('NOTICE_PERIOD')}</option>
            <option value="RESIGNED">{tCode('RESIGNED')}</option>
            <option value="TERMINATED">{tCode('TERMINATED')}</option>
          </select>
          <textarea
            required
            value={statusForm.reason}
            onChange={(e) => setStatusForm({ ...statusForm, reason: e.target.value })}
            placeholder={t('Required reason for status change...')}
            className="w-full border border-slate-200 rounded-lg px-3 py-2"
          />
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setStatusModal(false)} className="px-3 py-2 border border-slate-200 rounded-lg">
              {t('Cancel')}
            </button>
            <button type="submit" className="px-4 py-2 bg-slate-900 text-white rounded-lg font-medium">
              {t('Update Status')}
            </button>
          </div>
        </form>
      </Modal>

      <Modal open={contactModal} onClose={() => setContactModal(false)} title={t('Add Emergency Contact')}>
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            await api.post(`/employees/${id}/emergency-contacts`, contactForm);
            toast(t('Contact added'), 'success');
            setContactModal(false);
            load();
          }}
          className="space-y-3 text-xs"
        >
          <input
            required
            value={contactForm.contactName}
            onChange={(e) => setContactForm({ ...contactForm, contactName: e.target.value })}
            placeholder={t('Contact Name')}
            className="w-full border border-slate-200 rounded-lg px-3 py-2"
          />
          <input
            required
            value={contactForm.relationship}
            onChange={(e) => setContactForm({ ...contactForm, relationship: e.target.value })}
            placeholder={t('Relationship (e.g. Spouse, Parent)')}
            className="w-full border border-slate-200 rounded-lg px-3 py-2"
          />
          <input
            required
            value={contactForm.phone}
            onChange={(e) => setContactForm({ ...contactForm, phone: e.target.value })}
            placeholder={t('Phone')}
            className="w-full border border-slate-200 rounded-lg px-3 py-2"
          />
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setContactModal(false)} className="px-3 py-2 border border-slate-200 rounded-lg">
              {t('Cancel')}
            </button>
            <button type="submit" className="px-4 py-2 bg-slate-900 text-white rounded-lg font-medium">
              {t('Save')}
            </button>
          </div>
        </form>
      </Modal>

      <Modal open={loginModal} onClose={() => setLoginModal(false)} title={t('Create Employee Login')}>
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            setCreatingLogin(true);
            try {
              const perms = ['attendance.punch', 'attendance.view', 'leave.apply', 'chat.use'];
              if (loginForm.allowKiosk) perms.push('attendance.kiosk');
              const res = await api.post('/core/memberships', {
                fullName: String(emp.full_name),
                email: loginForm.email.trim(),
                password: loginForm.password,
                permissions: perms,
                dataScope: 'SELF',
              });
              await change({ userId: Number(res.data.userId) }, t('Employee login created & linked'));
              setLoginModal(false);
            } catch (err) {
              toast(errorMessage(err, t('Failed to create employee login')), 'error');
            } finally {
              setCreatingLogin(false);
            }
          }}
          className="space-y-3 text-xs"
        >
          <p className="text-slate-500">
            {t('Includes mobile GPS check-in/out, monthly attendance, payslips, leave requests, and team chat.')}
          </p>
          <div>
            <label className="mb-1 block font-medium text-slate-700">{t('Email')}</label>
            <input
              type="email"
              required
              value={loginForm.email}
              onChange={(e) => setLoginForm({ ...loginForm, email: e.target.value })}
              className="w-full rounded-lg border border-slate-200 px-3 py-2"
            />
          </div>
          <div>
            <label className="mb-1 block font-medium text-slate-700">{t('Password')}</label>
            <input
              required
              minLength={8}
              value={loginForm.password}
              onChange={(e) => setLoginForm({ ...loginForm, password: e.target.value })}
              className="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono"
            />
          </div>
          <label className="flex items-center gap-2 text-slate-700">
            <input
              type="checkbox"
              checked={loginForm.allowKiosk}
              onChange={(e) => setLoginForm({ ...loginForm, allowKiosk: e.target.checked })}
            />
            {t('Also allow Kiosk Screen access')}
          </label>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setLoginModal(false)} className="rounded-lg border border-slate-200 px-3 py-2">
              {t('Cancel')}
            </button>
            <button type="submit" disabled={creatingLogin} className="rounded-lg bg-slate-900 px-4 py-2 font-medium text-white">
              {creatingLogin ? t('Creating...') : t('Create & Link Login')}
            </button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteDocTarget)}
        title={t('Move KYC Document to Recycle Bin?')}
        message={t('"{name}" will be moved to the 7-Day Recycle Bin and can be restored within 7 days.', {
          name: String(deleteDocTarget?.document_name || ''),
        })}
        busy={deletingDoc}
        onCancel={() => setDeleteDocTarget(null)}
        onConfirm={async () => {
          if (!deleteDocTarget) return;
          setDeletingDoc(true);
          try {
            await api.post('/recycle-bin/soft-delete', {
              entityType: 'employee_document',
              entityId: Number(deleteDocTarget.id),
            });
            toast(t('Document moved to 7-Day Recycle Bin'), 'success');
            setDeleteDocTarget(null);
            load();
          } catch (err) {
            toast(errorMessage(err, t('Could not delete document')), 'error');
          } finally {
            setDeletingDoc(false);
          }
        }}
      />
    </div>
  );
}
