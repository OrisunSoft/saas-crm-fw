import { getLocalBusinessDate, getLocalTimeString } from './time.js';

export type DayStatus = 'PRESENT' | 'LATE' | 'EARLY' | 'LEAVE' | 'ABSENT' | 'NOT_DUE';

const WEEKDAYS = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];
const DAY_MINUTES = 24 * 60;

/** Minutes of a local date and time, so that two local times can be compared. */
export const localMinutes = (date: string, time: string) =>
  Date.parse(`${date}T${time.slice(0, 5)}Z`) / 60_000;

/** One person's status on one local date. Everyone gets exactly one status. */
export function getDayStatus(input: {
  date: string;
  now: Date;
  timezone: string;
  shift: { start: string; end: string; graceMinutes: number; weeklyOffs: string } | null;
  day: { status: string; loginTime: Date | null; logoutTime: Date | null; isLate: boolean } | null;
  stillWorking: boolean;
  onLeave: boolean;
  isHoliday: boolean;
}): { status: DayStatus; isLate: boolean; isEarly: boolean } {
  const { date, now, timezone, shift, day } = input;
  const at = (moment: Date) =>
    localMinutes(getLocalBusinessDate(moment, timezone), getLocalTimeString(moment, timezone));
  const plain = (status: DayStatus) => ({ status, isLate: false, isEarly: false });

  if (day && (day.loginTime || ['PRESENT', 'HALF_DAY'].includes(day.status))) {
    let isEarly = false;
    if (shift && day.logoutTime && !input.stillWorking) {
      const nightShift = shift.end <= shift.start;
      const shiftEnd = localMinutes(date, shift.end) + (nightShift ? DAY_MINUTES : 0);
      isEarly = at(day.logoutTime) < shiftEnd - shift.graceMinutes;
    }
    const status = isEarly ? 'EARLY' : day.isLate ? 'LATE' : 'PRESENT';
    return { status, isLate: day.isLate, isEarly };
  }

  if (input.onLeave || day?.status === 'LEAVE') return plain('LEAVE');

  const weekday = WEEKDAYS[new Date(`${date}T00:00Z`).getUTCDay()];
  const dayOff =
    input.isHoliday ||
    ['HOLIDAY', 'WEEK_OFF'].includes(day?.status ?? '') ||
    Boolean(shift?.weeklyOffs.split(',').includes(weekday));
  const dueAt = localMinutes(date, shift?.start ?? '00:00') + (shift?.graceMinutes ?? 0);

  return plain(dayOff || at(now) <= dueAt ? 'NOT_DUE' : 'ABSENT');
}
