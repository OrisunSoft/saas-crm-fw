import React, { useEffect, useRef, useState } from 'react';
import { CheckCircle2, ImageUp, Sparkles, Trash2 } from 'lucide-react';
import { BrandLogo } from '../components/BrandLogo';
import { ThemeStudioPanel } from '../components/ThemeStudioPanel';
import {
  Card, Field, inputClass, Modal, PageHeader, plainButton, primaryButton, SkeletonRows,
} from '../components/ui';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { api, errorMessage } from '../lib/api';
import { t } from '../lib/i18n';
import { Business } from '../lib/payroll';

const PROFILE = {
  legal_name: t('Business name on papers'),
  phone: t('Phone'),
  email: t('Email'),
  website: t('Website'),
  gstin: 'GSTIN',
  pan: 'PAN',
  tan: 'TAN',
  pf_code: t('PF code of the business'),
  esi_code: t('ESI code of the business'),
} as const;

const RULES = [
  'late_rule', 'late_after_minutes', 'early_rule', 'early_after_minutes', 'pf_percent', 'pf_wage_limit',
  'esi_percent', 'esi_wage_limit', 'professional_tax', 'professional_tax_from',
] as const;

// Looked up in December 2026. The professional tax is the one of Maharashtra.
const INDIA_RATES = {
  pf_percent: 12, pf_wage_limit: 25000, esi_percent: 0.75, esi_wage_limit: 21000,
  professional_tax: 200, professional_tax_from: 10000,
};

