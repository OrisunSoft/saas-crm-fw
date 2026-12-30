import { t } from './i18n';

interface Line {
  label: string;
  note?: string;
  full?: number;
  amount: number;
}

export interface Payslip {
  employee: {
    id: number;
    name: string;
    code: string;
    designation: string | null;
    department: string | null;
    joinedOn: string | null;
    pan: string | null;
    uan: string | null;
  };
  days: {
    total: number;
    worked: number;
    halfDays: number;
    paid: number;
    paidLeave: number;
    unpaidLeave: number;
    absent: number;
    off: number;
    lateDays: number;
    earlyDays: number;
  };
  earnings: Line[];
  deductions: Line[];
  gross: number;
  totalDeductions: number;
  net: number;
  problems: { date: string; text: string }[];
}

export interface Business {
  legal_name: string | null;
  address: string | null;
  phone: string | null;
  email: string | null;
  website: string | null;
  gstin: string | null;
  pan: string | null;
  tan: string | null;
  pf_code: string | null;
  esi_code: string | null;
  logo_url: string | null;
  late_rule: string;
  late_after_minutes: number;
  early_rule: string;
  early_after_minutes: number;
  pf_percent: number;
  pf_wage_limit: number;
  esi_percent: number;
  esi_wage_limit: number;
  professional_tax: number;
  professional_tax_from: number;
}

// The server sends these English texts. Listed here so that they get translated.
t('Basic pay');
t('House rent allowance');
t('Other allowances');
t('Late arrival');
t('Early check-out');
t('Provident fund (PF)');
t('State insurance (ESI)');
t('Professional tax');
t('Income tax (TDS)');
t('Advance repaid');
t('No check-in');
t('No check-out');
t('No shift is set');

/** Whole rupees with Indian commas, like ₹1,20,500. */
export const rupees = (amount: number) =>
  `${amount < 0 ? '-' : ''}₹${Math.abs(Math.round(amount)).toLocaleString('en-IN')}`;
