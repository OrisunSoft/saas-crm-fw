import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, errorMessage } from '../lib/api';
import { useToast } from '../context/ToastContext';
import { Badge, Card, Modal, PageHeader, plainButton } from '../components/ui';
import { Plus, Users } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { t, tCode } from '../lib/i18n';

const NEW_SHIFT = {
  shiftName: '',
  startTime: '09:30',
  endTime: '18:30',
  graceMinutes: 10,
  halfDayMinutes: 240,
  fullDayMinutes: 480,
  weeklyOffs: ['SUN'],
  lateCountThreshold: 3,
  lateCutAmount: 0,
};
const DAYS = ['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT', 'SUN'];

const ADD = {
  branches: t('Add branch'),
  departments: t('Add department'),
  designations: t('Add designation'),
  shifts: t('Add shift'),
};

export function CoreOrganizationPage() {
  const { toast } = useToast();
  const { hasPermission } = useAuth();
  const canManage = hasPermission('people.manage');
  const [tab, setTab] = useState<'branches' | 'departments' | 'designations' | 'shifts'>('branches');
  const [branches, setBranches] = useState<Record<string, unknown>[]>([]);
  const [departments, setDepartments] = useState<Record<string, unknown>[]>([]);
  const [designations, setDesignations] = useState<Record<string, unknown>[]>([]);
  const [shifts, setShifts] = useState<Record<string, unknown>[]>([]);

  const [modalOpen, setModalOpen] = useState(false);
  const [editId, setEditId] = useState<number | null>(null);
  const [branchForm, setBranchForm] = useState({ branchName: '', address: '' });
  const [deptForm, setDeptForm] = useState({ departmentName: '', departmentCode: '', description: '' });
  const [desigForm, setDesigForm] = useState({
    departmentId: '',
    designationName: '',
    description: '',
    status: 'ACTIVE',
  });
  const [shiftForm, setShiftForm] = useState(NEW_SHIFT);

  const loadAll = async () => {
    try {
      const [b, d, des, s] = await Promise.all([
        api.get('/core/branches'),
        api.get('/core/departments'),
        api.get('/core/designations'),
        api.get('/core/shifts'),
      ]);
      setBranches(b.data);
      setDepartments(d.data);
      setDesignations(des.data);
      setShifts(s.data);
    } catch {
      toast(t('Failed to load organization setup'), 'error');
    }
  };

  useEffect(() => {
    loadAll();
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      if (tab === 'branches') {
        await (editId
          ? api.patch(`/core/branches/${editId}`, branchForm)
          : api.post('/core/branches', branchForm));
        setBranchForm({ branchName: '', address: '' });
      } else if (tab === 'departments') {
        await (editId
          ? api.patch(`/core/departments/${editId}`, deptForm)
          : api.post('/core/departments', deptForm));
        setDeptForm({ departmentName: '', departmentCode: '', description: '' });
      } else if (tab === 'designations') {
        const payload = {
          ...desigForm,
          departmentId: Number(desigForm.departmentId),
        };
        await (editId
          ? api.patch(`/core/designations/${editId}`, payload)
          : api.post('/core/designations', payload));
        setDesigForm({ departmentId: '', designationName: '', description: '', status: 'ACTIVE' });
      } else {
        await (editId
          ? api.put(`/core/shifts/${editId}`, shiftForm)
          : api.post('/core/shifts', shiftForm));
      }
      toast(t('Saved successfully'), 'success');
      setModalOpen(false);
      setEditId(null);
      loadAll();
    } catch (err) {
      toast(errorMessage(err, t('Failed to save item')), 'error');
    }
  };

  const openAdd = () => {
    setEditId(null);
    setBranchForm({ branchName: '', address: '' });
    setDeptForm({ departmentName: '', departmentCode: '', description: '' });
    setDesigForm({ departmentId: '', designationName: '', description: '', status: 'ACTIVE' });
    setShiftForm(NEW_SHIFT);
    setModalOpen(true);
  };
  const openBranch = (b: Record<string, unknown>) => {
    setEditId(Number(b.id));
    setBranchForm({ branchName: String(b.branch_name), address: String(b.address || '') });
    setModalOpen(true);
  };
  const openDept = (d: Record<string, unknown>) => {
    setEditId(Number(d.id));
    setDeptForm({
      departmentName: String(d.department_name),
      departmentCode: String(d.department_code),
      description: String(d.description || ''),
    });
    setModalOpen(true);
  };
  const openDesig = (des: Record<string, unknown>) => {
    setEditId(Number(des.id));
    setDesigForm({
      departmentId: String(des.department_id),
      designationName: String(des.designation_name),
      description: String(des.description || ''),
      status: String(des.status || 'ACTIVE'),
    });
    setModalOpen(true);
  };
  const openShift = (s: Record<string, unknown>) => {
    setEditId(Number(s.id));
    setShiftForm({
      shiftName: String(s.shift_name),
      startTime: String(s.start_time).slice(0, 5),
      endTime: String(s.end_time).slice(0, 5),
      graceMinutes: Number(s.grace_minutes),
      halfDayMinutes: Number(s.half_day_minutes),
      fullDayMinutes: Number(s.full_day_minutes),
      weeklyOffs: String(s.weekly_offs).split(',').filter(Boolean),
      lateCountThreshold: Number(s.late_count_threshold || 0),
      lateCutAmount: Number(s.late_cut_amount || 0),
    });
    setModalOpen(true);
  };

  return (
    <div>
      <PageHeader
        title={t('Organization Setup')}
        subtitle={t('Configure branches, departments, designations, and day/night shifts')}
        actions={
          <div className="flex flex-wrap gap-2">
            <Link
              to="/employees"
              className="inline-flex items-center gap-1.5 px-3 py-2 border border-slate-200 bg-white rounded-lg text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              <Users className="w-4 h-4" /> Add / Edit Employees
            </Link>
            {canManage && (
              <button
                onClick={openAdd}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-slate-900 text-white rounded-lg text-xs font-medium hover:bg-slate-800"
              >
                <Plus className="w-4 h-4" /> {ADD[tab]}
              </button>
            )}
          </div>
        }
      />

      <div className="flex flex-wrap gap-1 bg-white border border-slate-200 p-1 rounded-lg w-fit mb-4">
        {(['branches', 'departments', 'designations', 'shifts'] as const).map((name) => (
          <button
            key={name}
            onClick={() => setTab(name)}
            className={`px-3 py-1.5 rounded-md text-xs font-medium capitalize ${
              tab === name ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            {tCode(name)}
          </button>
        ))}
      </div>

      <Card className="overflow-hidden">
        <div className="overflow-x-auto">
          {tab === 'branches' && (
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-500 uppercase text-2xs">
                  <th className="px-4 py-3">{t('Branch Name')}</th>
                  <th className="px-4 py-3">{t('Address')}</th>
                  {canManage && <th className="px-4 py-3 text-right" />}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {branches.map((b) => (
                  <tr key={String(b.id)}>
                    <td className="px-4 py-3 font-medium">{String(b.branch_name)}</td>
                    <td className="px-4 py-3 text-slate-500">{String(b.address || '—')}</td>
                    {canManage && (
                      <td className="px-4 py-3 text-right">
                        <button onClick={() => openBranch(b)} className={plainButton}>
                          {t('Change')}
                        </button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          {tab === 'departments' && (
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-500 uppercase text-2xs">
                  <th className="px-4 py-3">{t('Code')}</th>
                  <th className="px-4 py-3">{t('Department')}</th>
                  <th className="px-4 py-3">{t('Head')}</th>
                  <th className="px-4 py-3">{t('Status')}</th>
                  {canManage && <th className="px-4 py-3 text-right" />}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {departments.map((d) => (
                  <tr key={String(d.id)}>
                    <td className="px-4 py-3 font-mono">{String(d.department_code)}</td>
                    <td className="px-4 py-3 font-medium">{String(d.department_name)}</td>
                    <td className="px-4 py-3 text-slate-500">{String(d.head_employee_name || '—')}</td>
                    <td className="px-4 py-3">
                      <Badge variant={d.status === 'ACTIVE' ? 'emerald' : 'slate'}>
                        {String(d.status)}
                      </Badge>
                    </td>
                    {canManage && (
                      <td className="px-4 py-3 text-right">
                        <button onClick={() => openDept(d)} className={plainButton}>
                          {t('Change')}
                        </button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          {tab === 'designations' && (
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-500 uppercase text-2xs">
                  <th className="px-4 py-3">{t('Designation')}</th>
                  <th className="px-4 py-3">{t('Department')}</th>
                  <th className="px-4 py-3">{t('Status')}</th>
                  {canManage && <th className="px-4 py-3 text-right" />}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {designations.map((des) => (
                  <tr key={String(des.id)}>
                    <td className="px-4 py-3 font-medium">{String(des.designation_name)}</td>
                    <td className="px-4 py-3 text-slate-500">{String(des.department_name)}</td>
                    <td className="px-4 py-3">
                      <Badge variant={des.status === 'ACTIVE' ? 'emerald' : 'slate'}>
                        {String(des.status)}
                      </Badge>
                    </td>
                    {canManage && (
                      <td className="px-4 py-3 text-right">
                        <button onClick={() => openDesig(des)} className={plainButton}>
                          {t('Change')}
                        </button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          {tab === 'shifts' && (
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-500 uppercase text-2xs">
                  <th className="px-4 py-3">{t('Shift')}</th>
                  <th className="px-4 py-3">{t('Timing')}</th>
                  <th className="px-4 py-3">{t('Grace')}</th>
                  <th className="px-4 py-3">{t('Half / Full (min)')}</th>
                  <th className="px-4 py-3">N-Late Cut Rule</th>
                  <th className="px-4 py-3">{t('Weekly Offs')}</th>
                  {canManage && <th className="px-4 py-3" />}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {shifts.map((s) => {
                  const isNight = String(s.end_time) < String(s.start_time);
                  return (
                    <tr key={String(s.id)}>
                      <td className="px-4 py-3 font-medium">
                        {String(s.shift_name)}{' '}
                        {isNight && <Badge variant="indigo">{t('Night Shift')}</Badge>}
                      </td>
                      <td className="px-4 py-3">
                        {String(s.start_time).slice(0, 5)} – {String(s.end_time).slice(0, 5)}
                      </td>
                      <td className="px-4 py-3">{t('{n} min', { n: String(s.grace_minutes) })}</td>
                      <td className="px-4 py-3">
                        {String(s.half_day_minutes)} / {String(s.full_day_minutes)}
                      </td>
                      <td className="px-4 py-3">
                        {Number(s.late_count_threshold) > 0 && Number(s.late_cut_amount) > 0 ? (
                          <Badge variant="amber">
                            {String(s.late_count_threshold)}x late → ₹{String(s.late_cut_amount)} cut
                          </Badge>
                        ) : (
                          <span className="text-slate-400">None</span>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        {String(s.weekly_offs).split(',').map(tCode).join(', ')}
                      </td>
                      {canManage && (
                        <td className="px-4 py-3 text-right">
                          <button onClick={() => openShift(s)} className={plainButton}>
                            {t('Change')}
                          </button>
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      </Card>

      <Modal open={modalOpen} onClose={() => setModalOpen(false)} title={editId ? `Edit ${tab.slice(0, -1)}` : ADD[tab]}>
        <form onSubmit={handleSubmit} className="space-y-3 text-xs">
          {tab === 'branches' && (
            <>
              <div>
                <label className="block font-medium mb-1">{t('Branch Name')}</label>
                <input
                  required
                  value={branchForm.branchName}
                  onChange={(e) => setBranchForm({ ...branchForm, branchName: e.target.value })}
                  className="w-full border border-slate-200 rounded-lg px-3 py-2"
                />
              </div>
              <div>
                <label className="block font-medium mb-1">{t('Address')}</label>
                <textarea
                  value={branchForm.address}
                  onChange={(e) => setBranchForm({ ...branchForm, address: e.target.value })}
                  className="w-full border border-slate-200 rounded-lg px-3 py-2"
                />
              </div>
            </>
          )}

          {tab === 'departments' && (
            <>
              <div>
                <label className="block font-medium mb-1">{t('Department Name')}</label>
                <input
                  required
                  value={deptForm.departmentName}
                  onChange={(e) => setDeptForm({ ...deptForm, departmentName: e.target.value })}
                  className="w-full border border-slate-200 rounded-lg px-3 py-2"
                />
              </div>
              <div>
                <label className="block font-medium mb-1">{t('Department Code')}</label>
                <input
                  required
                  value={deptForm.departmentCode}
                  onChange={(e) => setDeptForm({ ...deptForm, departmentCode: e.target.value.toUpperCase() })}
                  className="w-full border border-slate-200 rounded-lg px-3 py-2"
                />
              </div>
            </>
          )}

          {tab === 'designations' && (
            <>
              <div>
                <label className="block font-medium mb-1">{t('Department')}</label>
                <select
                  required
                  value={desigForm.departmentId}
                  onChange={(e) => setDesigForm({ ...desigForm, departmentId: e.target.value })}
                  className="w-full border border-slate-200 rounded-lg px-3 py-2"
                >
                  <option value="">{t('Select department...')}</option>
                  {departments.map((d) => (
                    <option key={String(d.id)} value={String(d.id)}>
                      {String(d.department_name)}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-medium mb-1">{t('Designation Name')}</label>
                <input
                  required
                  value={desigForm.designationName}
                  onChange={(e) => setDesigForm({ ...desigForm, designationName: e.target.value })}
                  className="w-full border border-slate-200 rounded-lg px-3 py-2"
                />
              </div>
            </>
          )}

          {tab === 'shifts' && (
            <>
              <div>
                <label className="block font-medium mb-1">{t('Shift Name')}</label>
                <input
                  required
                  value={shiftForm.shiftName}
                  onChange={(e) => setShiftForm({ ...shiftForm, shiftName: e.target.value })}
                  className="w-full border border-slate-200 rounded-lg px-3 py-2"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium mb-1">{t('Start Time')}</label>
                  <input
                    type="time"
                    value={shiftForm.startTime}
                    onChange={(e) => setShiftForm({ ...shiftForm, startTime: e.target.value })}
                    className="w-full border border-slate-200 rounded-lg px-3 py-2"
                  />
                </div>
                <div>
                  <label className="block font-medium mb-1">{t('End Time (earlier = night shift)')}</label>
                  <input
                    type="time"
                    value={shiftForm.endTime}
                    onChange={(e) => setShiftForm({ ...shiftForm, endTime: e.target.value })}
                    className="w-full border border-slate-200 rounded-lg px-3 py-2"
                  />
                </div>
              </div>
              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="block font-medium mb-1">{t('Grace (m)')}</label>
                  <input
                    type="number"
                    value={shiftForm.graceMinutes}
                    onChange={(e) => setShiftForm({ ...shiftForm, graceMinutes: Number(e.target.value) })}
                    className="w-full border border-slate-200 rounded-lg px-2 py-1.5"
                  />
                </div>
                <div>
                  <label className="block font-medium mb-1">{t('Half Day (m)')}</label>
                  <input
                    type="number"
                    value={shiftForm.halfDayMinutes}
                    onChange={(e) => setShiftForm({ ...shiftForm, halfDayMinutes: Number(e.target.value) })}
                    className="w-full border border-slate-200 rounded-lg px-2 py-1.5"
                  />
                </div>
                <div>
                  <label className="block font-medium mb-1">{t('Full Day (m)')}</label>
                  <input
                    type="number"
                    value={shiftForm.fullDayMinutes}
                    onChange={(e) => setShiftForm({ ...shiftForm, fullDayMinutes: Number(e.target.value) })}
                    className="w-full border border-slate-200 rounded-lg px-2 py-1.5"
                  />
                </div>
              </div>
              <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 space-y-2">
                <p className="font-semibold text-slate-800">N-Time Late → N-Amount Cut Rule</p>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block font-medium mb-1">After N Lates (0 = off)</label>
                    <input
                      type="number"
                      min={0}
                      max={31}
                      value={shiftForm.lateCountThreshold}
                      onChange={(e) => setShiftForm({ ...shiftForm, lateCountThreshold: Number(e.target.value) })}
                      className="w-full border border-slate-200 rounded-lg px-2 py-1.5 bg-white"
                    />
                  </div>
                  <div>
                    <label className="block font-medium mb-1">Amount Cut (₹)</label>
                    <input
                      type="number"
                      min={0}
                      step="any"
                      value={shiftForm.lateCutAmount}
                      onChange={(e) => setShiftForm({ ...shiftForm, lateCutAmount: Number(e.target.value) })}
                      className="w-full border border-slate-200 rounded-lg px-2 py-1.5 bg-white"
                    />
                  </div>
                </div>
              </div>
              <fieldset>
                <legend className="font-medium mb-1">{t('Weekly Offs')}</legend>
                <div className="flex flex-wrap gap-3">
                  {DAYS.map((day) => (
                    <label key={day} className="flex items-center gap-1.5">
                      <input
                        type="checkbox"
                        checked={shiftForm.weeklyOffs.includes(day)}
                        onChange={(e) =>
                          setShiftForm({
                            ...shiftForm,
                            weeklyOffs: DAYS.filter((d) =>
                              d === day ? e.target.checked : shiftForm.weeklyOffs.includes(d)
                            ),
                          })
                        }
                      />
                      {tCode(day)}
                    </label>
                  ))}
                </div>
              </fieldset>
            </>
          )}

          <div className="pt-2 flex justify-end gap-2">
            <button type="button" onClick={() => setModalOpen(false)} className="px-3 py-2 border border-slate-200 rounded-lg">
              {t('Cancel')}
            </button>
            <button type="submit" className="px-4 py-2 bg-slate-900 text-white rounded-lg font-medium">
              {t('Save')}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
