import React, { useState } from 'react';
import { useToast } from '../context/ToastContext';
import { api, errorMessage } from '../lib/api';
import { Client, ModuleCode, moduleName, MODULES, Status } from '../lib/clients';
import { t } from '../lib/i18n';
import { Field, inputClass, Modal, plainButton, primaryButton } from './ui';

export interface Plan {
  maxUsers: number;
  maxManagers: number;
  maxEmployees?: number | null;
  maxKiosks?: number | null;
  storageLimitMb: number;
  allowLiveTracking?: boolean;
  allowFaceKiosk?: boolean;
  allowAiChatbot?: boolean;
  allowCrmMail?: boolean;
  allowAutomations?: boolean;
  allowRecycleBin?: boolean;
  allowWebsiteLeadApi?: boolean;
  allowEmployeeSignup?: boolean;
  modules: { moduleCode: ModuleCode; isEnabled: boolean; expiresOn: string | null }[];
}

/** Modules and limits. Used for both a new client and an existing one. */
export function PlanFields({ plan, onChange }: { plan: Plan; onChange: (plan: Plan) => void }) {
  const setModule = (code: ModuleCode, change: Partial<Plan['modules'][number]>) =>
    onChange({
      ...plan,
      modules: plan.modules.map((m) => (m.moduleCode === code ? { ...m, ...change } : m)),
    });
  const numberInput = (label: string, key: 'maxUsers' | 'maxManagers') => (
    <Field label={label}>
      <input
        type="number"
        min={1}
        required
        value={plan[key] || ''}
        onChange={(e) => onChange({ ...plan, [key]: Number(e.target.value) })}
        className={inputClass}
      />
    </Field>
  );

  return (
    <>
      <fieldset className="space-y-2">
        <legend className="font-semibold text-slate-900 mb-2">{t('Modules')}</legend>
        {plan.modules.map((m) => (
          <div
            key={m.moduleCode}
            className="flex flex-wrap items-center justify-between gap-2 p-3 border border-slate-200 rounded-lg"
          >
            <label className="flex items-center gap-2 font-medium">
              <input
                type="checkbox"
                checked={m.isEnabled}
                onChange={(e) => setModule(m.moduleCode, { isEnabled: e.target.checked })}
              />
              {moduleName(m.moduleCode)}
            </label>
            {m.isEnabled && (
              <label className="flex items-center gap-2 text-slate-500">
                {t('Paid until')}
                <input
                  type="date"
                  value={m.expiresOn ?? ''}
                  onChange={(e) => setModule(m.moduleCode, { expiresOn: e.target.value || null })}
                  className="border border-slate-200 rounded-md px-2 py-1 text-slate-900"
                />
              </label>
            )}
          </div>
        ))}
        <p className="text-slate-500">
          {t('Leave the date empty for no end date.')}{' '}
          {t('Payroll comes on when Attendance and Employee Management are both on.')}
        </p>
      </fieldset>

      <fieldset>
        <legend className="font-semibold text-slate-900 mb-2">{t('Limits')}</legend>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {numberInput(t('Max total logins'), 'maxUsers')}
          {numberInput(t('Max manager logins'), 'maxManagers')}
          <Field label={t('Max employee logins')}>
            <input
              type="number"
              min={0}
              placeholder={t('Up to total')}
              value={plan.maxEmployees ?? ''}
              onChange={(e) =>
                onChange({
                  ...plan,
                  maxEmployees: e.target.value === '' ? null : Number(e.target.value),
                })
              }
              className={inputClass}
            />
          </Field>
          <Field label={t('Max kiosk logins')}>
            <input
              type="number"
              min={0}
              placeholder={t('Up to total')}
              value={plan.maxKiosks ?? ''}
              onChange={(e) =>
                onChange({
                  ...plan,
                  maxKiosks: e.target.value === '' ? null : Number(e.target.value),
                })
              }
              className={inputClass}
            />
          </Field>
          <Field label={t('File storage (GB)')}>
            <input
              type="number"
              min={0.001}
              step="any"
              required
              // Not a fixed value: rounding to whole MB would change it while someone types.
              defaultValue={Number((plan.storageLimitMb / 1024).toFixed(2))}
              onChange={(e) =>
                onChange({ ...plan, storageLimitMb: Math.round(Number(e.target.value) * 1024) })
              }
              className={inputClass}
            />
          </Field>
        </div>
        <p className="text-slate-500 mt-2">
          {t(
            "A manager login can see other people's data, or can approve or change settings. The owner counts as one. Leave employee or kiosk limits blank to share the total login cap."
          )}
        </p>
      </fieldset>

      <fieldset>
        <legend className="font-semibold text-slate-900 mb-2">{t('Feature Controls')}</legend>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          {(
            [
              { key: 'allowLiveTracking', label: t('Live GPS Tracking & Screen Share') },
              { key: 'allowFaceKiosk', label: t('Fast Multi-Face Kiosk') },
              { key: 'allowAiChatbot', label: t('AI Chatbot & RAG Assistant') },
              { key: 'allowCrmMail', label: t('CRM Mail & Gmail OAuth') },
              { key: 'allowAutomations', label: t('Automation Center (11 Rules)') },
              { key: 'allowRecycleBin', label: t('7-Day Recycle Bin & Restore') },
              { key: 'allowWebsiteLeadApi', label: t('Website Lead Capture API') },
              { key: 'allowEmployeeSignup', label: t('Employee Self-Signup & ID Cards') },
            ] as const
          ).map((feat) => (
            <label
              key={feat.key}
              className="flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-xs font-medium text-slate-700"
            >
              <input
                type="checkbox"
                checked={plan[feat.key] ?? true}
                onChange={(e) => onChange({ ...plan, [feat.key]: e.target.checked })}
              />
              {feat.label}
            </label>
          ))}
        </div>
      </fieldset>
    </>
  );
}

