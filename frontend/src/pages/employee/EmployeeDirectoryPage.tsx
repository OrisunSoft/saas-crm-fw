import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, errorMessage } from '../../lib/api';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { Avatar } from '../../components/EmployeeCard';
import { Badge, Card, Modal, PageHeader } from '../../components/ui';
import { ChevronLeft, ChevronRight, Plus, Search } from 'lucide-react';
import { ExportButtons } from '../../components/ExportButtons';
import { t, tCode } from '../../lib/i18n';

const PAGE_SIZE = 10;

export function EmployeeDirectoryPage() {
  const { tenant } = useAuth();
  const { toast } = useToast();
  const [employees, setEmployees] = useState<Record<string, unknown>[]>([]);
  const [branches, setBranches] = useState<Record<string, unknown>[]>([]);
  const [departments, setDepartments] = useState<Record<string, unknown>[]>([]);
  const [designations, setDesignations] = useState<Record<string, unknown>[]>([]);
  const [shifts, setShifts] = useState<Record<string, unknown>[]>([]);
  const [members, setMembers] = useState<Record<string, unknown>[]>([]);
  const [q, setQ] = useState('');
  const [branchId, setBranchId] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [page, setPage] = useState(1);

  const [createOpen, setCreateOpen] = useState(false);
  const [createLogin, setCreateLogin] = useState(true);
  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState(() => Math.random().toString(36).slice(-8) + 'A1!');
  const [form, setForm] = useState({
    userId: '',
    employeeCode: '',
    fullName: '',
    phone: '',
    branchId: '',
    departmentId: '',
    designationId: '',
    shiftId: '',
    employmentType: 'FULL_TIME',
    employmentStatus: 'ACTIVE',
    joiningDate: '',
  });

  const load = async () => {
    const params = new URLSearchParams();
    if (q) params.set('q', q);
    if (branchId) params.set('branchId', branchId);
    if (statusFilter) params.set('employmentStatus', statusFilter);

    const [e, b, d, des, s, m] = await Promise.all([
      api.get(`/employees?${params.toString()}`),
      api.get('/core/branches'),
      api.get('/core/departments'),
      api.get('/core/designations'),
      api.get('/core/shifts'),
      api.get('/core/memberships'),
    ]);
    setEmployees(e.data);
    setBranches(b.data);
    setDepartments(d.data);
    setDesignations(des.data);
    setShifts(s.data);
    setMembers(m.data);
    setPage(1);
  };

  useEffect(() => {
    load();
  }, [branchId, statusFilter]);

  return (
    <div>
      <PageHeader
        title={t('Employee Directory')}
        subtitle={t('Manage staff profiles, non-login workers, KYC documents, and status history')}
        actions={
          <div className="flex flex-wrap gap-2">
            <ExportButtons
              name="employee-directory"
              rows={() =>
                employees.map((e) => ({
                Code: e.employee_code,
                Name: e.full_name,
                Phone: e.phone || '',
                Branch: e.branch_name || '',
                Department: e.department_name || '',
                Type: e.employment_type,
                Status: e.employment_status,
              }))
              }
            />
            <button
              onClick={() => setCreateOpen(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-slate-900 text-white rounded-lg text-xs font-medium hover:bg-slate-800"
            >
              <Plus className="w-4 h-4" /> {t('Add Employee')}
            </button>
          </div>
        }
      />

      <Card className="p-4 mb-4">
        <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 text-xs">
          <div className="relative sm:col-span-2">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && load()}
              placeholder={t('Search name, code, phone...')}
              className="w-full border border-slate-200 rounded-lg pl-8 pr-3 py-2"
            />
          </div>
          <select
            value={branchId}
            onChange={(e) => setBranchId(e.target.value)}
            className="border border-slate-200 rounded-lg px-3 py-2"
          >
            <option value="">{t('All Branches')}</option>
            {branches.map((b) => (
              <option key={String(b.id)} value={String(b.id)}>
                {String(b.branch_name)}
              </option>
            ))}
          </select>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="border border-slate-200 rounded-lg px-3 py-2"
          >
            <option value="">{t('All Statuses')}</option>
            <option value="ACTIVE">{tCode('ACTIVE')}</option>
            <option value="PROBATION">{tCode('PROBATION')}</option>
            <option value="NOTICE_PERIOD">{tCode('NOTICE_PERIOD')}</option>
            <option value="RESIGNED">{tCode('RESIGNED')}</option>
            <option value="TERMINATED">{tCode('TERMINATED')}</option>
          </select>
        </div>
      </Card>

      {(() => {
        const totalPages = Math.max(1, Math.ceil(employees.length / PAGE_SIZE));
        const safePage = Math.min(page, totalPages);
        const startIdx = (safePage - 1) * PAGE_SIZE;
        const pageItems = employees.slice(startIdx, startIdx + PAGE_SIZE);
        return (
          <>
            <div
              key={safePage}
              className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 animate-page-in"
            >
              {pageItems.map((e) => (
                <Link key={String(e.id)} to={`/employees/${e.id}`}>
                  <Card className="p-4 hover:border-slate-400 transition-all duration-150 hover:-translate-y-0.5">
                    <div className="flex items-start justify-between gap-3">
                      <Avatar
                        name={String(e.full_name)}
                        photo={e.profile_photo as string | null}
                        className="h-12 w-12 text-sm"
                      />
                      <div className="min-w-0 flex-1">
                        <h3 className="font-semibold text-slate-900 text-sm">{String(e.full_name)}</h3>
                        <p className="text-xs text-slate-500">
                          {String(e.employee_code)} • {e.designation_name ? String(e.designation_name) : tCode(e.employment_type)}
                        </p>
                      </div>
                      <Badge variant={e.employment_status === 'ACTIVE' ? 'emerald' : 'amber'}>
                        {String(e.employment_status)}
                      </Badge>
                    </div>
                    <div className="mt-3 pt-3 border-t border-slate-100 text-xs text-slate-500 flex justify-between">
                      <span>{String(e.department_name || 'No department')}</span>
                      <span>{String(e.phone || 'No phone')}</span>
                    </div>
                  </Card>
                </Link>
              ))}
            </div>

            {employees.length > 0 && (
              <div className="mt-5 flex flex-wrap items-center justify-between gap-3 bg-white border border-slate-200 rounded-xl px-4 py-3 text-xs">
                <span className="text-slate-500">
                  Showing <strong className="text-slate-900">{startIdx + 1}</strong>–
                  <strong className="text-slate-900">
                    {Math.min(startIdx + PAGE_SIZE, employees.length)}
                  </strong>{' '}
                  of <strong className="text-slate-900">{employees.length}</strong> employees
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    disabled={safePage <= 1}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 border border-slate-200 rounded-lg disabled:opacity-40 hover:bg-slate-50"
                  >
                    <ChevronLeft className="w-3.5 h-3.5" /> Prev
                  </button>
                  {Array.from({ length: totalPages }, (_, i) => i + 1).map((pNum) => (
                    <button
                      key={pNum}
                      onClick={() => setPage(pNum)}
                      className={`w-7 h-7 rounded-lg font-medium transition-colors ${
                        pNum === safePage
                          ? 'bg-slate-900 text-white'
                          : 'border border-slate-200 text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      {pNum}
                    </button>
                  ))}
                  <button
                    disabled={safePage >= totalPages}
                    onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 border border-slate-200 rounded-lg disabled:opacity-40 hover:bg-slate-50"
                  >
                    Next <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            )}
          </>
        );
      })()}

      <Modal open={createOpen} onClose={() => setCreateOpen(false)} title={t('Add Employee')}>
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            try {
              let linkedUserId: number | null = form.userId ? Number(form.userId) : null;
              if (createLogin && !linkedUserId) {
                if (!form.phone.trim() && !loginEmail.trim()) {
                  toast(t('Enter Contact Phone or Email for login'), 'error');
                  return;
                }
                const safeCode = form.employeeCode.trim().toLowerCase().replace(/[^a-z0-9]/g, '') || 'emp';
                const mRes = await api.post('/core/memberships', {
                  fullName: form.fullName.trim(),
                  email: loginEmail.trim() || `${safeCode}.t${tenant?.tenantId || 0}@employee.local`,
                  phone: form.phone.trim() || undefined,
                  password: loginPassword,
                  permissions: ['attendance.punch', 'attendance.view', 'leave.apply', 'chat.use'],
                  dataScope: 'SELF',
                });
                linkedUserId = Number(mRes.data.userId);
              }
              await api.post('/employees', {
                ...form,
                userId: linkedUserId,
                branchId: form.branchId ? Number(form.branchId) : null,
                departmentId: form.departmentId ? Number(form.departmentId) : null,
                designationId: form.designationId ? Number(form.designationId) : null,
                shiftId: form.shiftId ? Number(form.shiftId) : null,
              });
              toast(t('Employee created'), 'success');
              setCreateOpen(false);
              setLoginEmail('');
              setLoginPassword(Math.random().toString(36).slice(-8) + 'A1!');
              load();
            } catch (err) {
              toast(errorMessage(err, t('Could not add the employee')), 'error');
            }
          }}
          className="space-y-3 text-xs"
        >
          <div className="grid grid-cols-2 gap-3">
            <input
              required
              value={form.employeeCode}
              onChange={(e) => setForm({ ...form, employeeCode: e.target.value })}
              placeholder={t('Employee Code (EMP-002)')}
              className="border border-slate-200 rounded-lg px-3 py-2"
            />
            <input
              required
              value={form.fullName}
              onChange={(e) => setForm({ ...form, fullName: e.target.value })}
              placeholder={t('Full Name')}
              className="border border-slate-200 rounded-lg px-3 py-2"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <input
              value={form.phone}
              onChange={(e) => setForm({ ...form, phone: e.target.value })}
              placeholder={t('Phone')}
              className="border border-slate-200 rounded-lg px-3 py-2"
            />
            <input
              type="date"
              value={form.joiningDate}
              onChange={(e) => setForm({ ...form, joiningDate: e.target.value })}
              className="border border-slate-200 rounded-lg px-3 py-2"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <select
              value={form.branchId}
              onChange={(e) => setForm({ ...form, branchId: e.target.value })}
              className="border border-slate-200 rounded-lg px-2 py-2"
            >
              <option value="">{t('Branch...')}</option>
              {branches.map((b) => (
                <option key={String(b.id)} value={String(b.id)}>
                  {String(b.branch_name)}
                </option>
              ))}
            </select>
            <select
              value={form.departmentId}
              onChange={(e) => setForm({ ...form, departmentId: e.target.value, designationId: '' })}
              className="border border-slate-200 rounded-lg px-2 py-2"
            >
              <option value="">{t('Department...')}</option>
              {departments.map((d) => (
                <option key={String(d.id)} value={String(d.id)}>
                  {String(d.department_name)}
                </option>
              ))}
            </select>
            <select
              value={form.designationId}
              onChange={(e) => setForm({ ...form, designationId: e.target.value })}
              className="border border-slate-200 rounded-lg px-2 py-2"
            >
              <option value="">Designation...</option>
              {designations
                .filter((des) => !form.departmentId || String(des.department_id) === form.departmentId)
                .map((des) => (
                  <option key={String(des.id)} value={String(des.id)}>
                    {String(des.designation_name)}
                  </option>
                ))}
            </select>
            <select
              value={form.shiftId}
              onChange={(e) => setForm({ ...form, shiftId: e.target.value })}
              className="border border-slate-200 rounded-lg px-2 py-2"
            >
              <option value="">{t('Shift...')}</option>
              {shifts.map((s) => (
                <option key={String(s.id)} value={String(s.id)}>
                  {String(s.shift_name)}
                </option>
              ))}
            </select>
          </div>
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 space-y-2.5">
            <label className="flex items-center gap-2 font-medium text-slate-800">
              <input
                type="checkbox"
                checked={createLogin}
                onChange={(e) => setCreateLogin(e.target.checked)}
              />
              {t('Create App Login (Use Contact Phone as Username & Set Password)')}
            </label>
            {createLogin ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <input
                  type="email"
                  value={loginEmail}
                  onChange={(e) => setLoginEmail(e.target.value)}
                  placeholder={t('Email (optional if Phone given)')}
                  className="border border-slate-200 bg-white rounded-lg px-3 py-1.5"
                />
                <input
                  required
                  minLength={8}
                  value={loginPassword}
                  onChange={(e) => setLoginPassword(e.target.value)}
                  placeholder={t('Password (min 8 chars)')}
                  className="border border-slate-200 bg-white rounded-lg px-3 py-1.5 font-mono"
                />
              </div>
            ) : (
              <select
                value={form.userId}
                onChange={(e) => setForm({ ...form, userId: e.target.value })}
                className="w-full border border-slate-200 bg-white rounded-lg px-3 py-2"
              >
                <option value="">{t('No login')}</option>
                {members
                  .filter((m) => !employees.some((e) => e.user_id === m.user_id))
                  .map((m) => (
                    <option key={String(m.user_id)} value={String(m.user_id)}>
                      {String(m.full_name)} ({String(m.email)})
                    </option>
                  ))}
              </select>
            )}
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setCreateOpen(false)} className="px-3 py-2 border border-slate-200 rounded-lg">
              {t('Cancel')}
            </button>
            <button type="submit" className="px-4 py-2 bg-slate-900 text-white rounded-lg font-medium">
              {t('Create Employee')}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
