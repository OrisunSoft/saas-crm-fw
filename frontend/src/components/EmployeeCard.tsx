import React, { useEffect, useState } from 'react';
import { Camera, CreditCard, Eye, Mail, MapPin, Pencil, Phone, Printer } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { api, errorMessage, resolveFileUrl } from '../lib/api';
import { PersonDay, statusInfo } from '../lib/attendance';
import { formatInTimezone } from '../lib/format';
import { Modal, SkeletonRows } from './ui';
import { t } from '../lib/i18n';

interface Details {
  employee: Record<string, string | null>;
  emergencyContacts: {
    id: number;
    contact_name: string;
    relationship: string;
    phone: string;
    alternate_phone: string | null;
  }[];
}

export function Avatar({ name, photo, className }: {
  name: string;
  photo?: string | null;
  className: string;
}) {
  const resolved = resolveFileUrl(photo);
  const [failed, setFailed] = useState<string | null>(null);
  useEffect(() => {
    setFailed(null);
  }, [resolved]);

  if (resolved && resolved !== failed) {
    return (
      <img
        src={resolved}
        alt={name}
        onError={() => setFailed(resolved)}
        className={`shrink-0 rounded-full object-cover ${className}`}
      />
    );
  }
  const initials = name.split(' ').map((word) => word[0]).slice(0, 2).join('').toUpperCase();
  return (
    <span
      aria-hidden
      className={`metal flex shrink-0 items-center justify-center rounded-full font-semibold text-slate-700 ${className}`}
    >
      {initials}
    </span>
  );
}

/** Cuts the middle square out of a photo and makes it small, so uploads are quick. */
async function squarePhoto(file: File): Promise<Blob> {
  const image = await createImageBitmap(file);
  const side = Math.min(image.width, image.height);
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = Math.min(side, 512);
  canvas
    .getContext('2d')!
    .drawImage(
      image,
      (image.width - side) / 2, (image.height - side) / 2, side, side,
      0, 0, canvas.width, canvas.height
    );
  return new Promise((resolve, reject) =>
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('No photo'))), 'image/jpeg', 0.85)
  );
}

const inGroups = (value: string) => value.replace(/(.{4})(?=.)/g, '$1 ');

function Section({ title, action, children }: {
  title: string;
  action?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section className="border-t border-slate-200 px-5 py-4">
      <div className="mb-2.5 flex items-center justify-between">
        <h3 className="text-xs font-semibold text-slate-500">{title}</h3>
        {action}
      </div>
      {children}
    </section>
  );
}

function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-slate-500">{label}</dt>
      <dd className="break-words font-medium">{children || '–'}</dd>
    </div>
  );
}

const textButton =
  'inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-1 text-xs font-medium hover:bg-slate-200';
const inputClass = 'w-full rounded-lg border border-slate-200 px-3 py-2';

