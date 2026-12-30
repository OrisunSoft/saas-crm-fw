import { t } from './i18n';

export interface Stage {
  key: string;
  label: string;
  color: string;
}

/** Neighbours in this order stay different for color-blind people. */
export const CHART_COLORS = ['#2a9d4a', '#3f8fd8', '#5a4fc4', '#d9582f', '#d99a0a', '#a645a8'];
const GRAY = '#86868b';

export const DEAL_STAGES: Stage[] = [
  { key: 'NEW', label: t('New'), color: CHART_COLORS[0] },
  { key: 'QUALIFICATION', label: t('Qualification'), color: CHART_COLORS[1] },
  { key: 'PROPOSAL', label: t('Proposal'), color: CHART_COLORS[2] },
  { key: 'NEGOTIATION', label: t('Negotiation'), color: CHART_COLORS[3] },
  { key: 'WON', label: t('Won'), color: CHART_COLORS[4] },
  { key: 'LOST', label: t('Lost'), color: CHART_COLORS[5] },
];

export const LEAD_STAGES: Stage[] = [
  { key: 'NEW', label: t('New'), color: CHART_COLORS[0] },
  { key: 'CONTACTED', label: t('Contacted'), color: CHART_COLORS[1] },
  { key: 'PROPOSAL_SENT', label: t('Proposal sent'), color: CHART_COLORS[2] },
  { key: 'DEMO_SCHEDULED', label: t('Demo scheduled'), color: CHART_COLORS[3] },
  { key: 'NEGOTIATION', label: t('Negotiation'), color: CHART_COLORS[4] },
  { key: 'CLOSED_WON', label: t('Won'), color: CHART_COLORS[5] },
  { key: 'NOT_CONVERTED', label: t('Not converted'), color: GRAY },
];

export const TASK_STAGES: Stage[] = [
  { key: 'TODO', label: t('To do'), color: CHART_COLORS[0] },
  { key: 'IN_PROGRESS', label: t('In progress'), color: CHART_COLORS[1] },
  { key: 'REVIEW', label: t('Review'), color: CHART_COLORS[2] },
  { key: 'COMPLETED', label: t('Completed'), color: CHART_COLORS[3] },
  { key: 'CANCELLED', label: t('Cancelled'), color: GRAY },
];

/** Counts names for a ring chart: the five biggest, and the rest together as "Other". */
export function countByName(names: (string | null)[], missing: string) {
  const counts = new Map<string, number>();
  names.forEach((name) => counts.set(name || missing, (counts.get(name || missing) ?? 0) + 1));
  const sorted = [...counts].sort((a, b) => b[1] - a[1]);
  const slices = sorted.slice(0, 5).map(([label, value], i) => ({
    label,
    value,
    color: CHART_COLORS[i],
  }));
  const rest = sorted.slice(5).reduce((sum, [, value]) => sum + value, 0);
  return rest ? [...slices, { label: t('Other'), value: rest, color: GRAY }] : slices;
}
