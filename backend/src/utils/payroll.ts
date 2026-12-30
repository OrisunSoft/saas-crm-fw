/**
 * Works out one employee's payslip for one month. No database here, so it is easy to test.
 * All amounts on a payslip are whole rupees, so the lines always add up to the total.
 */
export type TimeRule = 'NONE' | 'BY_MINUTE' | 'HALF_DAY';

export interface PayRules {
  late_rule: TimeRule;
  late_after_minutes: number;
  early_rule: TimeRule;
  early_after_minutes: number;
  pf_percent: number;
  pf_wage_limit: number;
  esi_percent: number;
  esi_wage_limit: number;
  professional_tax: number;
  professional_tax_from: number;
}

export interface Salary {
  basic: number;
  hra: number;
  allowance: number;
  income_tax: number;
  /** Null uses the business rule. */
  professional_tax: number | null;
}

/** Minutes are counted from midnight of the working date, so a night shift ends after 1440. */
export interface PayShift {
  start: number;
  end: number;
  weeklyOffs: string[];
}

export interface WorkedDay {
  status: string;
  login: number | null;
  logout: number | null;
  shift: PayShift | null;
}

export interface PayInput {
  /** Every date of the month, as YYYY-MM-DD. */
  dates: string[];
  /** The local date now. Days from here on are not judged yet. */
  today: string;
  joinedOn: string | null;
  leftOn: string | null;
  shift: PayShift | null;
  days: Map<string, WorkedDay>;
  leaves: { start: string; end: string; days: number; isPaid: boolean }[];
  holidays: Set<string>;
  salary: Salary;
  rules: PayRules;
  /** One-time amounts. A cut is negative. */
  extras: { label: string; amount: number }[];
  advances: { id: number; balance: number; monthly: number }[];
}

export interface PayLine {
  label: string;
  /** Extra words after the label, like "12%". */
  note?: string;
  amount: number;
}

export interface Payslip {
  days: {
    total: number;
    paid: number;
    worked: number;
    halfDays: number;
    off: number;
    paidLeave: number;
    unpaidLeave: number;
    absent: number;
    lateDays: number;
    lateMinutes: number;
    earlyDays: number;
    earlyMinutes: number;
  };
  earnings: (PayLine & { full: number })[];
  deductions: PayLine[];
  gross: number;
  totalDeductions: number;
  net: number;
  advances: { id: number; amount: number }[];
  /** Days a manager should look at before the month is closed. */
  problems: { date: string; text: string }[];
}

const WEEKDAYS = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];
const weekday = (date: string) => WEEKDAYS[new Date(`${date}T00:00Z`).getUTCDay()];

/** Part of a day's pay that is cut for `minutes` missing from a shift. */
function timeCut(rule: TimeRule, minutes: number, allowed: number, shiftMinutes: number): number {
  if (rule === 'NONE' || minutes <= allowed) return 0;
  return rule === 'HALF_DAY' ? 0.5 : minutes / shiftMinutes;
}

