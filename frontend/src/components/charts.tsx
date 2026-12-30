import React, { useState } from 'react';
import { layoutFunnel } from '../lib/funnel';
import { t } from '../lib/i18n';

export interface Series {
  key: string;
  label: string;
  color: string;
}

export interface ChartRow {
  id: string | number;
  label: string;
  /** Small text under the label. */
  note?: React.ReactNode;
  /** A missing value means "nothing to measure", which is not the same as 0. */
  values: Record<string, number>;
}

interface ChartProps {
  rows: ChartRow[];
  series: Series[];
  format?: (value: number) => string;
  /** Names the chart for screen readers and its table. */
  title: string;
}

const rowTotal = (row: ChartRow, series: Series[]) =>
  series.reduce((sum, s) => sum + (row.values[s.key] ?? 0), 0);

const show = (row: ChartRow, s: Series, format: (value: number) => string) =>
  row.values[s.key] === undefined ? '–' : format(row.values[s.key]);

const describe = (row: ChartRow, series: Series[], format: (value: number) => string) =>
  `${row.label}: ${series.map((s) => `${s.label} ${show(row, s, format)}`).join(', ')}`;

function Legend({ series }: { series: Series[] }) {
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1.5 text-xs mb-4">
      {series.map((s) => (
        <li key={s.key} className="flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 rounded-[3px]" style={{ background: s.color }} />
          <span className="opacity-80">{s.label}</span>
        </li>
      ))}
    </ul>
  );
}

/** Clean inline inspector bar that replaces overlapping floating tooltips. */
function InspectorBar({
  row,
  series,
  format,
}: {
  row: ChartRow | null;
  series: Series[];
  format: (value: number) => string;
}) {
  if (!row) {
    return (
      <div className="mb-3 flex min-h-[28px] items-center rounded-lg border border-current/10 px-3 py-1 text-[11px] opacity-60">
        Hover or click any bar/point to inspect details
      </div>
    );
  }
  return (
    <div className="mb-3 flex min-h-[28px] flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border border-current/15 bg-current/[0.06] px-3 py-1.5 text-xs">
      <strong className="font-semibold">{row.label}</strong>
      {series.map((s) => (
        <span key={s.key} className="inline-flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-full shrink-0" style={{ background: s.color }} />
          <span className="opacity-75">{s.label}:</span>
          <strong className="font-semibold tabular-nums">{show(row, s, format)}</strong>
        </span>
      ))}
    </div>
  );
}

