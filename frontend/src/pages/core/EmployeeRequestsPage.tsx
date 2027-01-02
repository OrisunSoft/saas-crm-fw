import React, { useEffect, useState } from 'react';
import { Check, Copy, PauseCircle, UserCheck, X } from 'lucide-react';
import { Avatar } from '../../components/EmployeeCard';
import { Badge, Card, PageHeader } from '../../components/ui';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { api, errorMessage } from '../../lib/api';
import { formatInTimezone } from '../../lib/format';
import { t } from '../../lib/i18n';

interface PendingSignup {
  membership_id: number;
  user_id: number;
  employee_id: number | null;
  account_status: string;
  created_at: string;
  full_name: string;
  email: string;
  phone: string | null;
  employee_code: string | null;
  profile_photo: string | null;
  current_address: string | null;
  emergency_contact_name: string | null;
  emergency_contact_phone: string | null;
  id_proof_type: string | null;
  id_proof_number: string | null;
}

export function EmployeeRequestsPage() {
  const { tenant } = useAuth();
  const { toast } = useToast();
  const [rows, setRows] = useState<PendingSignup[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [copied, setCopied] = useState(false);

  const companyCode = tenant?.tenantSlug || (tenant?.tenantId ? `PTS-${tenant.tenantId}` : '');

  const load = async () => {
    setLoading(true);
    try {
      const res = await api.get('/core/pending-signups');
      setRows(res.data || []);
    } catch (err) {
      toast(errorMessage(err, t('Failed to load employee requests')), 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const act = async (id: number, action: 'approve' | 'hold' | 'reject') => {
    setBusyId(id);
    try {
      await api.post(`/core/pending-signups/${id}/${action}`);
      toast(
        action === 'approve'
          ? t('Employee accepted & activated!')
          : action === 'hold'
            ? t('Request placed on hold')
            : t('Request rejected'),
        action === 'reject' ? 'info' : 'success'
      );
      await load();
    } catch (err) {
      toast(errorMessage(err, t('Action failed')), 'error');
    } finally {
      setBusyId(null);
    }
  };

  const copyCode = async () => {
    if (!companyCode) return;
    await navigator.clipboard.writeText(companyCode).catch(() => {});
    setCopied(true);
    toast(t('Company code copied!'), 'success');
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title={t('Employee Requests')}
        subtitle={t('Accept, hold, or reject staff onboarding requests submitted with your Company Code.')}
      />

      {companyCode && (
        <div className="rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3 bg-slate-900 text-white shadow-sm">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-white/10">
              <UserCheck className="h-5 w-5" />
            </div>
            <div>
              <p className="text-xs text-slate-300">{t('Share this Company Invite Code with employees to sign up:')}</p>
              <p className="font-mono text-base font-bold tracking-wide text-white">{companyCode}</p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={copyCode}
              className="inline-flex items-center gap-1.5 rounded-lg bg-white px-3 py-1.5 text-xs font-semibold text-slate-900 hover:bg-slate-100"
            >
              {copied ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
              {copied ? t('Copied') : t('Copy Code')}
            </button>
            <button
              type="button"
              onClick={async () => {
                const link = `${window.location.origin}/login?invite=${encodeURIComponent(companyCode)}`;
                await navigator.clipboard.writeText(link).catch(() => {});
                toast(t('Invite link copied!'), 'success');
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-white/30 bg-white/10 px-3 py-1.5 text-xs font-medium text-white hover:bg-white/20"
            >
              <Copy className="h-3.5 w-3.5" /> {t('Copy Invite Link')}
            </button>
            <a
              href={`https://wa.me/?text=${encodeURIComponent(`Join ${tenant?.tenantName || 'our company'} on Founders Workplace!\nCompany Code: ${companyCode}\nSign up link: ${window.location.origin}/login?invite=${companyCode}`)}`}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-600"
            >
              {t('Share on WhatsApp')}
            </a>
          </div>
        </div>
      )}

      {loading ? (
        <Card className="p-6 text-xs text-slate-500">{t('Loading requests...')}</Card>
      ) : rows.length === 0 ? (
        <Card className="p-8 text-center text-xs text-slate-500">
          {t('No pending or on-hold employee requests.')}
        </Card>
      ) : (
        <div className="grid gap-3">
          {rows.map((r) => (
            <Card key={r.membership_id} className="p-4 flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-start gap-3 min-w-0">
                <Avatar name={r.full_name} photo={r.profile_photo} className="h-11 w-11 text-sm" />
                <div className="min-w-0 space-y-1 text-xs">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-semibold text-slate-900">{r.full_name}</span>
                    <Badge variant={r.account_status === 'HOLD' ? 'amber' : 'blue'}>
                      {r.account_status}
                    </Badge>
                    {r.employee_code && (
                      <span className="font-mono text-[11px] text-slate-500">{r.employee_code}</span>
                    )}
                  </div>
                  <p className="text-slate-600">
                    {r.email} {r.phone ? `• ${r.phone}` : ''}
                  </p>
                  {(r.id_proof_type || r.id_proof_number || r.current_address) && (
                    <p className="text-[11px] text-slate-500">
                      {r.id_proof_type ? `${r.id_proof_type}: ${r.id_proof_number || '—'} ` : ''}
                      {r.current_address ? `• ${r.current_address}` : ''}
                    </p>
                  )}
                  <p className="text-[11px] text-slate-400">
                    {t('Requested')} {formatInTimezone(r.created_at, tenant?.timezone)}
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={busyId === r.membership_id}
                  onClick={() => act(r.membership_id, 'approve')}
                  className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-emerald-700 disabled:opacity-50"
                >
                  <Check className="h-3.5 w-3.5" /> {t('Accept')}
                </button>
                {r.account_status !== 'HOLD' && (
                  <button
                    type="button"
                    disabled={busyId === r.membership_id}
                    onClick={() => act(r.membership_id, 'hold')}
                    className="inline-flex items-center gap-1 rounded-lg border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs font-medium text-amber-800 hover:bg-amber-100 disabled:opacity-50"
                  >
                    <PauseCircle className="h-3.5 w-3.5" /> {t('Hold')}
                  </button>
                )}
                <button
                  type="button"
                  disabled={busyId === r.membership_id}
                  onClick={() => act(r.membership_id, 'reject')}
                  className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-medium text-rose-700 hover:bg-rose-100 disabled:opacity-50"
                >
                  <X className="h-3.5 w-3.5" /> {t('Reject')}
                </button>
              </div>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