export function calculatePayslip(input: PayInput): Payslip {
  const { dates, salary, rules } = input;
  const count = {
    worked: 0, halfDays: 0, off: 0, paidLeave: 0, unpaidLeave: 0, absent: 0,
    lateDays: 0, lateMinutes: 0, earlyDays: 0, earlyMinutes: 0,
  };
  const problems: Payslip['problems'] = [];
  let unpaid = 0;
  let lateCut = 0;
  let earlyCut = 0;

  for (const date of dates) {
    if ((input.joinedOn && date < input.joinedOn) || (input.leftOn && date > input.leftOn)) {
      unpaid++;
      continue;
    }
    const day = input.days.get(date);
    const shift = day?.shift ?? input.shift;
    const cameIn = day && (day.login !== null || ['PRESENT', 'HALF_DAY'].includes(day.status));
    const isOff =
      input.holidays.has(date) ||
      ['HOLIDAY', 'WEEK_OFF'].includes(day?.status ?? '') ||
      Boolean(shift?.weeklyOffs.includes(weekday(date)));

    if (!cameIn && isOff) {
      count.off++;
      continue;
    }

    const leave = input.leaves.find((l) => l.start <= date && l.end >= date);
    const leavePart = leave ? (leave.start === leave.end && leave.days < 1 ? 0.5 : 1) : 0;

    if (!cameIn) {
      // Today and later: nobody can be absent yet, but approved unpaid leave is already known.
      const rest = date >= input.today ? 0 : 1 - leavePart;
      const onLeave = leavePart || (day?.status === 'LEAVE' ? 1 : 0);
      if (leave && !leave.isPaid) {
        count.unpaidLeave += leavePart;
        unpaid += leavePart;
      } else {
        count.paidLeave += onLeave;
      }
      if (onLeave < 1) {
        count.absent += rest;
        unpaid += rest;
      }
      continue;
    }

    if (day.status === 'HALF_DAY') {
      count.halfDays++;
      count.worked += 0.5;
      // Half a day of paid leave covers the half that was not worked. Days off need no cover.
      if (leave?.isPaid) count.paidLeave += 0.5;
      else if (!isOff) unpaid += 0.5;
      continue;
    }

    count.worked++;
    if (day.login === null || day.logout === null) {
      // Paid in full. A forgotten check-out is for a manager to fix, not a reason to cut pay.
      if (date < input.today) {
        const text = day.login === null ? 'No check-in' : 'No check-out';
        problems.push({ date, text });
      }
    }
    if (!shift || isOff || leave) continue;

    const shiftMinutes = shift.end - shift.start;
    const lateMinutes = day.login === null ? 0 : Math.max(0, day.login - shift.start);
    const earlyMinutes = day.logout === null ? 0 : Math.max(0, shift.end - day.logout);
    const late = timeCut(rules.late_rule, lateMinutes, rules.late_after_minutes, shiftMinutes);
    const early = timeCut(rules.early_rule, earlyMinutes, rules.early_after_minutes, shiftMinutes);
    if (late) {
      count.lateDays++;
      count.lateMinutes += Math.round(lateMinutes);
      lateCut += Math.min(late, 1);
    }
    if (early) {
      count.earlyDays++;
      count.earlyMinutes += Math.round(earlyMinutes);
      // Both cuts together never take more than the day itself.
      earlyCut += Math.min(early, 1 - Math.min(late, 1));
    }
  }

  const paid = dates.length - unpaid;
  const earn = (label: string, full: number) => ({
    label,
    full,
    amount: Math.round((full * paid) / dates.length),
  });
  const earnings = [
    earn('Basic pay', salary.basic),
    earn('House rent allowance', salary.hra),
    earn('Other allowances', salary.allowance),
  ].filter((line) => line.full > 0);
  const basicEarned = earnings.find((line) => line.label === 'Basic pay')?.amount ?? 0;
  const wages = earnings.reduce((sum, line) => sum + line.amount, 0);
  const fullPay = salary.basic + salary.hra + salary.allowance;
  for (const extra of input.extras.filter((e) => e.amount > 0)) {
    const amount = Math.round(extra.amount);
    earnings.push({ label: extra.label, full: amount, amount });
  }
  const gross = earnings.reduce((sum, line) => sum + line.amount, 0);

  const deductions: PayLine[] = [];
  let left = gross;
  const take = (label: string, amount: number, note?: string) => {
    const taken = Math.min(Math.round(amount), left);
    if (taken <= 0) return 0;
    deductions.push({ label, note, amount: taken });
    left -= taken;
    return taken;
  };

  const dayPay = fullPay / dates.length;
  take('Late arrival', dayPay * lateCut, `${count.lateDays}× · ${count.lateMinutes} min`);
  take('Early check-out', dayPay * earlyCut, `${count.earlyDays}× · ${count.earlyMinutes} min`);
  const limited = (wage: number, limit: number) => (limit > 0 ? Math.min(wage, limit) : wage);
  take(
    'Provident fund (PF)',
    (limited(basicEarned, rules.pf_wage_limit) * rules.pf_percent) / 100,
    `${rules.pf_percent}%`
  );
  // ESI looks at the full monthly pay to decide who is covered, then rounds up.
  if (!rules.esi_wage_limit || fullPay <= rules.esi_wage_limit) {
    const esi = Math.ceil(Number(((wages * rules.esi_percent) / 100).toFixed(2)));
    take('State insurance (ESI)', esi, `${rules.esi_percent}%`);
  }
  const ruleTax = wages > rules.professional_tax_from ? rules.professional_tax : 0;
  take('Professional tax', salary.professional_tax ?? ruleTax);
  take('Income tax (TDS)', salary.income_tax);
  for (const extra of input.extras.filter((e) => e.amount < 0)) take(extra.label, -extra.amount);

  // Indian wage law keeps all deductions together to half of the pay, so the advance waits.
  let room = Math.floor(gross / 2) - (gross - left);
  const advances: Payslip['advances'] = [];
  let repaid = 0;
  for (const advance of input.advances) {
    const amount = Math.round(Math.min(advance.monthly, advance.balance, room));
    if (amount <= 0) continue;
    advances.push({ id: advance.id, amount });
    repaid += amount;
    room -= amount;
  }
  take('Advance repaid', repaid);

  return {
    days: { total: dates.length, paid, ...count },
    earnings,
    deductions,
    gross,
    totalDeductions: gross - left,
    net: left,
    advances,
    problems,
  };
}
