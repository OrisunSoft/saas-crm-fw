// Self-check for the payslip calculation. Uses no database.
import assert from 'node:assert/strict';
import { calculatePayslip, PayInput, WorkedDay } from '../utils/payroll.js';

// November 2026 has 30 days and starts on a Sunday, so 5 Sundays off and 25 working days.
const dates = Array.from({ length: 30 }, (_, i) => `2026-11-${String(i + 1).padStart(2, '0')}`);
const shift = { start: 570, end: 1110, weeklyOffs: ['SUN'] }; // 09:30 to 18:30
const day = (change: Partial<WorkedDay> = {}): WorkedDay => ({
  status: 'PRESENT', login: 565, logout: 1115, shift, ...change,
});
const isSunday = (date: string) => new Date(`${date}T00:00Z`).getUTCDay() === 0;

function slip(changedDays: Record<string, WorkedDay | null> = {}, change: Partial<PayInput> = {}) {
  const days = new Map(dates.filter((d) => !isSunday(d)).map((d) => [d, day()]));
  for (const [date, value] of Object.entries(changedDays)) {
    if (value) days.set(`2026-11-${date}`, value);
    else days.delete(`2026-11-${date}`);
  }
  return calculatePayslip({
    dates, today: '2026-12-10', joinedOn: null, leftOn: null, shift, days,
    leaves: [], holidays: new Set(),
    salary: { basic: 15000, hra: 9000, allowance: 6000, income_tax: 0, professional_tax: null },
    rules: {
      late_rule: 'BY_MINUTE', late_after_minutes: 15, early_rule: 'BY_MINUTE', early_after_minutes: 15,
      pf_percent: 0, pf_wage_limit: 25000, esi_percent: 0, esi_wage_limit: 21000,
      professional_tax: 0, professional_tax_from: 0,
    },
    extras: [], advances: [], ...change,
  });
}
const rules = (change: object) => ({ rules: { ...base, ...change } });
const base = {
  late_rule: 'NONE' as const, late_after_minutes: 15, early_rule: 'NONE' as const, early_after_minutes: 15,
  pf_percent: 12, pf_wage_limit: 25000, esi_percent: 0.75, esi_wage_limit: 21000,
  professional_tax: 200, professional_tax_from: 10000,
};
const leave = (start: string, end: string, days: number, isPaid: boolean) => ({
  leaves: [{ start: `2026-11-${start}`, end: `2026-11-${end}`, days, isPaid }],
});
const cut = (s: ReturnType<typeof slip>, label: string) =>
  s.deductions.find((d) => d.label === label)?.amount ?? 0;

// Pay is 30,000 for 30 days, so one day is 1,000.
assert.equal(slip().net, 30000);
assert.equal(slip({ '03': null }).net, 29000, 'absent');
assert.equal(slip({ '03': day({ status: 'HALF_DAY', logout: 720 }) }).net, 29500, 'half day, cut once');
assert.equal(slip({ '03': null }, leave('03', '03', 1, true)).net, 30000, 'paid leave');
assert.equal(slip({ '03': null }, leave('03', '03', 1, false)).net, 29000, 'unpaid leave');
assert.equal(slip({ '03': null }, leave('03', '03', 0.5, true)).net, 29500, 'half leave, half absent');
assert.equal(
  slip({ '03': day({ status: 'HALF_DAY', logout: 720 }) }, leave('03', '03', 0.5, true)).net, 30000,
  'half worked, half on paid leave'
);
assert.equal(slip({ '07': null, '09': null }, leave('07', '09', 2, false)).net, 28000, 'Sunday stays paid');
assert.equal(slip({ '03': null }, { holidays: new Set(['2026-11-03']) }).net, 30000, 'holiday');
assert.equal(slip({}, { joinedOn: '2026-11-16' }).net, 15000, 'joined on the 16th');
assert.equal(slip({}, { leftOn: '2026-11-15' }).net, 15000, 'left on the 15th');

// Late by 15 minutes is allowed. 54 minutes of a 540 minute shift is a tenth of a day.
assert.equal(slip({ '03': day({ login: 585 }) }).net, 30000);
assert.equal(cut(slip({ '03': day({ login: 624 }) }), 'Late arrival'), 100);
assert.equal(cut(slip({ '03': day({ logout: 1056 }) }), 'Early check-out'), 100);
const allGone = slip({ '03': day({ login: 1100, logout: 1101 }) });
assert.ok(allGone.totalDeductions <= 1000, 'never more than the day itself');
const halfDayRule = { late_rule: 'HALF_DAY' as const, early_rule: 'HALF_DAY' as const };
const both = slip({ '03': day({ login: 600, logout: 1080 }) }, {
  rules: { ...base, ...halfDayRule, pf_percent: 0, esi_percent: 0, professional_tax: 0 },
});
assert.equal(both.totalDeductions, 1000, 'late and early on one day is one day');

// Forgotten check-out: full pay, and shown to the manager.
const forgot = slip({ '03': day({ logout: null }) });
assert.deepEqual([forgot.net, forgot.problems], [30000, [{ date: '2026-11-03', text: 'No check-out' }]]);

// Nobody is absent on a day that has not happened.
assert.equal(slip({ '27': null, '28': null }, { today: '2026-11-27' }).net, 30000);

// PF 12% of basic, up to the limit. ESI only for full pay up to 21,000. Professional tax above 10,000.
const taxes = slip({}, rules({}));
assert.deepEqual(
  ['Provident fund (PF)', 'State insurance (ESI)', 'Professional tax'].map((l) => cut(taxes, l)),
  [1800, 0, 200]
);
const salary = { basic: 40000, hra: 0, allowance: 0, income_tax: 2500, professional_tax: 0 };
const high = slip({}, { ...rules({}), salary });
assert.deepEqual([cut(high, 'Provident fund (PF)'), cut(high, 'Professional tax'), high.net], [3000, 0, 34500]);
const low = slip({}, { ...rules({}), salary: { ...salary, basic: 12345, income_tax: 0 } });
assert.equal(cut(low, 'State insurance (ESI)'), 93, '92.59 rounded up');

// Advances: monthly part, then what is left, never above half the pay, never below zero.
const advance = (balance: number, monthly: number) => ({ advances: [{ id: 1, balance, monthly }] });
assert.equal(cut(slip({}, advance(10000, 4000)), 'Advance repaid'), 4000);
assert.equal(cut(slip({}, advance(1500, 4000)), 'Advance repaid'), 1500);
assert.equal(cut(slip({}, advance(90000, 90000)), 'Advance repaid'), 15000);
const broke = slip({}, { joinedOn: '2026-12-01', ...advance(5000, 5000) });
assert.deepEqual([broke.gross, broke.net, broke.advances], [0, 0, []]);

const extras = slip({}, { extras: [{ label: 'Bonus', amount: 2000 }, { label: 'Fine', amount: -500 }] });
assert.equal(extras.net, 31500);
for (const s of [taxes, high, low, extras, allGone]) {
  const sum = (lines: { amount: number }[]) => lines.reduce((total, l) => total + l.amount, 0);
  assert.equal(sum(s.earnings) - sum(s.deductions), s.net);
}
console.log('Payroll checks passed');
