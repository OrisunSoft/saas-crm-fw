import { t } from './i18n';
import { Armchair, CalendarOff, Check, Clock, LogOut, X } from 'lucide-react';

export type DayStatus = 'PRESENT' | 'LATE' | 'EARLY' | 'LEAVE' | 'ABSENT' | 'NOT_DUE';

export interface PersonDay {
  id: number;
  full_name: string;
  employee_code: string;
  branch_name: string | null;
  department_name: string | null;
  designation_name: string | null;
  shift_name: string | null;
  profile_photo: string | null;
  login_time: string | null;
  logout_time: string | null;
  working_hours: number;
  status: DayStatus;
  isLate: boolean;
  isEarly: boolean;
}

export interface AttendanceOverview {
  date: string;
  people: PersonDay[];
  trend: ({ date: string } & Record<DayStatus, number>)[];
}

// Each status also has its own icon, because color-blind people cannot tell all six colors apart.
// The order keeps similar colors away from each other in the stacked chart.
export const STATUSES = [
  { key: 'PRESENT', label: t('Present'), color: '#0aac23', icon: Check },
  { key: 'LATE', label: t('Came late'), color: '#fbb315', icon: Clock },
  { key: 'EARLY', label: t('Left early'), color: '#b061d6', icon: LogOut },
  { key: 'ABSENT', label: t('Not present'), color: '#dc3c3d', icon: X },
  { key: 'LEAVE', label: t('On leave'), color: '#338ced', icon: CalendarOff },
  { key: 'NOT_DUE', label: t('Day off / not started'), color: '#6a6a6f', icon: Armchair },
] as const;

export const statusInfo = (status: DayStatus) => STATUSES.find((s) => s.key === status)!;
