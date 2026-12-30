/**
 * Formats a JS Date (UTC) as YYYY-MM-DD HH:MM:SS for MySQL DATETIME columns.
 */
export function toMySqlUtcDatetime(date: Date = new Date()): string {
  return date.toISOString().slice(0, 19).replace('T', ' ');
}

// Making a formatter is slow, and the same few are needed thousands of times.
const formatters = new Map<string, Intl.DateTimeFormat>();
function formatter(locale: string, options: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
  const key = locale + options.timeZone;
  const found = formatters.get(key) ?? new Intl.DateTimeFormat(locale, options);
  formatters.set(key, found);
  return found;
}

/**
 * Computes the local business YYYY-MM-DD date in the given IANA timezone (e.g. 'Asia/Kolkata').
 */
export function getLocalBusinessDate(date: Date, timeZone: string): string {
  // Canadian English writes dates as YYYY-MM-DD.
  return formatter('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);
}

/**
 * Computes local HH:MM:SS in the given IANA timezone.
 */
export function getLocalTimeString(date: Date, timeZone: string): string {
  return formatter('en-GB', {
    timeZone,
    hourCycle: 'h23',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).format(date);
}

/**
 * Haversine distance in meters between two GPS coordinates.
 */
export function haversineMeters(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number
): number {
  const R = 6371000;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) *
      Math.cos(toRad(lat2)) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c * 100) / 100;
}

/** A local YYYY-MM-DDTHH:MM in the given timezone, as a UTC Date. */
export function localToUtc(local: string, timeZone: string): Date {
  const guess = new Date(`${local.length === 16 ? `${local}:00` : local}Z`);
  const localText = `${getLocalBusinessDate(guess, timeZone)}T${getLocalTimeString(guess, timeZone)}Z`;
  const offset = new Date(localText).getTime() - guess.getTime();
  return new Date(guess.getTime() - offset);
}

/** Last second of a local YYYY-MM-DD date in the given timezone, as a UTC Date. */
export const endOfLocalDay = (date: string, timeZone: string): Date =>
  localToUtc(`${date}T23:59:59`, timeZone);