function DataTable({ rows, series, format = String, title }: ChartProps) {
  return (
    <details className="mt-4 text-xs">
      <summary className="cursor-pointer opacity-70 w-fit">{t('Show as table')}</summary>
      <div className="overflow-x-auto mt-2">
        <table className="w-full text-left tabular-nums" aria-label={title}>
          <thead>
            <tr className="opacity-60">
              <th className="py-1.5 pr-4 font-medium">{t('Name')}</th>
              {series.map((s) => (
                <th key={s.key} className="py-1.5 pr-4 font-medium">{s.label}</th>
              ))}
              {series.length > 1 && <th className="py-1.5 font-medium">{t('Total')}</th>}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.id} className="border-t hairline">
                <td className="py-1.5 pr-4">{row.label}</td>
                {series.map((s) => (
                  <td key={s.key} className="py-1.5 pr-4">{show(row, s, format)}</td>
                ))}
                {series.length > 1 && (
                  <td className="py-1.5 font-medium">{format(rowTotal(row, series))}</td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}

function View3DToggle({ is3d, onToggle }: { is3d: boolean; onToggle: () => void }) {
  return (
    <button
      type="button"
      onClick={onToggle}
      className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[10px] font-semibold tracking-wide transition-colors ${
        is3d
          ? 'border-slate-900 bg-slate-900 text-white shadow-sm'
          : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
      }`}
      title="Toggle 3D / 2D view"
    >
      <span className={`h-1.5 w-1.5 rounded-full ${is3d ? 'bg-emerald-400' : 'bg-slate-400'}`} />
      {is3d ? '3D VIEW' : '2D VIEW'}
    </button>
  );
}

/** One horizontal stacked bar per row. Bar length compares the totals. */
export function StackedBars(props: ChartProps) {
  const { rows, series, format = String, title } = props;
  const [is3d, setIs3d] = useState(true);
  const [activeRow, setActiveRow] = useState<ChartRow | null>(null);
  const max = Math.max(...rows.map((row) => rowTotal(row, series)), 1);
  return (
    <figure aria-label={title} onPointerLeave={() => setActiveRow(null)}>
      <div className="flex items-start justify-between gap-2">
        <Legend series={series} />
        <View3DToggle is3d={is3d} onToggle={() => setIs3d(!is3d)} />
      </div>
      <InspectorBar row={activeRow} series={series} format={format} />
      <div className="space-y-4">
        {rows.map((row) => (
          <div
            key={row.id}
            tabIndex={0}
            role="img"
            aria-label={describe(row, series, format)}
            onPointerEnter={() => setActiveRow(row)}
            onFocus={() => setActiveRow(row)}
            onClick={() => setActiveRow(row)}
            className="group relative block rounded-md text-xs cursor-pointer"
          >
            <div className="flex flex-wrap items-center gap-2 mb-1.5">
              <span className="font-medium">{row.label}</span>
              {row.note}
              <span className="ml-auto tabular-nums">{format(rowTotal(row, series))}</span>
            </div>
            <div
              className="grow-right flex h-5 gap-0.5 group-hover:brightness-110 transition-transform duration-300"
              style={{
                width: `${(rowTotal(row, series) / max) * 100}%`,
                transform: is3d ? 'perspective(600px) rotateX(10deg)' : undefined,
                boxShadow: is3d ? '0 5px 10px -4px rgba(15,23,42,0.28)' : undefined,
              }}
            >
              {series.map((s) =>
                row.values[s.key] ? (
                  <span
                    key={s.key}
                    className="h-full min-w-[2px] last:rounded-r"
                    style={{
                      flexGrow: row.values[s.key],
                      flexBasis: 0,
                      background: is3d
                        ? `linear-gradient(180deg, rgba(255,255,255,0.28) 0%, transparent 45%, rgba(0,0,0,0.22) 100%), ${s.color}`
                        : s.color,
                    }}
                  />
                ) : null
              )}
            </div>
          </div>
        ))}
      </div>
      <DataTable {...props} />
    </figure>
  );
}

/** Smallest of 1, 2, 5, 10, 20, 50... that covers the value in two even steps. */
function axisTop(value: number): number {
  const half = Math.max(value / 2, 1);
  const power = 10 ** Math.floor(Math.log10(half));
  return 2 * power * [1, 2, 5, 10].find((step) => step * power >= half)!;
}

/** The grid, the numbers on the left and the names below. The chart itself goes inside. */
function Plot({ rows, top, format, children }: {
  rows: ChartRow[];
  top: number;
  format: (value: number) => string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex gap-2 text-2xs tabular-nums">
      <div className="flex h-44 flex-col justify-between text-right opacity-70">
        {[top, top / 2, 0].map((tick) => (
          <span key={tick} className="first:-translate-y-1/2 last:translate-y-1/2">{format(tick)}</span>
        ))}
      </div>
      <div className="min-w-0 flex-1">
        <div className="relative flex h-44 border-b hairline">
          <div className="absolute inset-x-0 top-0 border-t hairline" />
          <div className="absolute inset-x-0 top-1/2 border-t hairline" />
          {children}
        </div>
        <div className="flex pt-1.5 opacity-70">
          {rows.map((row, i) => (
            // On a phone there is room for every second label only.
            <span
              key={row.id}
              className={`flex-1 text-center ${i % 2 && rows.length > 7 ? 'invisible sm:visible' : ''}`}
            >
              {row.label.split(' ')[0]}
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}

/** One vertical stacked column per row, usually one per day. */
export function StackedColumns(props: ChartProps) {
  const { rows, series, format = String, title } = props;
  const [is3d, setIs3d] = useState(true);
  const [activeRow, setActiveRow] = useState<ChartRow | null>(null);
  const top = axisTop(Math.max(...rows.map((row) => rowTotal(row, series))));
  return (
    <figure className="overflow-x-clip" aria-label={title} onPointerLeave={() => setActiveRow(null)}>
      <div className="flex items-start justify-between gap-2">
        <Legend series={series} />
        <View3DToggle is3d={is3d} onToggle={() => setIs3d(!is3d)} />
      </div>
      <InspectorBar row={activeRow} series={series} format={format} />
      <Plot {...{ rows, top, format }}>
        {rows.map((row, i) => {
          const isCurrent = activeRow?.id === row.id;
          return (
            <div
              key={row.id}
              tabIndex={0}
              role="img"
              aria-label={describe(row, series, format)}
              onPointerEnter={() => setActiveRow(row)}
              onFocus={() => setActiveRow(row)}
              onClick={() => setActiveRow(row)}
              className="group relative flex flex-1 items-end justify-center rounded-md cursor-pointer"
              style={{ opacity: activeRow && !isCurrent ? 0.5 : 1 }}
            >
              <div
                className="grow-up flex w-3/5 max-w-[24px] flex-col-reverse gap-0.5 transition-transform duration-200 group-hover:-translate-y-0.5"
                style={{
                  height: `${(rowTotal(row, series) / top) * 100}%`,
                  animationDelay: `${i * 25}ms`,
                  boxShadow: is3d ? '4px 4px 10px -2px rgba(15,23,42,0.28)' : undefined,
                }}
              >
                {series.map((s) =>
                  row.values[s.key] ? (
                    <span
                      key={s.key}
                      className="w-full last:rounded-t"
                      style={{
                        flexGrow: row.values[s.key],
                        flexBasis: 0,
                        background: is3d
                          ? `linear-gradient(90deg, rgba(255,255,255,0.26) 0%, transparent 50%, rgba(0,0,0,0.24) 100%), ${s.color}`
                          : s.color,
                      }}
                    />
                  ) : null
                )}
              </div>
            </div>
          );
        })}
      </Plot>
      <DataTable {...props} />
    </figure>
  );
}

/** One line. Days without a value leave a gap in it. */
export function LineChart({ line, max, ...props }: Omit<ChartProps, 'series'> & {
  line: Series;
  /** Fixed top of the chart, for example 100 for percent. */
  max?: number;
}) {
  const { rows, format = String, title } = props;
  const [is3d, setIs3d] = useState(true);
  const [activeRow, setActiveRow] = useState<ChartRow | null>(null);
  const series = [line];
  const value = (row: ChartRow): number | undefined => row.values[line.key];
  const top = max ?? axisTop(Math.max(...rows.map((row) => value(row) ?? 0)));
  const height = (row: ChartRow) => (value(row)! / top) * 100;

  const pts = rows
    .map((row, i) =>
      value(row) === undefined
        ? null
        : { x: ((i + 0.5) / rows.length) * 100, y: 100 - height(row) }
    )
    .filter((p): p is { x: number; y: number } => p !== null);

  const path = rows
    .map((row, i) => {
      if (value(row) === undefined) return '';
      const start = i === 0 || value(rows[i - 1]) === undefined;
      return `${start ? 'M' : 'L'}${((i + 0.5) / rows.length) * 100} ${100 - height(row)}`;
    })
    .join('');

  const areaPath =
    pts.length > 1
      ? `M${pts[0].x} 100 ${pts.map((p) => `L${p.x} ${p.y}`).join(' ')} L${pts[pts.length - 1].x} 100 Z`
      : '';

  return (
    <figure className="overflow-x-clip" aria-label={title} onPointerLeave={() => setActiveRow(null)}>
      <div className="mb-2 flex items-center justify-between gap-2">
        <div className="flex-1 min-w-0">
          <InspectorBar row={activeRow} series={series} format={format} />
        </div>
        <View3DToggle is3d={is3d} onToggle={() => setIs3d(!is3d)} />
      </div>
      <Plot {...{ rows, top, format }}>
        <svg
          aria-hidden
          viewBox="0 0 100 100"
          preserveAspectRatio="none"
          className="reveal-right absolute inset-0 h-full w-full overflow-visible"
        >
          {is3d && areaPath && (
            <defs>
              <linearGradient id={`area-${line.key}`} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={line.color} stopOpacity="0.20" />
                <stop offset="100%" stopColor={line.color} stopOpacity="0.01" />
              </linearGradient>
            </defs>
          )}
          {is3d && areaPath && (
            <path d={areaPath} fill={`url(#area-${line.key})`} />
          )}
          <path
            d={path}
            fill="none"
            stroke={line.color}
            strokeWidth={2}
            strokeLinecap="round"
            strokeLinejoin="round"
            shapeRendering="geometricPrecision"
            vectorEffect="non-scaling-stroke"
          />
        </svg>
        {rows.map((row) => (
          <div
            key={row.id}
            tabIndex={0}
            role="img"
            aria-label={describe(row, series, format)}
            onPointerEnter={() => setActiveRow(row)}
            onFocus={() => setActiveRow(row)}
            onClick={() => setActiveRow(row)}
            className="group relative flex-1 rounded-md cursor-pointer"
          >
            <span className="absolute inset-y-0 left-1/2 border-l hairline opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100" />
            {value(row) !== undefined && (
              <span
                className="absolute left-1/2 h-2.5 w-2.5 -translate-x-1/2 translate-y-1/2 rounded-full border-2 border-white transition-transform group-hover:scale-150"
                style={{
                  bottom: `${height(row)}%`,
                  background: is3d
                    ? `radial-gradient(circle at 35% 30%, #ffffff 0%, ${line.color} 55%, #0f172a 100%)`
                    : line.color,
                  boxShadow: is3d ? '0 2px 6px rgba(15,23,42,0.35)' : undefined,
                }}
              />
            )}
          </div>
        ))}
      </Plot>
      <DataTable {...props} series={series} />
    </figure>
  );
}

export interface Slice {
  label: string;
  value: number;
  color: string;
}

/** Pie chart with a hole. Supports 3D extruded cylinder mode and 2D mode. */
export function RingChart({ slices, title, unit }: {
  slices: Slice[];
  title: string;
  /** What is counted, shown under the total. */
  unit: string;
}) {
  const [pointed, setPointed] = useState<Slice | null>(null);
  const [is3d, setIs3d] = useState(true);
  const total = slices.reduce((sum, s) => sum + s.value, 0);
  const percent = (s: Slice) => (s.value / total) * 100;
  const gap = slices.length > 1 ? 0.8 : 0;

  const renderSvg = (depthOffset = 0, isShadow = false) => {
    let start = 0;
    return (
      <svg
        aria-hidden
        viewBox="0 0 38 38"
        className="h-full w-full -rotate-90"
        style={{
          transform: depthOffset ? `translateY(${depthOffset}px) rotate(-90deg)` : 'rotate(-90deg)',
          filter: isShadow ? 'brightness(0.55)' : undefined,
        }}
      >
        {slices.map((s) => {
          const from = start;
          start += percent(s);
          return (
            <circle
              key={s.label}
              cx="19"
              cy="19"
              r="15.9155"
              fill="none"
              stroke={s.color}
              strokeWidth={!isShadow && pointed === s ? 6 : 5}
              strokeDasharray={`${Math.max(percent(s) - gap, 0.5)} 100`}
              strokeDashoffset={-from}
              onPointerEnter={isShadow ? undefined : () => setPointed(s)}
              className="transition-all duration-300"
              opacity={pointed && pointed !== s ? 0.35 : 1}
            />
          );
        })}
      </svg>
    );
  };

  return (
    <figure
      aria-label={title}
      className="space-y-2"
      onPointerLeave={() => setPointed(null)}
    >
      <div className="flex justify-end">
        <View3DToggle is3d={is3d} onToggle={() => setIs3d(!is3d)} />
      </div>
      <div className="flex flex-wrap items-center justify-center gap-x-8 gap-y-5">
        <div className="relative h-44 w-44 shrink-0">
          {is3d && (
            <>
              <div className="pointer-events-none absolute inset-x-4 -bottom-1.5 h-4 rounded-full bg-slate-900/15 blur-md" />
              <div className="pointer-events-none absolute inset-0">{renderSvg(5, true)}</div>
              <div className="pointer-events-none absolute inset-0">{renderSvg(2.5, true)}</div>
            </>
          )}
          <div className="seat relative h-full w-full">{renderSvg(0, false)}</div>
          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center px-9 text-center">
            <span className="text-2xl font-semibold">{pointed ? pointed.value : total}</span>
            <span className="line-clamp-2 text-2xs opacity-70">{pointed ? pointed.label : unit}</span>
          </div>
        </div>
        <ul className="min-w-[10rem] flex-1 space-y-1 text-xs">
          {slices.map((s) => (
            <li
              key={s.label}
              onPointerEnter={() => setPointed(s)}
              className={`flex items-center gap-2 rounded-md px-2 py-1 ${
                pointed === s ? 'bg-slate-100' : ''
              }`}
            >
              <span className="h-2.5 w-2.5 shrink-0 rounded-[3px]" style={{ background: s.color }} />
              <span className="min-w-0 flex-1 break-words">{s.label}</span>
              <strong className="font-semibold tabular-nums">{s.value}</strong>
              <span className="w-10 text-right tabular-nums opacity-70">
                {Math.round(percent(s))}%
              </span>
            </li>
          ))}
        </ul>
      </div>
    </figure>
  );
}

/**
 * Designer Vertical Sales Funnel.
 * Sleek top-to-bottom 3D tapering tiers paired with full untruncated clickable stage cards.
 */
export function FunnelChart({ stages, title, onStageClick }: {
  stages: (Slice & { note: string; key?: string })[];
  title: string;
  onStageClick?: (stage: Slice & { note: string; key?: string }, index: number) => void;
}) {
  const [is3d, setIs3d] = useState(true);
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const [selectedIdx, setSelectedIdx] = useState<number | null>(null);
  const activeIdx = hoverIdx ?? selectedIdx;
  const maxVal = Math.max(1, ...stages.map((s) => s.value));
  const n = Math.max(1, stages.length);

  const handleSelect = (i: number) => {
    const next = selectedIdx === i ? null : i;
    setSelectedIdx(next);
    if (onStageClick) onStageClick(stages[i], i);
  };

  const selectedStage = selectedIdx !== null ? stages[selectedIdx] : null;
  const selectedPrev = selectedIdx !== null && selectedIdx > 0 ? stages[selectedIdx - 1].value : null;
  const selectedConv =
    selectedStage && selectedPrev && selectedPrev > 0
      ? Math.round((selectedStage.value / selectedPrev) * 100)
      : null;

  const svgW = 240;
  const tierH = 52;
  const gapY = 6;
  const svgH = n * (tierH + gapY) + 14;
  const cx = svgW / 2;

  return (
    <figure aria-label={title} className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] text-slate-500">
          Click any stage to inspect • Vertical pipeline
        </span>
        <View3DToggle is3d={is3d} onToggle={() => setIs3d(!is3d)} />
      </div>

      <div className="grid grid-cols-1 md:grid-cols-[230px_1fr] items-center gap-5">
        {/* Vertical 3D Tapered Funnel SVG */}
        <div className="mx-auto w-full max-w-[230px]">
          <svg viewBox={`0 0 ${svgW} ${svgH}`} className="w-full h-auto overflow-visible">
            <defs>
              {stages.map((s, i) => (
                <linearGradient key={`vf-${i}`} id={`vfunnel-${i}`} x1="0%" y1="0%" x2="100%" y2="0%">
                  <stop offset="0%" stopColor="#0f172a" stopOpacity={is3d ? '0.22' : '0.02'} />
                  <stop offset="28%" stopColor="#ffffff" stopOpacity={is3d ? '0.28' : '0.06'} />
                  <stop offset="52%" stopColor={s.color} stopOpacity="0" />
                  <stop offset="100%" stopColor="#0f172a" stopOpacity={is3d ? '0.35' : '0.04'} />
                </linearGradient>
              ))}
              <radialGradient id="vFunnelShadow" cx="50%" cy="50%" r="50%">
                <stop offset="0%" stopColor="#0f172a" stopOpacity="0.2" />
                <stop offset="100%" stopColor="#0f172a" stopOpacity="0" />
              </radialGradient>
            </defs>

            {is3d && (
              <ellipse cx={cx} cy={svgH - 4} rx={68} ry={8} fill="url(#vFunnelShadow)" />
            )}

            {stages.map((s, i) => {
              const fracTop = Math.max(0.34, 1 - i * (0.56 / n));
              const fracBot = Math.max(0.26, 1 - (i + 1) * (0.56 / n));
              const boost = s.value ? 0.08 * (s.value / maxVal) : 0;
              const halfTop = (svgW * 0.44) * Math.min(1, fracTop + boost);
              const halfBot = (svgW * 0.44) * Math.min(1, fracBot + boost);
              const y1 = 8 + i * (tierH + gapY);
              const y2 = y1 + tierH - 4;
              const isActive = activeIdx === i;
              const opacity = s.value ? (activeIdx !== null && !isActive ? 0.55 : 1) : 0.28;

              const trapPath = [
                `M ${cx - halfTop} ${y1}`,
                `L ${cx + halfTop} ${y1}`,
                `L ${cx + halfBot} ${y2}`,
                `L ${cx - halfBot} ${y2}`,
                'Z',
              ].join(' ');

              return (
                <g
                  key={s.label}
                  role="button"
                  tabIndex={0}
                  aria-label={`${s.label}: ${s.value} deals, ${s.note}`}
                  onClick={() => handleSelect(i)}
                  onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && handleSelect(i)}
                  onPointerEnter={() => setHoverIdx(i)}
                  onPointerLeave={() => setHoverIdx(null)}
                  className="cursor-pointer transition-all duration-200 focus:outline-none"
                  style={{
                    opacity,
                    transform: isActive ? 'scale(1.03)' : undefined,
                    transformOrigin: `${cx}px ${(y1 + y2) / 2}px`,
                    filter: is3d
                      ? isActive
                        ? 'drop-shadow(0 8px 14px rgba(15,23,42,0.28))'
                        : 'drop-shadow(0 4px 7px rgba(15,23,42,0.14))'
                      : undefined,
                  }}
                >
                  <path d={trapPath} fill={s.color} />
                  <path d={trapPath} fill={`url(#vfunnel-${i})`} />
                  {is3d && (
                    <ellipse
                      cx={cx}
                      cy={y1}
                      rx={halfTop}
                      ry={6}
                      fill={s.color}
                      stroke="rgba(255,255,255,0.45)"
                      strokeWidth="1"
                    />
                  )}
                  <text
                    x={cx}
                    y={(y1 + y2) / 2 + 5}
                    textAnchor="middle"
                    className="fill-white font-bold text-[14px] select-none"
                    style={{ textShadow: '0 1px 3px rgba(0,0,0,0.4)' }}
                  >
                    {s.value}
                  </text>
                </g>
              );
            })}
          </svg>
        </div>

        {/* Full-Text Interactive Stage List */}
        <div className="space-y-2">
          {stages.map((s, i) => {
            const prev = i > 0 ? stages[i - 1].value : null;
            const conv = prev && prev > 0 ? Math.round((s.value / prev) * 100) : null;
            const isSelected = selectedIdx === i;
            const isHovered = hoverIdx === i;
            const highlighted = isSelected || isHovered;
            return (
              <button
                key={s.label}
                type="button"
                onClick={() => handleSelect(i)}
                onPointerEnter={() => setHoverIdx(i)}
                onPointerLeave={() => setHoverIdx(null)}
                className={`w-full flex items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5 text-left transition-all ${
                  highlighted
                    ? 'border-slate-900 bg-slate-900 text-white shadow-sm'
                    : 'border-slate-200 bg-white hover:border-slate-300'
                }`}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <span
                    className="h-3 w-3 rounded-full shrink-0"
                    style={{ background: s.color }}
                  />
                  <div className="min-w-0">
                    <p className="text-xs font-semibold leading-snug">{s.label}</p>
                    <p className={`text-[11px] tabular-nums ${highlighted ? 'text-slate-300' : 'text-slate-500'}`}>
                      {s.note}
                    </p>
                  </div>
                </div>
                <div className="text-right shrink-0">
                  <span className="text-xs font-bold tabular-nums">{s.value} deals</span>
                  {conv !== null && (
                    <span
                      className={`block text-[10px] font-medium ${
                        highlighted ? 'text-emerald-300' : 'text-emerald-600'
                      }`}
                    >
                      {conv}% conv
                    </span>
                  )}
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Selected Stage Summary Bar */}
      {selectedStage && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50 px-4 py-2.5 text-xs">
          <div className="flex items-center gap-2.5">
            <span
              className="h-3 w-3 rounded-full shrink-0"
              style={{ background: selectedStage.color }}
            />
            <div>
              <span className="font-semibold text-slate-900">{selectedStage.label}</span>
              <span className="text-slate-500">
                {' '}• {selectedStage.value} deals • {selectedStage.note}
                {selectedConv !== null ? ` • ${selectedConv}% from previous stage` : ''}
              </span>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setSelectedIdx(null)}
            className="text-[11px] font-medium text-slate-500 hover:text-slate-900"
          >
            Clear
          </button>
        </div>
      )}
    </figure>
  );
}

