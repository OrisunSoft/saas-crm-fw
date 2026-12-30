import { dateLocale } from './i18n';

/**
 * Formats a UTC ISO timestamp from MySQL into the tenant's local timezone.
 */
export function formatInTimezone(
  utcString: string | null | undefined,
  timeZone = 'Asia/Kolkata',
  options: Intl.DateTimeFormatOptions = {
    dateStyle: 'medium',
    timeStyle: 'short',
  }
): string {
  if (!utcString) return '—';
  const d = new Date(utcString);
  if (Number.isNaN(d.getTime())) return String(utcString);
  return new Intl.DateTimeFormat(dateLocale, {
    timeZone,
    ...options,
  }).format(d);
}

/** "12 Dec, Fri" for a plain date like 2026-12-12. */
export function formatDay(date: string): string {
  const day = new Date(`${date}T00:00Z`);
  const part = (options: Intl.DateTimeFormatOptions) =>
    day.toLocaleDateString(dateLocale, { timeZone: 'UTC', ...options });
  return `${part({ day: 'numeric', month: 'short' })}, ${part({ weekday: 'short' })}`;
}

export function formatCurrencyINR(amount: number | string | null | undefined): string {
  const num = Number(amount || 0);
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 2,
  }).format(num);
}

/** Saves a file that was made in the browser. */
export function downloadFile(content: BlobPart, name: string) {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([content]));
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

/** "2026-12-23T09:05" on the clock of the business, for date and time fields. */
export function toLocalInput(utc: string | null | undefined, timeZone = 'Asia/Kolkata'): string {
  if (!utc) return '';
  return new Date(utc).toLocaleString('sv-SE', { timeZone }).slice(0, 16).replace(' ', 'T');
}

/** Today, or some days away from it, as YYYY-MM-DD where the client works. */
export function localDay(timeZone = 'Asia/Kolkata', daysFromToday = 0): string {
  const day = new Date(Date.now() + daysFromToday * 86_400_000);
  return day.toLocaleDateString('en-CA', { timeZone });
}

export function formatMonth(month: string): string {
  return new Date(`${month}-01T00:00Z`).toLocaleDateString(dateLocale, {
    timeZone: 'UTC', month: 'long', year: 'numeric',
  });
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.ceil(bytes / 1024)} KB`;
  if (bytes < 1024 ** 3) return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
  return `${(bytes / 1024 ** 3).toFixed(1)} GB`;
}
