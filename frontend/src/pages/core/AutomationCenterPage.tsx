import React, { useEffect, useState } from 'react';
import { api, errorMessage } from '../../lib/api';
import { useToast } from '../../context/ToastContext';
import { Badge, Card, PageHeader } from '../../components/ui';
import { Bot, Play, Zap } from 'lucide-react';

interface AutomationSettings {
  geofence_auto_checkout: boolean;
  geofence_outside_minutes: number;
  smart_late_deduction: boolean;
  late_threshold_count: number;
  leave_auto_escalation: boolean;
  auto_payroll_calc: boolean;
  proposal_auto_convert: boolean;
  crm_overdue_stalled_alerts: boolean;
  lead_round_robin_checked_in: boolean;
  gps_travel_allowance_alerts: boolean;
  travel_rate_per_km: number;
  auto_onboard_offboard: boolean;
  daily_eod_digest: boolean;
  ai_action_commands: boolean;
  last_run_at: string | null;
}

const RULES: Array<{
  key: keyof AutomationSettings;
  title: string;
  desc: string;
  moduleReq?: string;
}> = [
  {
    key: 'geofence_auto_checkout',
    title: 'Geofence Auto-Checkout & Shift Cutoff',
    desc: 'Automatically clocks out staff if Live GPS stays outside the 4-pin office geofence or past shift cutoff.',
    moduleReq: 'attendance',
  },
  {
    key: 'smart_late_deduction',
    title: 'Smart Late-Mark & Half-Day Deductions',
    desc: 'Automatically converts repeated late arrivals into a half-day/late-cut deduction in Muster Roll.',
    moduleReq: 'attendance',
  },
  {
    key: 'leave_auto_escalation',
    title: 'Leave Auto-Escalation & Balance Rules',
    desc: 'Checks leave balances and escalates pending leave requests to the Owner if unanswered for 24h.',
    moduleReq: 'attendance',
  },
  {
    key: 'auto_payroll_calc',
    title: '1-Click Monthly Payroll Auto-Calculation',
    desc: 'Computes monthly salary from Attendance, late cuts, leaves, and advances into PDF payslips.',
    moduleReq: 'payroll',
  },
  {
    key: 'proposal_auto_convert',
    title: 'Proposal → Project → Invoice Auto-Conversion',
    desc: 'When a Proposal is accepted, automatically creates the Project and draft GST Invoice.',
    moduleReq: 'crm',
  },
  {
    key: 'crm_overdue_stalled_alerts',
    title: 'Overdue Invoice & Stalled Deal Alerts',
    desc: 'Flags overdue invoices and deals with no activity in 48h via in-app Notifications.',
    moduleReq: 'crm',
  },
  {
    key: 'lead_round_robin_checked_in',
    title: 'Checked-In Sales Rep Lead Auto-Assignment',
    desc: 'Assigns incoming Website/CRM leads round-robin only to sales reps currently clocked in.',
    moduleReq: 'crm',
  },
  {
    key: 'gps_travel_allowance_alerts',
    title: 'Field GPS Travel Allowance (₹/km) & Low-Battery Alerts',
    desc: 'Calculates field travel reimbursement from GPS logs and alerts Managers when battery ≤ 15%.',
    moduleReq: 'attendance',
  },
  {
    key: 'auto_onboard_offboard',
    title: '1-Click Employee Onboarding & Offboarding',
    desc: 'Auto-assigns default branch/shift on accept and revokes sessions/tracking on termination.',
    moduleReq: 'core',
  },
  {
    key: 'daily_eod_digest',
    title: 'Daily End-of-Day (EOD) Owner Digest',
    desc: 'Generates an in-app EOD summary notification for Owners (attendance count + new leads).',
  },
  {
    key: 'ai_action_commands',
    title: 'AI Assistant In-App Action Commands',
    desc: 'Lets Owners/Managers execute internal tasks directly from the AI Assistant chat.',
  },
];

export function AutomationCenterPage() {
  const { toast } = useToast();
  const [loading, setLoading] = useState(true);
  const [running, setRunning] = useState(false);
  const [settings, setSettings] = useState<AutomationSettings | null>(null);
  const [enabledModules, setEnabledModules] = useState<string[]>([]);

  const load = async () => {
    try {
      const { data } = await api.get('/automations');
      setSettings(data.settings);
      setEnabledModules(data.enabledModules || []);
    } catch (err) {
      toast(errorMessage(err), 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const toggleRule = async (key: keyof AutomationSettings, value: boolean) => {
    if (!settings) return;
    const optimistic = { ...settings, [key]: value };
    setSettings(optimistic);
    try {
      await api.put('/automations', { [key]: value });
      toast('Automation setting saved', 'success');
    } catch (err) {
      setSettings(settings);
      toast(errorMessage(err), 'error');
    }
  };

  const runNow = async () => {
    setRunning(true);
    try {
      const { data } = await api.post('/automations/run-now');
      const s = data.summary || {};
      toast(
        `Automations ran: ${s.escalatedLeaves || 0} leave escalations, ${s.overdueInvoicesFlagged || 0} overdue invoices, ${s.stalledDealsFlagged || 0} stalled deals, ${s.lowBatteryAlerts || 0} GPS alerts.`,
        'success'
      );
      await load();
    } catch (err) {
      toast(errorMessage(err), 'error');
    } finally {
      setRunning(false);
    }
  };

  if (loading || !settings) {
    return <div className="p-6 text-sm text-slate-500">Loading Automation Center...</div>;
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Automation Center"
        subtitle="Enable or disable internal workflow automations. Rules skip gracefully if a module is not enabled for your workspace."
        actions={
          <button
            type="button"
            onClick={runNow}
            disabled={running}
            className="inline-flex items-center gap-2 rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
          >
            <Play className="h-3.5 w-3.5" />
            {running ? 'Running...' : 'Run Enabled Automations Now'}
          </button>
        }
      />

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {RULES.map((rule) => {
          const checked = Boolean(settings[rule.key]);
          const moduleMissing = Boolean(
            rule.moduleReq && rule.moduleReq !== 'core' && !enabledModules.includes(rule.moduleReq)
          );
          return (
            <Card key={rule.key} className="p-5 flex items-start justify-between gap-4">
              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center gap-2">
                  <Zap className={`h-4 w-4 ${checked ? 'text-emerald-600' : 'text-slate-400'}`} />
                  <h3 className="text-sm font-semibold text-slate-900">{rule.title}</h3>
                  {moduleMissing && <Badge variant="amber">Module Disabled</Badge>}
                </div>
                <p className="text-xs text-slate-600 leading-relaxed">{rule.desc}</p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={checked}
                onClick={() => toggleRule(rule.key, !checked)}
                className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors ${
                  checked ? 'bg-slate-900' : 'bg-slate-200'
                }`}
              >
                <span
                  className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform ${
                    checked ? 'translate-x-5' : 'translate-x-0'
                  }`}
                />
              </button>
            </Card>
          );
        })}
      </div>

      {settings.last_run_at && (
        <p className="text-xs text-slate-500 flex items-center gap-1.5">
          <Bot className="h-3.5 w-3.5" />
          Last automation cycle ran at {new Date(settings.last_run_at).toLocaleString()}
        </p>
      )}
    </div>
  );
}