/**
 * Horizontal Designer Tapered Funnel ("big opening -> small closing").
 * Used for Projects & Tasks workflow stages, clickable to filter or inspect.
 */
export function HorizontalFunnel({
  stages,
  title,
  selectedKey,
  onSelect,
}: {
  stages: (Slice & { key: string; note: string })[];
  title: string;
  selectedKey?: string | null;
  onSelect?: (key: string | null) => void;
}) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const n = Math.max(1, stages.length);
  const maxVal = Math.max(1, ...stages.map((s) => s.value));
  const svgW = n * 140;
  const svgH = 140;
  const midY = svgH / 2;
  const segW = svgW / n;
  const gapX = 6;

  const heights = stages.map((s, i) => {
    const base = 1 - i * (0.62 / n);
    const boost = s.value ? 0.1 * (s.value / maxVal) : 0;
    return Math.min(1, Math.max(0.22, base + boost));
  });

  return (
    <figure aria-label={title} className="space-y-3">
      <div className="overflow-x-auto pb-1">
        <div className="min-w-[420px]">
          <svg viewBox={`0 0 ${svgW} ${svgH}`} className="w-full h-32 sm:h-36 overflow-visible">
            <defs>
              {stages.map((s, i) => (
                <linearGradient key={`hf2-${i}`} id={`hfunnel2-${i}`} x1="0%" y1="0%" x2="0%" y2="100%">
                  <stop offset="0%" stopColor="#ffffff" stopOpacity="0.32" />
                  <stop offset="25%" stopColor={s.color} stopOpacity="1" />
                  <stop offset="78%" stopColor={s.color} stopOpacity="0.95" />
                  <stop offset="100%" stopColor="#0f172a" stopOpacity="0.36" />
                </linearGradient>
              ))}
            </defs>

            {stages.map((s, i) => {
              const x1 = i * segW + gapX / 2;
              const x2 = (i + 1) * segW - gapX / 2;
              const h1 = heights[i] * (svgH * 0.44);
              const h2 = i < n - 1 ? heights[i + 1] * (svgH * 0.44) : Math.max(16, h1 * 0.65);
              const isSelected = selectedKey === s.key;
              const isHovered = hoverIdx === i;
              const active = isSelected || isHovered;
              const dimmed = (selectedKey && !isSelected) || (hoverIdx !== null && !isHovered);

              const pathD = [
                `M ${x1} ${midY - h1}`,
                `L ${x2} ${midY - h2}`,
                `L ${x2} ${midY + h2}`,
                `L ${x1} ${midY + h1}`,
                'Z',
              ].join(' ');

              const cx = (x1 + x2) / 2;

              return (
                <g
                  key={s.key}
                  role="button"
                  tabIndex={0}
                  onClick={() => onSelect?.(isSelected ? null : s.key)}
                  onKeyDown={(e) =>
                    (e.key === 'Enter' || e.key === ' ') && onSelect?.(isSelected ? null : s.key)
                  }
                  onPointerEnter={() => setHoverIdx(i)}
                  onPointerLeave={() => setHoverIdx(null)}
                  className="cursor-pointer transition-all duration-200 focus:outline-none"
                  style={{
                    opacity: s.value ? (dimmed && !active ? 0.55 : 1) : 0.3,
                    transform: active ? 'translateY(-3px)' : undefined,
                    filter: active
                      ? 'drop-shadow(0 8px 14px rgba(15,23,42,0.25))'
                      : 'drop-shadow(0 4px 7px rgba(15,23,42,0.12))',
                  }}
                >
                  <path d={pathD} fill={s.color} />
                  <path d={pathD} fill={`url(#hfunnel2-${i})`} />
                  <line
                    x1={x1}
                    y1={midY - h1}
                    x2={x2}
                    y2={midY - h2}
                    stroke="rgba(255,255,255,0.55)"
                    strokeWidth="1.5"
                  />
                  <text
                    x={cx}
                    y={midY + 5}
                    textAnchor="middle"
                    className="fill-white font-bold text-[16px] select-none"
                    style={{ textShadow: '0 1px 3px rgba(0,0,0,0.4)' }}
                  >
                    {s.value}
                  </text>
                </g>
              );
            })}
          </svg>
        </div>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
        {stages.map((s, i) => {
          const isSelected = selectedKey === s.key;
          const highlighted = isSelected || hoverIdx === i;
          return (
            <button
              key={s.key}
              type="button"
              onClick={() => onSelect?.(isSelected ? null : s.key)}
              onPointerEnter={() => setHoverIdx(i)}
              onPointerLeave={() => setHoverIdx(null)}
              className={`rounded-xl border px-3 py-2 text-left transition-all ${
                highlighted
                  ? 'border-slate-900 bg-slate-900 text-white shadow-sm'
                  : 'border-slate-200 bg-white hover:border-slate-300'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-full shrink-0" style={{ background: s.color }} />
                  <span className="text-xs font-semibold">{s.label}</span>
                </div>
                <span className="text-xs font-bold tabular-nums">{s.value}</span>
              </div>
              <p className={`text-[11px] mt-0.5 ${highlighted ? 'text-slate-300' : 'text-slate-500'}`}>
                {s.note}
              </p>
            </button>
          );
        })}
      </div>
    </figure>
  );
}
