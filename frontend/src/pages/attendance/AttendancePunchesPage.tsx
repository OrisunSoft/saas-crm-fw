import React, { useEffect, useState } from 'react';
import { api } from '../../lib/api';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { Badge, Card, Modal, PageHeader } from '../../components/ui';
import { formatInTimezone } from '../../lib/format';
import { t, tCode } from '../../lib/i18n';

export function AttendancePunchesPage() {
  const { tenant, hasPermission } = useAuth();
  const canLink = hasPermission('attendance.devices.manage', 'attendance.approve');
  const { toast } = useToast();
  const [tab, setTab] = useState<'ACCEPTED' | 'FLAGGED' | 'REJECTED' | 'UNMAPPED'>('ACCEPTED');
  const [punches, setPunches] = useState<Record<string, unknown>[]>([]);
  const [employees, setEmployees] = useState<Record<string, unknown>[]>([]);
  const [mapPunch, setMapPunch] = useState<Record<string, unknown> | null>(null);
  const [selectedEmpId, setSelectedEmpId] = useState('');

  const load = async () => {
    const query =
      tab === 'UNMAPPED' ? 'unmapped=true' : `status=${encodeURIComponent(tab)}`;
    const [pRes, eRes] = await Promise.all([
      api.get(`/attendance/punches?${query}`),
      canLink ? api.get('/employees').catch(() => ({ data: [] })) : { data: [] },
    ]);
    setPunches(pRes.data);
    setEmployees(eRes.data || []);
  };

  useEffect(() => {
    load();
  }, [tab]);

  const handleMapPin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!mapPunch || !selectedEmpId) return;
    await api.post(`/attendance/punches/${mapPunch.id}/map-pin`, {
      employeeId: Number(selectedEmpId),
    });
    toast(t('Biometric PIN mapped and punches updated'), 'success');
    setMapPunch(null);
    load();
  };

  return (
    <div>
      <PageHeader
        title={t('Raw Punch Logs & Review Queue')}
        subtitle={t('Inspect Web, GPS, Face, and eSSL biometric punches')}
      />

      <div className="flex flex-wrap gap-1 bg-white border border-slate-200 p-1 rounded-lg w-fit mb-4">
        {(['ACCEPTED', 'FLAGGED', 'REJECTED', 'UNMAPPED'] as const).map((name) => (
          <button
            key={name}
            onClick={() => setTab(name)}
            className={`px-3 py-1.5 rounded-md text-xs font-medium ${
              tab === name ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            {name === 'UNMAPPED' ? t('Unmapped Biometric') : tCode(name)}
          </button>
        ))}
      </div>

      <Card className="overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-slate-500 uppercase text-2xs">
                <th className="px-4 py-3">{t('Time')}</th>
                <th className="px-4 py-3">{t('Employee / PIN')}</th>
                <th className="px-4 py-3">{t('Method & Type')}</th>
                <th className="px-4 py-3">{t('Geo / Face / Device')}</th>
                <th className="px-4 py-3">{t('Status')}</th>
                {tab === 'UNMAPPED' && <th className="px-4 py-3 text-right">{t('Action')}</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {punches.map((p) => (
                <tr key={String(p.id)}>
                  <td className="px-4 py-3 text-slate-600">
                    {formatInTimezone(String(p.punched_at), tenant?.timezone)}
                  </td>
                  <td className="px-4 py-3">
                    {p.full_name ? (
                      <span className="font-medium text-slate-900">
                        {String(p.full_name)} ({String(p.employee_code)})
                      </span>
                    ) : (
                      <Badge variant="amber">PIN: {String(p.device_pin)}</Badge>
                    )}
                  </td>
                  <td className="px-4 py-3">
                    <Badge variant="slate">{String(p.punch_method)}</Badge>{' '}
                    <span className="font-medium">{String(p.punch_type)}</span>
                  </td>
                  <td className="px-4 py-3 text-slate-500">
                    {p.distance_meters !== null && p.distance_meters !== undefined
                      ? `${Math.round(Number(p.distance_meters))}m (${p.within_geofence ? 'Inside' : 'Outside'})`
                      : p.face_match_score
                      ? `${t('Face')} ${Math.round(Number(p.face_match_score) * 100)}%`
                      : p.device_name
                      ? `${String(p.device_name)}`
                      : '—'}
                  </td>
                  <td className="px-4 py-3">
                    <Badge
                      variant={
                        p.punch_status === 'ACCEPTED'
                          ? 'emerald'
                          : p.punch_status === 'FLAGGED'
                          ? 'amber'
                          : 'rose'
                      }
                    >
                      {String(p.punch_status)}
                    </Badge>
                    {Boolean(p.status_reason) && (
                      <p className="text-2xs text-slate-500 mt-0.5">{t(String(p.status_reason))}</p>
                    )}
                  </td>
                  {tab === 'UNMAPPED' && canLink && (
                    <td className="px-4 py-3 text-right">
                      <button
                        onClick={() => setMapPunch(p)}
                        className="px-2.5 py-1 bg-slate-900 text-white rounded-md text-xs"
                      >
                        {t('Link Employee')}
                      </button>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      <Modal open={Boolean(mapPunch)} onClose={() => setMapPunch(null)} title={t('Map Biometric PIN')}>
        <form onSubmit={handleMapPin} className="space-y-3 text-xs">
          <p className="text-slate-600">
            {t('Choose the employee who uses PIN {pin} on {device}.', {
              pin: String(mapPunch?.device_pin),
              device: String(mapPunch?.device_name),
            })}
          </p>
          <select
            required
            value={selectedEmpId}
            onChange={(e) => setSelectedEmpId(e.target.value)}
            className="w-full border border-slate-200 rounded-lg px-3 py-2"
          >
            <option value="">{t('Select employee...')}</option>
            {employees.map((emp) => (
              <option key={String(emp.id)} value={String(emp.id)}>
                {String(emp.full_name)} ({String(emp.employee_code)})
              </option>
            ))}
          </select>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setMapPunch(null)} className="px-3 py-2 border border-slate-200 rounded-lg">
              {t('Cancel')}
            </button>
            <button type="submit" className="px-4 py-2 bg-slate-900 text-white rounded-lg font-medium">
              {t('Link & Reconcile')}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
