import React, { useEffect, useState } from 'react';
import { api } from '../../lib/api';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { Badge, Card, Modal, PageHeader } from '../../components/ui';
import { Plus } from 'lucide-react';
import { t, tCode } from '../../lib/i18n';

export function AttendanceLeavesPage() {
  const { hasPermission } = useAuth();
  const { toast } = useToast();
  const [tab, setTab] = useState<'leaves' | 'balances' | 'regularizations' | 'holidays'>('leaves');
  const [leaveTypes, setLeaveTypes] = useState<Record<string, unknown>[]>([]);
  const [leaveRequests, setLeaveRequests] = useState<Record<string, unknown>[]>([]);
  const [leaveBalances, setLeaveBalances] = useState<Record<string, unknown>[]>([]);
  const [regularizations, setRegularizations] = useState<Record<string, unknown>[]>([]);
  const [holidays, setHolidays] = useState<Record<string, unknown>[]>([]);
  const [branches, setBranches] = useState<Record<string, unknown>[]>([]);

  const [leaveModal, setLeaveModal] = useState(false);
  const [leaveForm, setLeaveForm] = useState({
    leaveTypeId: '',
    startDate: '',
    endDate: '',
    totalDays: 1,
    reason: '',
  });

  const [regModal, setRegModal] = useState(false);
  const [regForm, setRegForm] = useState({ attendanceDate: '', reason: '' });

  const [holidayModal, setHolidayModal] = useState(false);
  const [holidayForm, setHolidayForm] = useState({ branchId: '', holidayName: '', holidayDate: '' });

  const load = async () => {
    const [lt, lr, lb, reg, hol, br] = await Promise.all([
      api.get('/attendance/leave-types'),
      api.get('/attendance/leave-requests'),
      api.get('/attendance/leave-balances'),
      api.get('/attendance/regularizations'),
      api.get('/attendance/holidays'),
      api.get('/core/branches'),
    ]);
    setLeaveTypes(lt.data);
    setLeaveRequests(lr.data);
    setLeaveBalances(lb.data);
    setRegularizations(reg.data);
    setHolidays(hol.data);
    setBranches(br.data);
  };

  useEffect(() => {
    load();
  }, []);

  return (
    <div>
      <PageHeader
        title={t('Leaves, Regularizations & Holidays')}
        subtitle={t('Apply for leave, approve requests, and manage annual holidays')}
        actions={
          <div className="flex flex-wrap gap-2">
            <button
              onClick={() => setRegModal(true)}
              className="px-3 py-2 border border-slate-200 bg-white rounded-lg text-xs font-medium hover:bg-slate-50"
            >
              {t('Request Regularization')}
            </button>
            <button
              onClick={() => setLeaveModal(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-slate-900 text-white rounded-lg text-xs font-medium hover:bg-slate-800"
            >
              <Plus className="w-4 h-4" /> {t('Apply Leave')}
            </button>
          </div>
        }
      />

      <div className="flex flex-wrap gap-1 bg-white border border-slate-200 p-1 rounded-lg w-fit mb-4">
        {(['leaves', 'balances', 'regularizations', 'holidays'] as const).map((name) => (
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

      {tab === 'leaves' && (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-500 uppercase text-2xs">
                  <th className="px-4 py-3">{t('Employee')}</th>
                  <th className="px-4 py-3">{t('Leave Type')}</th>
                  <th className="px-4 py-3">{t('Dates & Days')}</th>
                  <th className="px-4 py-3">{t('Status')}</th>
                  {hasPermission('leave.approve') && <th className="px-4 py-3 text-right">{t('Action')}</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {leaveRequests.map((r) => (
                  <tr key={String(r.id)}>
                    <td className="px-4 py-3 font-medium">{String(r.full_name)}</td>
                    <td className="px-4 py-3">{String(r.leave_name)}</td>
                    <td className="px-4 py-3">
                      {String(r.start_date).slice(0, 10)} → {String(r.end_date).slice(0, 10)} ({String(r.total_days)}d)
                    </td>
                    <td className="px-4 py-3">
                      <Badge
                        variant={
                          r.approval_status === 'APPROVED'
                            ? 'emerald'
                            : r.approval_status === 'REJECTED'
                            ? 'rose'
                            : 'amber'
                        }
                      >
                        {String(r.approval_status)}
                      </Badge>
                    </td>
                    {hasPermission('leave.approve') && (
                      <td className="px-4 py-3 text-right space-x-1.5">
                        {r.approval_status === 'PENDING' && (
                          <>
                            <button
                              onClick={async () => {
                                await api.patch(`/attendance/leave-requests/${r.id}`, {
                                  approvalStatus: 'APPROVED',
                                });
                                toast(t('Leave approved'), 'success');
                                load();
                              }}
                              className="px-2 py-1 bg-emerald-600 text-white rounded text-2xs"
                            >
                              {t('Approve')}
                            </button>
                            <button
                              onClick={async () => {
                                await api.patch(`/attendance/leave-requests/${r.id}`, {
                                  approvalStatus: 'REJECTED',
                                });
                                toast(t('Leave rejected'), 'info');
                                load();
                              }}
                              className="px-2 py-1 bg-rose-600 text-white rounded text-2xs"
                            >
                              {t('Reject')}
                            </button>
                          </>
                        )}
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {tab === 'balances' && (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-500 uppercase text-2xs">
                  <th className="px-4 py-3">{t('Employee')}</th>
                  <th className="px-4 py-3">{t('Leave Type')}</th>
                  <th className="px-4 py-3">{t('Allotted')}</th>
                  <th className="px-4 py-3">{t('Used')}</th>
                  <th className="px-4 py-3">{t('Remaining')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {leaveBalances.map((b, i) => (
                  <tr key={i}>
                    <td className="px-4 py-3 font-medium">{String(b.full_name)}</td>
                    <td className="px-4 py-3">{String(b.leave_name)}</td>
                    <td className="px-4 py-3">{String(b.allotted)}</td>
                    <td className="px-4 py-3">{String(b.used)}</td>
                    <td className="px-4 py-3 font-semibold">
                      {Number(b.allotted) - Number(b.used)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {tab === 'regularizations' && (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-500 uppercase text-2xs">
                  <th className="px-4 py-3">{t('Employee')}</th>
                  <th className="px-4 py-3">{t('Date')}</th>
                  <th className="px-4 py-3">{t('Reason')}</th>
                  <th className="px-4 py-3">{t('Status')}</th>
                  {hasPermission('attendance.approve') && <th className="px-4 py-3 text-right">{t('Action')}</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {regularizations.map((reg) => (
                  <tr key={String(reg.id)}>
                    <td className="px-4 py-3 font-medium">{String(reg.full_name)}</td>
                    <td className="px-4 py-3 font-mono">{String(reg.attendance_date).slice(0, 10)}</td>
                    <td className="px-4 py-3 text-slate-600">{String(reg.reason)}</td>
                    <td className="px-4 py-3">
                      <Badge variant={reg.approval_status === 'APPROVED' ? 'emerald' : 'amber'}>
                        {String(reg.approval_status)}
                      </Badge>
                    </td>
                    {hasPermission('attendance.approve') && (
                      <td className="px-4 py-3 text-right">
                        {reg.approval_status === 'PENDING' && (
                          <button
                            onClick={async () => {
                              await api.patch(`/attendance/regularizations/${reg.id}`, {
                                approvalStatus: 'APPROVED',
                              });
                              toast(t('Regularization approved'), 'success');
                              load();
                            }}
                            className="px-2.5 py-1 bg-emerald-600 text-white rounded text-2xs"
                          >
                            {t('Approve')}
                          </button>
                        )}
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {tab === 'holidays' && (
        <div className="space-y-3">
          {hasPermission('attendance.configure') && (
            <div className="flex justify-end">
              <button
                onClick={() => setHolidayModal(true)}
                className="px-3 py-1.5 bg-slate-900 text-white rounded-lg text-xs font-medium"
              >
                {t('+ Add Holiday')}
              </button>
            </div>
          )}
          <Card className="overflow-hidden">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-500 uppercase text-2xs">
                  <th className="px-4 py-3">{t('Date')}</th>
                  <th className="px-4 py-3">{t('Holiday')}</th>
                  <th className="px-4 py-3">{t('Branch Scope')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {holidays.map((h) => (
                  <tr key={String(h.id)}>
                    <td className="px-4 py-3 font-mono">{String(h.holiday_date).slice(0, 10)}</td>
                    <td className="px-4 py-3 font-medium">{String(h.holiday_name)}</td>
                    <td className="px-4 py-3 text-slate-500">{String(h.branch_name || 'All Branches')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
        </div>
      )}

      <Modal open={leaveModal} onClose={() => setLeaveModal(false)} title={t('Apply for Leave')}>
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            await api.post('/attendance/leave-requests', {
              ...leaveForm,
              leaveTypeId: Number(leaveForm.leaveTypeId),
            });
            toast(t('Leave request submitted'), 'success');
            setLeaveModal(false);
            load();
          }}
          className="space-y-3 text-xs"
        >
          <select
            required
            value={leaveForm.leaveTypeId}
            onChange={(e) => setLeaveForm({ ...leaveForm, leaveTypeId: e.target.value })}
            className="w-full border border-slate-200 rounded-lg px-3 py-2"
          >
            <option value="">{t('Select leave type...')}</option>
            {leaveTypes.map((lt) => (
              <option key={String(lt.id)} value={String(lt.id)}>
                {String(lt.leave_name)}
              </option>
            ))}
          </select>
          <div className="grid grid-cols-2 gap-3">
            <input
              type="date"
              required
              value={leaveForm.startDate}
              onChange={(e) => setLeaveForm({ ...leaveForm, startDate: e.target.value })}
              className="border border-slate-200 rounded-lg px-3 py-2"
            />
            <input
              type="date"
              required
              value={leaveForm.endDate}
              onChange={(e) => setLeaveForm({ ...leaveForm, endDate: e.target.value })}
              className="border border-slate-200 rounded-lg px-3 py-2"
            />
          </div>
          <input
            type="number"
            step="0.5"
            min="0.5"
            required
            value={leaveForm.totalDays}
            onChange={(e) => setLeaveForm({ ...leaveForm, totalDays: Number(e.target.value) })}
            placeholder={t('Total days (0.5 for half day)')}
            className="w-full border border-slate-200 rounded-lg px-3 py-2"
          />
          <textarea
            value={leaveForm.reason}
            onChange={(e) => setLeaveForm({ ...leaveForm, reason: e.target.value })}
            placeholder={t('Reason')}
            className="w-full border border-slate-200 rounded-lg px-3 py-2"
          />
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setLeaveModal(false)} className="px-3 py-2 border border-slate-200 rounded-lg">
              {t('Cancel')}
            </button>
            <button type="submit" className="px-4 py-2 bg-slate-900 text-white rounded-lg font-medium">
              {t('Submit')}
            </button>
          </div>
        </form>
      </Modal>

      <Modal open={regModal} onClose={() => setRegModal(false)} title={t('Attendance Regularization')}>
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            await api.post('/attendance/regularizations', regForm);
            toast(t('Regularization submitted'), 'success');
            setRegModal(false);
            load();
          }}
          className="space-y-3 text-xs"
        >
          <input
            type="date"
            required
            value={regForm.attendanceDate}
            onChange={(e) => setRegForm({ ...regForm, attendanceDate: e.target.value })}
            className="w-full border border-slate-200 rounded-lg px-3 py-2"
          />
          <textarea
            required
            value={regForm.reason}
            onChange={(e) => setRegForm({ ...regForm, reason: e.target.value })}
            placeholder={t('Reason for correction...')}
            className="w-full border border-slate-200 rounded-lg px-3 py-2"
          />
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setRegModal(false)} className="px-3 py-2 border border-slate-200 rounded-lg">
              {t('Cancel')}
            </button>
            <button type="submit" className="px-4 py-2 bg-slate-900 text-white rounded-lg font-medium">
              {t('Submit')}
            </button>
          </div>
        </form>
      </Modal>

      <Modal open={holidayModal} onClose={() => setHolidayModal(false)} title={t('Add Holiday')}>
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            await api.post('/attendance/holidays', {
              branchId: holidayForm.branchId ? Number(holidayForm.branchId) : null,
              holidayName: holidayForm.holidayName,
              holidayDate: holidayForm.holidayDate,
            });
            toast(t('Holiday added'), 'success');
            setHolidayModal(false);
            load();
          }}
          className="space-y-3 text-xs"
        >
          <select
            value={holidayForm.branchId}
            onChange={(e) => setHolidayForm({ ...holidayForm, branchId: e.target.value })}
            className="w-full border border-slate-200 rounded-lg px-3 py-2"
          >
            <option value="">{t('All Branches')}</option>
            {branches.map((b) => (
              <option key={String(b.id)} value={String(b.id)}>
                {String(b.branch_name)}
              </option>
            ))}
          </select>
          <input
            required
            value={holidayForm.holidayName}
            onChange={(e) => setHolidayForm({ ...holidayForm, holidayName: e.target.value })}
            placeholder={t('Holiday Name')}
            className="w-full border border-slate-200 rounded-lg px-3 py-2"
          />
          <input
            type="date"
            required
            value={holidayForm.holidayDate}
            onChange={(e) => setHolidayForm({ ...holidayForm, holidayDate: e.target.value })}
            className="w-full border border-slate-200 rounded-lg px-3 py-2"
          />
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setHolidayModal(false)} className="px-3 py-2 border border-slate-200 rounded-lg">
              {t('Cancel')}
            </button>
            <button type="submit" className="px-4 py-2 bg-slate-900 text-white rounded-lg font-medium">
              {t('Add Holiday')}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