/** Everything about one person. `day` adds their attendance for the chosen date. */
export function EmployeeCard({ employeeId, day, onChanged }: {
  employeeId: number;
  day?: PersonDay;
  onChanged?: () => void;
}) {
  const { tenant, hasPermission } = useAuth();
  const { toast } = useToast();
  const canManage = hasPermission('employee.manage');
  const [details, setDetails] = useState<Details | null>(null);
  const [ids, setIds] = useState<{ aadhaar: string | null; pan: string | null } | null>(null);
  const [form, setForm] = useState<Record<string, string> | null>(null);
  const [saving, setSaving] = useState(false);

  const load = () =>
    api
      .get(`/employees/${employeeId}`)
      .then((res) => setDetails(res.data))
      .catch((err) => toast(errorMessage(err, t('Could not open this employee')), 'error'));

  const canView = hasPermission('employee.view', 'people.view');
  useEffect(() => {
    setDetails(null);
    setIds(null);
    if (canView) load();
  }, [employeeId]);

  const showIds = async () => {
    try {
      setIds((await api.get(`/employees/${employeeId}/identity`)).data);
    } catch (err) {
      toast(errorMessage(err, t('Could not show the ID numbers')), 'error');
    }
  };

  const uploadPhoto = async (file?: File) => {
    if (!file) return;
    try {
      const body = new FormData();
      body.append('file', await squarePhoto(file), 'photo.jpg');
      await api.post(`/employees/${employeeId}/photo`, body);
      toast(t('Photo saved'), 'success');
      window.dispatchEvent(new Event('nexus-profile-photo-updated'));
      await load();
      onChanged?.();
    } catch (err) {
      toast(errorMessage(err, t('This photo could not be used')), 'error');
    }
  };

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      // Empty boxes are left out, so they never replace a saved value.
      const changes = Object.fromEntries(Object.entries(form!).filter(([, value]) => value.trim()));
      await api.patch(`/employees/${employeeId}`, changes);
      toast(t('Details saved'), 'success');
      setForm(null);
      setIds(null);
      await load();
      onChanged?.();
    } catch (err) {
      toast(errorMessage(err, t('Could not save')), 'error');
    } finally {
      setSaving(false);
    }
  };

  const emp = details?.employee;
  const canEdit = canManage || Boolean(tenant?.employeeId && emp && Number(emp.id) === tenant.employeeId);
  const name = emp?.full_name ?? day?.full_name ?? '';
  const email = emp?.alternate_email ?? emp?.user_email;
  const time = (value: string | null) =>
    value ? formatInTimezone(value, tenant?.timezone, { timeStyle: 'short' }) : '–';
  const status = day && statusInfo(day.status);

  if (canView && !details) return <SkeletonRows rows={6} />;

  const printOnboardingForm = () => {
    if (!emp) {
      window.print();
      return;
    }
    const win = window.open('', '_blank', 'width=920,height=1100');
    if (!win) {
      window.print();
      return;
    }
    const esc = (v: unknown) =>
      String(v ?? '—')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');
    const logoSrc = resolveFileUrl(tenant?.logoUrl);
    const photoSrc = resolveFileUrl(emp.profile_photo ?? day?.profile_photo);
    const contactsRows =
      details!.emergencyContacts.length === 0
        ? `<tr><td colspan="3" style="color:#64748b;text-align:center;padding:8px">None listed</td></tr>`
        : details!.emergencyContacts
            .map(
              (c) =>
                `<tr><td>${esc(c.contact_name)}</td><td>${esc(c.relationship)}</td><td>${esc(c.phone)}</td></tr>`
            )
            .join('');

    win.document.write(`<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <title>${esc(name)} - Employee Onboarding Form</title>
  <style>
    @page { size: A4; margin: 14mm; }
    * { box-sizing: border-box; font-family: Arial, Helvetica, sans-serif; }
    body { margin: 0; color: #0f172a; font-size: 12px; line-height: 1.45; }
    .header { display: flex; justify-content: space-between; align-items: center; border-bottom: 2px solid #0f172a; padding-bottom: 12px; margin-bottom: 16px; }
    .brand { display: flex; align-items: center; gap: 12px; }
    .brand img { max-height: 54px; max-width: 150px; object-fit: contain; }
    .brand h1 { margin: 0; font-size: 18px; text-transform: uppercase; letter-spacing: 0.5px; }
    .brand p { margin: 2px 0 0; font-size: 11px; color: #475569; }
    .meta { text-align: right; }
    .meta .code { font-family: monospace; font-size: 14px; font-weight: bold; }
    .meta .date { font-size: 11px; color: #64748b; }
    .top-grid { display: flex; gap: 16px; align-items: flex-start; margin-bottom: 18px; }
    table { width: 100%; border-collapse: collapse; }
    th, td { border: 1px solid #cbd5e1; padding: 7px 10px; text-align: left; vertical-align: top; }
    th, .lbl { background: #f8fafc; font-weight: 700; color: #334155; width: 135px; }
    .photo-box { width: 112px; height: 134px; border: 1px solid #94a3b8; flex-shrink: 0; display: flex; align-items: center; justify-content: center; background: #f8fafc; overflow: hidden; }
    .photo-box img { width: 100%; height: 100%; object-fit: cover; }
    h2 { font-size: 11px; text-transform: uppercase; letter-spacing: 0.6px; color: #334155; margin: 16px 0 6px; }
    .sigs { display: grid; grid-template-columns: 1fr 1fr; gap: 48px; margin-top: 48px; }
    .sig-line { border-top: 1px solid #0f172a; padding-top: 6px; text-align: center; font-weight: 600; font-size: 11px; }
  </style>
</head>
<body>
  <div class="header">
    <div class="brand">
      ${logoSrc ? `<img src="${esc(logoSrc)}" alt="" />` : ''}
      <div>
        <h1>${esc(tenant?.tenantName || 'Company')}</h1>
        <p>Employee Onboarding &amp; KYC Record Form</p>
      </div>
    </div>
    <div class="meta">
      <div class="code">${esc(emp.employee_code)}</div>
      <div class="date">Printed: ${new Date().toLocaleDateString()}</div>
    </div>
  </div>

  <div class="top-grid">
    <table>
      <tr><td class="lbl">Full Name</td><td>${esc(name)}</td><td class="lbl">Employee Code</td><td>${esc(emp.employee_code)}</td></tr>
      <tr><td class="lbl">Phone</td><td>${esc(emp.phone)}</td><td class="lbl">Email</td><td>${esc(email)}</td></tr>
      <tr><td class="lbl">Branch</td><td>${esc(emp.branch_name)}</td><td class="lbl">Department</td><td>${esc(emp.department_name)}</td></tr>
      <tr><td class="lbl">Designation</td><td>${esc(emp.designation_name)}</td><td class="lbl">Joining Date</td><td>${esc(emp.joining_date?.slice(0, 10))}</td></tr>
      <tr><td class="lbl">Shift</td><td>${esc(emp.shift_name)}</td><td class="lbl">Manager</td><td>${esc(emp.reporting_manager_name)}</td></tr>
      <tr><td class="lbl">Aadhaar Number</td><td>${esc(inGroups(ids?.aadhaar ?? emp.aadhaar_masked ?? ''))}</td><td class="lbl">PAN Number</td><td>${esc(ids?.pan ?? emp.pan_masked)}</td></tr>
      <tr><td class="lbl">Address</td><td colspan="3">${esc(emp.address)}</td></tr>
    </table>
    <div class="photo-box">
      ${photoSrc ? `<img src="${esc(photoSrc)}" alt="" />` : `<span style="font-size:10px;color:#94a3b8;text-align:center;padding:6px">Passport Photo</span>`}
    </div>
  </div>

  <h2>Emergency Contacts</h2>
  <table>
    <thead><tr><th>Name</th><th>Relationship</th><th>Phone</th></tr></thead>
    <tbody>${contactsRows}</tbody>
  </table>

  <div class="sigs">
    <div class="sig-line">Employee Signature &amp; Date</div>
    <div class="sig-line">Authorized HR / Admin Signature</div>
  </div>
  <script>window.onload = function() { setTimeout(function() { window.print(); }, 250); };</script>
</body>
</html>`);
    win.document.close();
  };

  return (
    <>
    <article className="card overflow-hidden rounded-2xl border border-slate-200 bg-white text-sm print:hidden">
      <header className="metal-dark flex items-center gap-4 p-5 text-white">
        <div className="relative">
          <Avatar
            name={name}
            photo={emp?.profile_photo ?? day?.profile_photo}
            className="h-20 w-20 text-2xl ring-2 ring-white/60"
          />
          {canEdit && (
            <label className="absolute -bottom-1 -right-1 flex h-8 w-8 cursor-pointer items-center justify-center rounded-full bg-white text-slate-900 shadow-lg focus-within:ring-2 focus-within:ring-white">
              <Camera className="h-4 w-4" />
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                aria-label={t('Change photo')}
                className="sr-only"
                onChange={(e) => uploadPhoto(e.target.files?.[0])}
              />
            </label>
          )}
        </div>
        <div className="min-w-0 flex-1">
          <h2 className="text-xl font-semibold tracking-tight">{name}</h2>
          <p className="text-white/70">
            {[emp?.designation_name ?? day?.designation_name, emp?.department_name ?? day?.department_name]
              .filter(Boolean)
              .join(', ') || t('No department')}
          </p>
          <p className="text-xs text-white/70">{emp?.employee_code ?? day?.employee_code}</p>
        </div>
        <button
          type="button"
          onClick={printOnboardingForm}
          className="inline-flex items-center gap-1.5 rounded-lg bg-white/10 px-3 py-1.5 text-xs font-medium text-white hover:bg-white/20 print:hidden"
          title={t('Print Onboarding Form & ID Card')}
        >
          <Printer className="h-3.5 w-3.5" />
          {t('Print Form')}
        </button>
      </header>

      {/* Premium Debit-Card-Style Digital ID Card */}
      <div className="px-5 pt-4">
        <div className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-zinc-950 via-zinc-900 to-zinc-800 p-5 text-white shadow-lg border border-zinc-700/60">
          <div className="flex items-start justify-between">
            <div>
              <p className="text-[10px] uppercase tracking-[0.2em] text-zinc-400">
                {tenant?.tenantName || 'FOUNDERS WORKPLACE'}
              </p>
              <p className="text-xs font-semibold text-zinc-200 mt-0.5 flex items-center gap-1.5">
                <CreditCard className="h-3.5 w-3.5 text-zinc-400" />
                {t('OFFICIAL EMPLOYEE ID')}
              </p>
            </div>
            {/* Metallic EMV-style chip */}
            <div className="h-7 w-10 rounded-md bg-gradient-to-br from-amber-200 via-yellow-300 to-amber-500 opacity-90 shadow-inner border border-amber-100/50" />
          </div>

          <div className="mt-4 flex items-center gap-3.5">
            <Avatar
              name={name}
              photo={emp?.profile_photo ?? day?.profile_photo}
              className="h-12 w-12 text-base ring-2 ring-zinc-400/50"
            />
            <div className="min-w-0">
              <p className="text-base font-semibold tracking-wide truncate">{name.toUpperCase()}</p>
              <p className="text-[11px] text-zinc-300 truncate">
                {[emp?.designation_name ?? day?.designation_name, emp?.department_name ?? day?.department_name]
                  .filter(Boolean)
                  .join(' · ') || t('Staff Member')}
              </p>
            </div>
          </div>

          <div className="mt-4 flex items-end justify-between border-t border-white/10 pt-3">
            <div>
              <p className="text-[9px] uppercase tracking-wider text-zinc-400">{t('Card / Emp ID')}</p>
              <p className="font-mono text-sm font-semibold tracking-widest text-zinc-100">
                {inGroups(String(emp?.employee_code ?? day?.employee_code ?? 'PTS-0001'))}
              </p>
            </div>
            <div className="text-right">
              <p className="text-[9px] uppercase tracking-wider text-zinc-400">{t('Status')}</p>
              <p className="text-xs font-semibold text-emerald-400">
                {emp?.employment_status || 'ACTIVE'}
              </p>
            </div>
          </div>
        </div>
      </div>

      {day && status && (
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2 bg-slate-50 px-5 py-3">
          <span className="flex items-center gap-2 font-medium">
            <span
              className="flex h-5 w-5 items-center justify-center rounded-full text-white"
              style={{ background: status.color }}
            >
              <status.icon className="h-3 w-3" strokeWidth={3} />
            </span>
            {day.isLate && day.isEarly ? t('Came late, left early') : status.label}
          </span>
          <span className="text-slate-600">{t('In {time}', { time: time(day.login_time) })}</span>
          <span className="text-slate-600">{t('Out {time}', { time: time(day.logout_time) })}</span>
          {day.logout_time && <span className="text-slate-600">{t('{n} hours', { n: day.working_hours })}</span>}
        </div>
      )}

      {emp && (
        <>
          <Section
            title={t('Contact')}
            action={
              canEdit && (
                <button
                  className={textButton}
                  onClick={() =>
                    setForm({
                      fullName: name,
                      phone: emp.phone ?? '',
                      alternateEmail: emp.alternate_email ?? '',
                      address: emp.address ?? '',
                      aadhaar: '',
                      pan: '',
                    })
                  }
                >
                  <Pencil className="h-3 w-3" /> {t('Edit')}
                </button>
              )
            }
          >
            <ul className="space-y-2">
              <li className="flex items-center gap-2.5">
                <Phone className="h-4 w-4 shrink-0 text-slate-400" />
                {emp.phone ? <a href={`tel:${emp.phone}`}>{emp.phone}</a> : t('No phone number')}
              </li>
              <li className="flex items-center gap-2.5">
                <Mail className="h-4 w-4 shrink-0 text-slate-400" />
                {email ? <a href={`mailto:${email}`} className="break-all">{email}</a> : t('No email')}
              </li>
              <li className="flex items-start gap-2.5">
                <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" />
                {emp.address || t('No address')}
              </li>
            </ul>
          </Section>

          {canEdit && (
            <Section
              title={t('Identity')}
              action={
                !ids &&
                (emp.aadhaar_masked || emp.pan_masked) && (
                  <button className={textButton} onClick={showIds} title={t('Each view is logged')}>
                    <Eye className="h-3 w-3" /> {t('Show numbers')}
                  </button>
                )
              }
            >
              <dl className="grid grid-cols-2 gap-3 tabular-nums">
                <Fact label={t('Aadhaar number')}>{inGroups(ids?.aadhaar ?? emp.aadhaar_masked ?? '')}</Fact>
                <Fact label={t('PAN number')}>{ids?.pan ?? emp.pan_masked}</Fact>
              </dl>
            </Section>
          )}

          <Section title={t('Emergency contact')}>
            {details!.emergencyContacts.length === 0 && <p>{t('No emergency contact')}</p>}
            <ul className="space-y-2">
              {details!.emergencyContacts.map((c) => (
                <li key={c.id} className="flex flex-wrap justify-between gap-x-4">
                  <span className="font-medium">
                    {c.contact_name} <span className="text-slate-500">({c.relationship})</span>
                  </span>
                  <a href={`tel:${c.phone}`}>{c.phone}</a>
                </li>
              ))}
            </ul>
          </Section>

          <Section title={t('Work')}>
            <dl className="grid grid-cols-2 gap-3">
              <Fact label={t('Branch')}>{emp.branch_name}</Fact>
              <Fact label={t('Shift')}>{emp.shift_name}</Fact>
              <Fact label={t('Manager')}>{emp.reporting_manager_name}</Fact>
              <Fact label={t('Joined')}>{emp.joining_date?.slice(0, 10)}</Fact>
            </dl>
          </Section>
        </>
      )}

      <Modal open={Boolean(form)} onClose={() => setForm(null)} title={t('Edit details')}>
        {form && (
          <form onSubmit={save} className="space-y-3 text-xs">
            {(
              [
                ['fullName', 'Full name', ''],
                ['phone', 'Contact number', ''],
                ['alternateEmail', 'Email', ''],
                ['address', 'Address', ''],
                ['aadhaar', 'Aadhaar number', emp?.aadhaar_masked ?? '12 digits'],
                ['pan', 'PAN number', emp?.pan_masked ?? 'ABCDE1234F'],
              ] as const
            ).map(([key, label, hint]) => (
              <label key={key} className="block">
                <span className="mb-1 block font-medium text-slate-700">{label}</span>
                <input
                  value={form[key]}
                  type={key === 'alternateEmail' ? 'email' : 'text'}
                  placeholder={hint}
                  autoComplete="off"
                  onChange={(e) => setForm({ ...form, [key]: e.target.value })}
                  className={inputClass}
                />
              </label>
            ))}
            <p className="text-slate-500">
              {t('Aadhaar and PAN are stored encrypted. An empty box keeps the saved value.')}
            </p>
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setForm(null)}
                className="rounded-lg border border-slate-200 px-3 py-2"
              >
                {t('Cancel')}
              </button>
              <button
                type="submit"
                disabled={saving}
                className="rounded-lg bg-slate-900 px-4 py-2 font-medium text-white disabled:opacity-50"
              >
                {t('Save')}
              </button>
            </div>
          </form>
        )}
      </Modal>
    </article>

    {/* Standard Printable Employee Onboarding & KYC Form (shown only on Print) */}
    {emp && (
      <section className="hidden print:block bg-white text-slate-900 p-6 text-xs">
        <div className="flex items-center justify-between border-b-2 border-slate-900 pb-4 mb-5">
          <div className="flex items-center gap-3">
            {tenant?.logoUrl && (
              <img src={tenant.logoUrl} alt={tenant.tenantName} className="h-14 w-auto max-w-[140px] object-contain" />
            )}
            <div>
              <h1 className="text-lg font-bold uppercase tracking-wide">{tenant?.tenantName || 'Company'}</h1>
              <p className="text-[11px] text-slate-600">{t('Employee Onboarding & KYC Record Form')}</p>
            </div>
          </div>
          <div className="text-right">
            <p className="font-mono font-bold text-sm">{emp.employee_code}</p>
            <p className="text-[11px] text-slate-500">{t('Printed')}: {new Date().toLocaleDateString()}</p>
          </div>
        </div>

        <div className="flex items-start justify-between gap-6 mb-5">
          <table className="w-full border-collapse border border-slate-300 text-xs">
            <tbody>
              <tr>
                <td className="border border-slate-300 bg-slate-50 px-3 py-2 font-semibold w-40">{t('Full Name')}</td>
                <td className="border border-slate-300 px-3 py-2">{name}</td>
                <td className="border border-slate-300 bg-slate-50 px-3 py-2 font-semibold w-36">{t('Employee Code')}</td>
                <td className="border border-slate-300 px-3 py-2 font-mono">{emp.employee_code}</td>
              </tr>
              <tr>
                <td className="border border-slate-300 bg-slate-50 px-3 py-2 font-semibold">{t('Phone')}</td>
                <td className="border border-slate-300 px-3 py-2">{emp.phone || '—'}</td>
                <td className="border border-slate-300 bg-slate-50 px-3 py-2 font-semibold">{t('Email')}</td>
                <td className="border border-slate-300 px-3 py-2">{email || '—'}</td>
              </tr>
              <tr>
                <td className="border border-slate-300 bg-slate-50 px-3 py-2 font-semibold">{t('Branch')}</td>
                <td className="border border-slate-300 px-3 py-2">{emp.branch_name || '—'}</td>
                <td className="border border-slate-300 bg-slate-50 px-3 py-2 font-semibold">{t('Department')}</td>
                <td className="border border-slate-300 px-3 py-2">{emp.department_name || '—'}</td>
              </tr>
              <tr>
                <td className="border border-slate-300 bg-slate-50 px-3 py-2 font-semibold">{t('Designation')}</td>
                <td className="border border-slate-300 px-3 py-2">{emp.designation_name || '—'}</td>
                <td className="border border-slate-300 bg-slate-50 px-3 py-2 font-semibold">{t('Joining Date')}</td>
                <td className="border border-slate-300 px-3 py-2">{emp.joining_date?.slice(0, 10) || '—'}</td>
              </tr>
              <tr>
                <td className="border border-slate-300 bg-slate-50 px-3 py-2 font-semibold">{t('Shift')}</td>
                <td className="border border-slate-300 px-3 py-2">{emp.shift_name || '—'}</td>
                <td className="border border-slate-300 bg-slate-50 px-3 py-2 font-semibold">{t('Reporting Manager')}</td>
                <td className="border border-slate-300 px-3 py-2">{emp.reporting_manager_name || '—'}</td>
              </tr>
              <tr>
                <td className="border border-slate-300 bg-slate-50 px-3 py-2 font-semibold">{t('Aadhaar Number')}</td>
                <td className="border border-slate-300 px-3 py-2 font-mono">{inGroups(ids?.aadhaar ?? emp.aadhaar_masked ?? '') || '—'}</td>
                <td className="border border-slate-300 bg-slate-50 px-3 py-2 font-semibold">{t('PAN Number')}</td>
                <td className="border border-slate-300 px-3 py-2 font-mono">{ids?.pan ?? emp.pan_masked ?? '—'}</td>
              </tr>
              <tr>
                <td className="border border-slate-300 bg-slate-50 px-3 py-2 font-semibold">{t('Address')}</td>
                <td colSpan={3} className="border border-slate-300 px-3 py-2">{emp.address || '—'}</td>
              </tr>
            </tbody>
          </table>
          <div className="shrink-0 w-28 h-32 border border-slate-400 flex items-center justify-center overflow-hidden bg-slate-50">
            {emp.profile_photo ? (
              <img src={emp.profile_photo} alt={name} className="w-full h-full object-cover" />
            ) : (
              <span className="text-[10px] text-slate-400 text-center px-2">{t('Passport Photo')}</span>
            )}
          </div>
        </div>

        <h2 className="font-bold uppercase text-[11px] text-slate-700 mb-2">{t('Emergency Contacts')}</h2>
        <table className="w-full border-collapse border border-slate-300 text-xs mb-8">
          <thead>
            <tr className="bg-slate-50">
              <th className="border border-slate-300 px-3 py-1.5 text-left">{t('Name')}</th>
              <th className="border border-slate-300 px-3 py-1.5 text-left">{t('Relationship')}</th>
              <th className="border border-slate-300 px-3 py-1.5 text-left">{t('Phone')}</th>
            </tr>
          </thead>
          <tbody>
            {details!.emergencyContacts.length === 0 ? (
              <tr>
                <td colSpan={3} className="border border-slate-300 px-3 py-2 text-slate-400">{t('None listed')}</td>
              </tr>
            ) : (
              details!.emergencyContacts.map((c) => (
                <tr key={c.id}>
                  <td className="border border-slate-300 px-3 py-1.5">{c.contact_name}</td>
                  <td className="border border-slate-300 px-3 py-1.5">{c.relationship}</td>
                  <td className="border border-slate-300 px-3 py-1.5">{c.phone}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>

        <div className="grid grid-cols-2 gap-12 pt-10 text-xs">
          <div className="border-t border-slate-700 pt-2 text-center font-medium">{t('Employee Signature & Date')}</div>
          <div className="border-t border-slate-700 pt-2 text-center font-medium">{t('Authorized HR / Admin Signature')}</div>
        </div>
      </section>
    )}
    </>
  );
}
