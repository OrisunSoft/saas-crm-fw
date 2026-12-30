import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ChevronDown } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { EmployeeCard } from './EmployeeCard';
import { Drawer } from './ui';
import { DayStatus, PersonDay, STATUSES, statusInfo } from '../lib/attendance';
import { formatInTimezone } from '../lib/format';
import { t } from '../lib/i18n';
import { layoutSeats, STAGE_TOP } from '../lib/seating';

function useSmallScreen() {
  const [query] = useState(() => window.matchMedia('(max-width: 640px)'));
  const [small, setSmall] = useState(query.matches);
  useEffect(() => {
    const update = () => setSmall(query.matches);
    query.addEventListener('change', update);
    return () => query.removeEventListener('change', update);
  }, [query]);
  return small;
}

function initialsOf(name: string): string {
  const parts = name.trim().split(/\s+/);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0] || ''}${parts[parts.length - 1][0] || ''}`.toUpperCase();
}

/** One seat per person. A click on a seat opens the card of that person. */
export function Theatre({ people, onChanged }: {
  people: PersonDay[];
  onChanged: () => void;
}) {
  const { tenant, hasPermission } = useAuth();
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const selected = people.find((p) => p.id === selectedId);
  const [pointed, setPointed] = useState<PersonDay | null>(null);
  const [filter, setFilter] = useState<DayStatus | null>(null);
  const small = useSmallScreen();
  const outerRadius = small ? 260 : 470;
  // A phone needs a wider gap in the middle, because the text there does not shrink.
  const innerRadius = outerRadius * (small ? 0.58 : 0.4);
  const { seats, size, depth } = layoutSeats(people.length, innerRadius, outerRadius);

  const width = 2 * outerRadius + size;
  const height = STAGE_TOP + depth + size / 2 + 8;
  const time = (value: string | null) =>
    value ? formatInTimezone(value, tenant?.timezone, { timeStyle: 'short' }) : '–';

  const count = (status: DayStatus) => people.filter((p) => p.status === status).length;
  const cameIn = count('PRESENT') + count('LATE') + count('EARLY');
  const expected = people.length - count('NOT_DUE');

  return (
    <section
      aria-label={t('Theatre View')}
      className="metal-dark overflow-hidden rounded-2xl p-4 text-white shadow-2xl sm:p-6"
    >
      {/* Mobile: clean dropdown filter */}
      <div className="mb-4 sm:hidden relative max-w-xs mx-auto">
        <select
          aria-label={t('Filter by status')}
          value={filter ?? ''}
          onChange={(e) => setFilter((e.target.value || null) as DayStatus | null)}
          className="w-full appearance-none rounded-xl border border-white/15 bg-white/10 px-3.5 py-2.5 pr-9 text-xs font-medium text-white focus:outline-none focus:ring-2 focus:ring-white/40"
        >
          <option value="" className="bg-slate-900 text-white">
            All statuses ({people.length})
          </option>
          {STATUSES.map((s) => (
            <option key={s.key} value={s.key} className="bg-slate-900 text-white">
              {s.label} ({count(s.key)})
            </option>
          ))}
        </select>
        <ChevronDown className="w-4 h-4 text-white/70 pointer-events-none absolute right-3 top-1/2 -translate-y-1/2" />
      </div>

      {/* Desktop: status filter pills */}
      <div className="mb-4 hidden sm:flex flex-wrap justify-center gap-2">
        {STATUSES.map((s) => (
          <button
            key={s.key}
            onClick={() => setFilter(filter === s.key ? null : s.key)}
            aria-pressed={filter === s.key}
            className={`flex items-center gap-2 rounded-full border px-3 py-1.5 text-xs ${
              filter === s.key
                ? 'border-white bg-white text-black'
                : 'border-white/15 bg-white/10 hover:bg-white/20'
            }`}
          >
            <span
              className="flex h-4 w-4 items-center justify-center rounded-full text-white"
              style={{ background: s.color }}
            >
              <s.icon className="h-2.5 w-2.5" strokeWidth={3} />
            </span>
            {s.label}
            <strong className="font-semibold tabular-nums">{count(s.key)}</strong>
          </button>
        ))}
      </div>

      <div className="overflow-hidden">
        <div
          className="stage relative mx-auto w-full max-w-5xl"
          style={{ aspectRatio: `${width} / ${height}`, minWidth: small ? undefined : (width * 24) / size }}
        >
          <div className="absolute left-1/2 top-0 h-1.5 w-1/3 -translate-x-1/2 rounded-full bg-gradient-to-r from-transparent via-white to-transparent shadow-[0_0_40px_8px_rgba(255,255,255,0.35)]" />

          <div className="pointer-events-none absolute left-1/2 top-[8%] w-[34%] -translate-x-1/2 text-center">
            {pointed ? (
              <div key={pointed.id} className="rise">
                <p className="truncate text-sm font-semibold sm:text-xl">{pointed.full_name}</p>
                <p className="text-xs text-white/70">{statusInfo(pointed.status).label}</p>
                <p className="hidden text-xs text-white/70 sm:block">
                  {pointed.department_name ?? t('No department')}
                </p>
                <p className="hidden text-xs text-white/70 sm:block">
                  {time(pointed.login_time)} – {time(pointed.logout_time)}
                </p>
              </div>
            ) : (
              <div className="rise">
                <p className="text-3xl font-semibold tracking-tight sm:text-6xl">{cameIn}</p>
                <p className="text-xs text-white/70 sm:text-sm">{t('of {expected} came in', { expected })}</p>
              </div>
            )}
          </div>

          {people.map((person, i) => {
            const seat = seats[i];
            const info = statusInfo(person.status);
            return (
              <button
                key={person.id}
                onClick={() => setSelectedId(person.id)}
                onPointerEnter={() => setPointed(person)}
                onPointerLeave={() => setPointed(null)}
                onFocus={() => setPointed(person)}
                onBlur={() => setPointed(null)}
                aria-label={`${person.full_name}: ${info.label}`}
                // The invisible border around the dot makes it easier to hit.
                className="group absolute aspect-square p-[0.4%] outline-offset-0 focus-visible:outline-white rounded-full"
                style={{
                  width: `${(size / width) * 100}%`,
                  left: `${((width / 2 + seat.x - size / 2) / width) * 100}%`,
                  top: `${((STAGE_TOP + seat.y - size / 2) / height) * 100}%`,
                  opacity: filter && filter !== person.status ? 0.15 : 1,
                }}
              >
                <span
                  className="seat block h-full w-full"
                  style={{ animationDelay: `${seat.row * 90 + i * 6}ms` }}
                >
                  <span
                    className="relative flex h-full w-full items-center justify-center rounded-full p-[3px] shadow-[0_4px_12px_rgba(0,0,0,0.55)] transition-transform duration-300 group-hover:scale-125 group-focus-visible:scale-125"
                    style={{ background: info.color }}
                  >
                    {person.profile_photo ? (
                      <img
                        src={person.profile_photo}
                        alt={person.full_name}
                        loading="lazy"
                        className="h-full w-full rounded-full object-cover bg-slate-900"
                      />
                    ) : (
                      <span className="flex h-full w-full items-center justify-center rounded-full bg-slate-900 text-[9px] sm:text-[10px] font-semibold text-white">
                        {initialsOf(person.full_name)}
                      </span>
                    )}
                    <span
                      className="absolute -bottom-0.5 -right-0.5 flex h-3.5 w-3.5 items-center justify-center rounded-full border border-slate-900 text-white shadow"
                      style={{ background: info.color }}
                    >
                      <info.icon className="h-2 w-2" strokeWidth={3} />
                    </span>
                  </span>
                </span>
              </button>
            );
          })}
        </div>
      </div>
      {people.length === 0 && (
        <p className="pb-6 text-center text-sm text-white/70">{t('No employees here yet.')}</p>
      )}
      <Drawer open={Boolean(selected)} onClose={() => setSelectedId(null)} title={t('Employee')}>
        {selected && (
          <div className="space-y-4">
            <EmployeeCard employeeId={selected.id} day={selected} onChanged={onChanged} />
            {hasPermission('employee.view', 'people.view') && (
              <Link to={`/employees/${selected.id}`} className="block text-center text-xs underline">
                {t('Open full profile')}
              </Link>
            )}
          </div>
        )}
      </Drawer>
    </section>
  );
}