function PlanForm({ client, onClose, onSaved }: {
  client: Client;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const { toast } = useToast();
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState<Status>(client.status);
  const [plan, setPlan] = useState<Plan>({
    maxUsers: client.max_users,
    maxManagers: client.max_managers,
    maxEmployees: client.max_employees ?? null,
    maxKiosks: client.max_kiosks ?? null,
    storageLimitMb: client.storage_limit_mb,
    allowLiveTracking: client.allow_live_tracking ?? true,
    allowFaceKiosk: client.allow_face_kiosk ?? true,
    allowAiChatbot: client.allow_ai_chatbot ?? true,
    allowCrmMail: client.allow_crm_mail ?? true,
    allowAutomations: client.allow_automations ?? true,
    allowRecycleBin: client.allow_recycle_bin ?? true,
    allowWebsiteLeadApi: client.allow_website_lead_api ?? true,
    allowEmployeeSignup: client.allow_employee_signup ?? true,
    modules: MODULES.map(({ code }) => {
      const current = client.modules.find((m) => m.module_code === code);
      return {
        moduleCode: code,
        isEnabled: Boolean(current?.is_enabled),
        expiresOn: current?.expires_on ?? null,
      };
    }),
  });

  const savePlan = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await api.put(`/super-admin/tenants/${client.id}/plan`, { ...plan, status });
      toast(t('Plan updated'), 'success');
      onClose();
      await onSaved();
    } catch (err) {
      toast(errorMessage(err), 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={savePlan} className="space-y-5 text-xs">
      <Field label={t('Client status')}>
        <select
          value={status}
          onChange={(e) => setStatus(e.target.value as Status)}
          className={inputClass}
        >
          <option value="TRIAL">{t('Trial')}</option>
          <option value="ACTIVE">{t('Active')}</option>
          <option value="SUSPENDED">{t('Suspended (blocks the workspace, keeps data)')}</option>
          <option value="CLOSED">{t('Closed (blocks the workspace, keeps data)')}</option>
        </select>
      </Field>
      <PlanFields plan={plan} onChange={setPlan} />
      <div className="flex justify-end gap-2">
        <button type="button" onClick={onClose} className={plainButton}>
          {t('Cancel')}
        </button>
        <button type="submit" disabled={saving} className={primaryButton}>
          {t('Save plan')}
        </button>
      </div>
    </form>
  );
}

/** Changes the status, modules, end dates and limits of a client. */
export function PlanModal({ client, onClose, onSaved }: {
  client: Client | null;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  return (
    <Modal
      open={Boolean(client)}
      onClose={onClose}
      title={`${t('Plan')}: ${client?.business_name ?? ''}`}
      maxWidth="max-w-xl"
    >
      {client && <PlanForm key={client.id} client={client} onClose={onClose} onSaved={onSaved} />}
    </Modal>
  );
}