function LogoCard({ logoUrl, onChanged }: { logoUrl: string | null; onChanged: () => void }) {
  const { toast } = useToast();
  const input = useRef<HTMLInputElement>(null);
  const [cropSrc, setCropSrc] = useState<string | null>(null);
  const [zoom, setZoom] = useState(1);
  const [offsetX, setOffsetX] = useState(0);
  const [offsetY, setOffsetY] = useState(0);
  const [aspect, setAspect] = useState<'wide' | 'square'>('wide');
  const [bgColor, setBgColor] = useState<string>('#ffffff');
  const [uploading, setUploading] = useState(false);

  const send = async (request: Promise<unknown>, text: string) => {
    try {
      await request;
      toast(text, 'success');
      onChanged();
    } catch (err) {
      toast(errorMessage(err), 'error');
    }
  };
  const openCropper = (file?: File) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      setCropSrc(String(reader.result));
      setZoom(1);
      setOffsetX(0);
      setOffsetY(0);
    };
    reader.readAsDataURL(file);
  };
  const uploadCropped = async () => {
    if (!cropSrc) return;
    setUploading(true);
    try {
      const img = new Image();
      await new Promise<void>((resolve, reject) => {
        img.onload = () => resolve();
        img.onerror = () => reject(new Error('Image failed to load'));
        img.src = cropSrc;
      });
      const outW = aspect === 'wide' ? 640 : 400;
      const outH = aspect === 'wide' ? 280 : 400;
      const canvas = document.createElement('canvas');
      canvas.width = outW;
      canvas.height = outH;
      const ctx = canvas.getContext('2d')!;
      const scale = Math.min(outW / img.width, outH / img.height) * zoom;
      const drawW = img.width * scale;
      const drawH = img.height * scale;
      const dx = (outW - drawW) / 2 + (offsetX / 100) * outW;
      const dy = (outH - drawH) / 2 + (offsetY / 100) * outH;
      ctx.clearRect(0, 0, outW, outH);
      if (bgColor && bgColor !== 'transparent') {
        ctx.fillStyle = bgColor;
        ctx.fillRect(0, 0, outW, outH);
      }
      ctx.drawImage(img, dx, dy, drawW, drawH);
      const blob = await new Promise<Blob>((resolve, reject) =>
        canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Crop failed'))), 'image/png')
      );
      const form = new FormData();
      form.append('file', blob, 'logo.png');
      await send(api.post('/business/logo', form), t('Logo cropped & saved'));
      setCropSrc(null);
    } catch (err) {
      toast(errorMessage(err, t('Could not crop logo')), 'error');
    } finally {
      setUploading(false);
    }
  };
  return (
    <Card className="p-5">
      <h2 className="text-base font-semibold">{t('Logo')}</h2>
      <p className="mt-0.5 text-xs text-slate-500">
        {t('Shown in the navbar, on the kiosk, on employee forms, and on every payslip. JPG, PNG or WebP.')}
      </p>
      <div className="mt-4 flex flex-wrap items-center gap-5">
        <div className="grid h-28 w-44 place-items-center rounded-xl border border-dashed border-slate-300 bg-slate-50 p-3">
          {logoUrl ? (
            <BrandLogo url={logoUrl} className="h-20" />
          ) : (
            <span className="text-xs text-slate-500">{t('No logo yet')}</span>
          )}
        </div>
        <div className="flex gap-2">
          <button onClick={() => input.current!.click()} className={primaryButton}>
            <ImageUp className="h-4 w-4" /> {logoUrl ? t('Change & Crop Logo') : t('Upload & Crop Logo')}
          </button>
          {logoUrl && (
            <button
              onClick={() => send(api.delete('/business/logo'), t('Logo removed'))}
              aria-label={t('Remove logo')}
              className={plainButton}
            >
              <Trash2 className="h-4 w-4" />
            </button>
          )}
        </div>
        <input
          ref={input}
          type="file"
          accept="image/png,image/jpeg,image/webp"
          hidden
          onChange={(e) => {
            openCropper(e.target.files?.[0]);
            e.target.value = '';
          }}
        />
      </div>

      <Modal open={Boolean(cropSrc)} onClose={() => setCropSrc(null)} title={t('Crop Business Logo')}>
        {cropSrc && (
          <div className="space-y-4 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setAspect('wide')}
                  className={`rounded-lg px-3 py-1.5 font-medium ${aspect === 'wide' ? 'bg-slate-900 text-white' : 'border border-slate-200 text-slate-700'}`}
                >
                  {t('Wide Header (16:7)')}
                </button>
                <button
                  type="button"
                  onClick={() => setAspect('square')}
                  className={`rounded-lg px-3 py-1.5 font-medium ${aspect === 'square' ? 'bg-slate-900 text-white' : 'border border-slate-200 text-slate-700'}`}
                >
                  {t('Square Icon (1:1)')}
                </button>
              </div>
              <div className="flex items-center gap-1.5">
                <span className="text-slate-600">{t('Background')}:</span>
                {[
                  { label: t('White'), value: '#ffffff' },
                  { label: t('Black'), value: '#09090b' },
                  { label: t('Transparent'), value: 'transparent' },
                ].map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => setBgColor(opt.value)}
                    className={`rounded-md px-2 py-1 text-[11px] font-medium ${
                      bgColor === opt.value ? 'bg-slate-900 text-white' : 'border border-slate-200 text-slate-700'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
                <input
                  type="color"
                  value={bgColor === 'transparent' ? '#ffffff' : bgColor}
                  onChange={(e) => setBgColor(e.target.value)}
                  title={t('Pick custom background color')}
                  className="h-7 w-7 cursor-pointer rounded border border-slate-200 p-0.5"
                />
              </div>
            </div>
            <div className="flex justify-center rounded-xl border border-slate-200 bg-slate-100 p-4">
              <div
                className={`relative overflow-hidden border-2 border-dashed border-slate-900 ${
                  aspect === 'wide' ? 'h-36 w-80' : 'h-48 w-48'
                }`}
                style={{ backgroundColor: bgColor === 'transparent' ? undefined : bgColor }}
              >
                <img
                  src={cropSrc}
                  alt="Crop preview"
                  className="pointer-events-none h-full w-full object-contain"
                  style={{
                    transform: `translate(${offsetX}%, ${offsetY}%) scale(${zoom})`,
                    transformOrigin: 'center center',
                  }}
                />
              </div>
            </div>
            <div className="space-y-2">
              <label className="block">
                <span className="font-medium text-slate-700">{t('Zoom')}: {zoom.toFixed(2)}x</span>
                <input
                  type="range"
                  min="0.5"
                  max="3"
                  step="0.05"
                  value={zoom}
                  onChange={(e) => setZoom(Number(e.target.value))}
                  className="w-full"
                />
              </label>
              <div className="grid grid-cols-2 gap-3">
                <label className="block">
                  <span className="font-medium text-slate-700">{t('Horizontal')}</span>
                  <input
                    type="range"
                    min="-50"
                    max="50"
                    value={offsetX}
                    onChange={(e) => setOffsetX(Number(e.target.value))}
                    className="w-full"
                  />
                </label>
                <label className="block">
                  <span className="font-medium text-slate-700">{t('Vertical')}</span>
                  <input
                    type="range"
                    min="-50"
                    max="50"
                    value={offsetY}
                    onChange={(e) => setOffsetY(Number(e.target.value))}
                    className="w-full"
                  />
                </label>
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setCropSrc(null)} className={plainButton}>
                {t('Cancel')}
              </button>
              <button type="button" disabled={uploading} onClick={uploadCropped} className={primaryButton}>
                {uploading ? t('Saving...') : t('Crop & Upload Logo')}
              </button>
            </div>
          </div>
        )}
      </Modal>
    </Card>
  );
}

export function BusinessSettingsPage() {
  const { hasModule, hasPermission, refreshMe } = useAuth();
  const { toast } = useToast();
  const [data, setData] = useState<(Business & { onboarding_completed?: boolean | number }) | null>(null);
  const [wizardOpen, setWizardOpen] = useState(false);
  const [wizardStep, setWizardStep] = useState(1);
  const [attMethods, setAttMethods] = useState({
    allowFace: true,
    allowGps: true,
    allowBiometric: true,
    allowWeb: true,
    requireGeofence: false,
  });
  const [savingAttMethods, setSavingAttMethods] = useState(false);
  const hasPayroll = hasModule('employee') && hasModule('attendance') && hasPermission('payroll.manage');

  const load = () =>
    api
      .get('/business')
      .then((res) => {
        setData(res.data);
        if (hasPermission('settings.manage') && !res.data.onboarding_completed && !res.data.legal_name) {
          setWizardOpen(true);
        }
      })
      .catch((err) => toast(errorMessage(err), 'error'));
  useEffect(() => {
    load();
    api
      .get('/business/attendance-methods')
      .then((res) => setAttMethods(res.data))
      .catch(() => {});
  }, []);

  if (!data) return <SkeletonRows />;

  const field = (key: keyof Business) => ({
    value: data[key] ?? '',
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) =>
      setData({ ...data, [key]: e.target.value }),
    className: inputClass,
  });
  const number = (key: keyof Business, label: string, max?: number) => (
    <Field label={label}>
      <input type="number" min={0} max={max} step="any" required {...field(key)} />
    </Field>
  );

  const save = async (path: string, body: Record<string, unknown>) => {
    try {
      await api.put(path, body);
      toast(t('Saved successfully'), 'success');
    } catch (err) {
      toast(errorMessage(err), 'error');
    }
  };
  const saveProfile = (e: React.FormEvent) => {
    e.preventDefault();
    const keys = [...Object.keys(PROFILE), 'address'] as (keyof Business)[];
    save('/business/profile', Object.fromEntries(keys.map((key) => [key, data[key] || null])));
  };
  const saveRules = (e: React.FormEvent) => {
    e.preventDefault();
    const value = (key: (typeof RULES)[number]) => (key.endsWith('_rule') ? data[key] : Number(data[key]));
    save('/business/rules', Object.fromEntries(RULES.map((key) => [key, value(key)])));
  };

  const timeRule = (title: string, rule: 'late_rule' | 'early_rule', minutes: keyof Business) => (
    <fieldset className="rounded-xl border border-slate-200 p-4">
      <legend className="px-1 text-sm font-semibold">{title}</legend>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label={t('What is deducted?')}>
          <select {...field(rule)}>
            <option value="NONE">{t('Nothing')}</option>
            <option value="BY_MINUTE">{t('Every missed minute')}</option>
            <option value="HALF_DAY">{t('Half a day of pay')}</option>
          </select>
        </Field>
        {data[rule] !== 'NONE' && number(minutes, t('Only after this many minutes'), 240)}
      </div>
    </fieldset>
  );

  return (
    <div className="space-y-5">
      <PageHeader
        title={t('Business Settings')}
        subtitle={t('Your logo, your business information and the rules for payroll')}
        actions={
          hasPermission('settings.manage') && (
            <button
              onClick={() => {
                setWizardStep(1);
                setWizardOpen(true);
              }}
              className={plainButton}
            >
              <Sparkles className="w-4 h-4" /> Onboarding Story
            </button>
          )
        }
      />
      {hasPermission('settings.manage') && (
        <>
          <LogoCard
            logoUrl={data.logo_url}
            onChanged={() => {
              load();
              refreshMe();
            }}
          />
          <Card className="p-5">
            <div className="mb-4 border-b border-slate-100 pb-3">
              <h2 className="text-base font-semibold text-slate-900">
                Theme &amp; Appearance Studio
              </h2>
              <p className="text-xs text-slate-500">
                Pick one of 6 curated themes or customize 3 core colors, text colors, typography, density, and sidebar style.
              </p>
            </div>
            <ThemeStudioPanel />
          </Card>
          <Card className="p-5">
            <form onSubmit={saveProfile} className="space-y-4">
              <h2 className="text-base font-semibold">{t('Business information')}</h2>
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {(Object.keys(PROFILE) as (keyof typeof PROFILE)[]).map((key) => (
                  <Field key={key} label={PROFILE[key]}>
                    <input type={key === 'email' ? 'email' : 'text'} maxLength={190} {...field(key)} />
                  </Field>
                ))}
              </div>
              <Field label={t('Address')}>
                <textarea rows={2} maxLength={500} {...field('address')} />
              </Field>
              <button type="submit" className={primaryButton}>
                {t('Save')}
              </button>
            </form>
          </Card>
          <Card className="p-5">
            <h2 className="text-base font-semibold">{t('Employee Attendance Methods (Company-Wide)')}</h2>
            <p className="mt-0.5 text-xs text-slate-500">
              {t('Control which check-in options are enabled for all employees across your organization.')}
            </p>
            <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3 text-xs">
              {(
                [
                  ['allowFace', t('Face Recognition Kiosk')],
                  ['allowGps', t('Geofence / GPS Check-In')],
                  ['allowBiometric', t('Biometric Device Punch')],
                  ['allowWeb', t('Manual / Web Punch')],
                  ['requireGeofence', t('Require Inside Office Geofence')],
                ] as const
              ).map(([key, label]) => (
                <label
                  key={key}
                  className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 px-3 py-2.5 font-medium text-slate-800"
                >
                  <span>{label}</span>
                  <input
                    type="checkbox"
                    checked={attMethods[key]}
                    onChange={(e) => setAttMethods({ ...attMethods, [key]: e.target.checked })}
                  />
                </label>
              ))}
            </div>
            <button
              type="button"
              disabled={savingAttMethods}
              onClick={async () => {
                setSavingAttMethods(true);
                try {
                  const res = await api.put('/business/attendance-methods', attMethods);
                  toast(
                    t('Attendance methods updated for {n} employees', { n: String(res.data?.updatedEmployees ?? 0) }),
                    'success'
                  );
                } catch (err) {
                  toast(errorMessage(err), 'error');
                } finally {
                  setSavingAttMethods(false);
                }
              }}
              className={`${primaryButton} mt-4`}
            >
              {savingAttMethods ? t('Saving...') : t('Apply to All Employees')}
            </button>
          </Card>
        </>
      )}
      {hasPayroll && (
        <Card className="p-5">
          <form onSubmit={saveRules} className="space-y-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold">{t('Payroll rules')}</h2>
                <p className="mt-0.5 text-xs text-slate-500">
                  {t('Used for every month that is not closed. Closed payslips do not change.')}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setData({ ...data, ...INDIA_RATES })}
                className={plainButton}
              >
                {t('Fill in usual India rates')}
              </button>
            </div>
            <div className="grid gap-4 lg:grid-cols-2">
              {timeRule(t('Late arrival'), 'late_rule', 'late_after_minutes')}
              {timeRule(t('Early check-out'), 'early_rule', 'early_after_minutes')}
            </div>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {number('pf_percent', t('Provident fund, % of basic pay'), 100)}
              {number('pf_wage_limit', t('PF counts basic pay up to (₹)'))}
              {number('esi_percent', t('State insurance (ESI), % of pay'), 100)}
              {number('esi_wage_limit', t('ESI only for pay up to (₹)'))}
              {number('professional_tax', t('Professional tax per month (₹)'), 2500)}
              {number('professional_tax_from', t('Professional tax only above pay of (₹)'))}
            </div>
            <p className="text-xs text-slate-500">
              {t('Rates of December 2026, professional tax of Maharashtra. Rates differ by state and change often, so let your accountant check them.')}
            </p>
            <button type="submit" className={primaryButton}>
              {t('Save')}
            </button>
          </form>
        </Card>
      )}

      <Modal
        open={wizardOpen}
        onClose={() => setWizardOpen(false)}
        title={`Business Onboarding Story — Step ${wizardStep} of 3`}
        maxWidth="max-w-xl"
      >
        <div className="space-y-4 text-xs">
          <div className="flex gap-1.5">
            {[1, 2, 3].map((s) => (
              <div
                key={s}
                className={`h-1.5 flex-1 rounded-full ${
                  s <= wizardStep ? 'bg-slate-900' : 'bg-slate-200'
                }`}
              />
            ))}
          </div>

          {wizardStep === 1 && (
            <div className="space-y-3">
              <p className="text-slate-600">
                Welcome! Let&apos;s set up your business identity. Every field is optional — you can fill it now or skip anytime.
              </p>
              <Field label="Legal Business Name (Optional)">
                <input type="text" maxLength={190} placeholder="e.g. Acme Precision Pvt Ltd" {...field('legal_name')} />
              </Field>
              <div className="grid grid-cols-2 gap-3">
                <Field label="Phone (Optional)">
                  <input type="text" maxLength={20} placeholder="+91 98..." {...field('phone')} />
                </Field>
                <Field label="Email (Optional)">
                  <input type="email" maxLength={190} placeholder="accounts@company.in" {...field('email')} />
                </Field>
              </div>
              <LogoCard
                logoUrl={data.logo_url}
                onChanged={() => {
                  load();
                  refreshMe();
                }}
              />
            </div>
          )}

          {wizardStep === 2 && (
            <div className="space-y-3">
              <p className="text-slate-600">
                Add your tax registration and office address for GST invoices and payslips (all optional).
              </p>
              <div className="grid grid-cols-3 gap-3">
                <Field label="GSTIN (Optional)">
                  <input type="text" maxLength={15} placeholder="27ABCDE1234F1Z5" {...field('gstin')} />
                </Field>
                <Field label="PAN (Optional)">
                  <input type="text" maxLength={10} placeholder="ABCDE1234F" {...field('pan')} />
                </Field>
                <Field label="TAN (Optional)">
                  <input type="text" maxLength={10} placeholder="ABCD12345E" {...field('tan')} />
                </Field>
              </div>
              <Field label="Registered Address (Optional)">
                <textarea rows={2} maxLength={500} {...field('address')} />
              </Field>
            </div>
          )}

          {wizardStep === 3 && (
            <div className="py-4 text-center space-y-2">
              <CheckCircle2 className="w-10 h-10 text-emerald-600 mx-auto" />
              <h3 className="text-sm font-semibold text-slate-900">Your workspace is ready!</h3>
              <p className="text-slate-500 max-w-sm mx-auto">
                Click Complete Setup to save your details and start managing your team, attendance, and CRM.
              </p>
            </div>
          )}

          <div className="flex items-center justify-between pt-3 border-t border-slate-200">
            <button
              type="button"
              onClick={async () => {
                await api.post('/business/onboarding-complete').catch(() => {});
                setWizardOpen(false);
              }}
              className="text-slate-500 hover:text-slate-800"
            >
              Skip all for now
            </button>
            <div className="flex gap-2">
              {wizardStep > 1 && (
                <button
                  type="button"
                  onClick={() => setWizardStep(wizardStep - 1)}
                  className={plainButton}
                >
                  Back
                </button>
              )}
              {wizardStep < 3 ? (
                <button
                  type="button"
                  onClick={async () => {
                    const keys = [...Object.keys(PROFILE), 'address'] as (keyof Business)[];
                    await api
                      .put(
                        '/business/profile',
                        Object.fromEntries(keys.map((key) => [key, data[key] || null]))
                      )
                      .catch(() => {});
                    setWizardStep(wizardStep + 1);
                  }}
                  className={primaryButton}
                >
                  Save &amp; Next
                </button>
              ) : (
                <button
                  type="button"
                  onClick={async () => {
                    await api.post('/business/onboarding-complete');
                    toast('Onboarding completed!', 'success');
                    setWizardOpen(false);
                    load();
                  }}
                  className={primaryButton}
                >
                  Complete Setup
                </button>
              )}
            </div>
          </div>
        </div>
      </Modal>
    </div>
  );
}
