import { formatBytes } from '../lib/format';
import { t } from '../lib/i18n';

const GB = 1024 ** 3;
const BLOCKS = [5, 4, 3, 2, 1];

/**
 * 3D animated liquid-fill storage stack.
 * Each 1 GB block fills from the bottom up with an animated wave surface as usage grows.
 */
export function StorageStack({
  used,
  limit,
  compact = false,
}: {
  used: number;
  limit: number;
  compact?: boolean;
}) {
  const safeLimit = Math.max(1, limit);
  const percent = Math.min(100, Math.round((used / safeLimit) * 100));
  const isDanger = percent >= 100;
  const isWarn = percent >= 80 && percent < 100;

  const liquidGradient = isDanger
    ? 'from-rose-400 via-rose-500 to-rose-700'
    : isWarn
      ? 'from-amber-300 via-amber-500 to-orange-600'
      : 'from-cyan-300 via-sky-500 to-indigo-600';

  const waveFill = isDanger ? '#fb7185' : isWarn ? '#fbbf24' : '#38bdf8';

  const share = (bytes: number, block: number) =>
    Math.min(Math.max(bytes / GB - (block - 1), 0), 1) * 100;

  return (
    <div
      role="img"
      aria-label={t('{used} of {limit} used', { used: formatBytes(used), limit: formatBytes(limit) })}
      className={`scene-3d shrink-0 ${compact ? 'w-16' : 'w-24'}`}
    >
      <div className="tank-3d space-y-1 text-2xs">
        {limit > 5 * GB && (
          <p className="text-center text-[10px] font-semibold text-sky-600">
            + {formatBytes(limit - 5 * GB)}
          </p>
        )}
        {BLOCKS.map((block) => {
          const inPlan = share(limit, block);
          const full = share(used, block);
          const hasLiquid = full > 0.5;
          return (
            <div
              key={block}
              className={`relative ${compact ? 'h-6' : 'h-9'} overflow-hidden rounded-lg border bg-slate-100/80 shadow-[3px_4px_0_rgba(15,23,42,0.14)] ${
                inPlan ? 'border-slate-300/90' : 'border-dashed border-slate-300/80 opacity-65'
              }`}
            >
              {/* Allocated plan level */}
              <div
                className="absolute inset-x-0 bottom-0 bg-slate-200/80 transition-all duration-500"
                style={{ height: `${inPlan}%` }}
              />

              {/* Animated liquid body */}
              <div
                className={`absolute inset-x-0 bottom-0 bg-gradient-to-b ${liquidGradient} transition-all duration-700 ease-out ${
                  hasLiquid ? 'min-h-[4px]' : ''
                }`}
                style={{ height: `${full}%` }}
              >
                {hasLiquid && (
                  <>
                    {/* Undulating top wave */}
                    <svg
                      viewBox="0 0 120 12"
                      preserveAspectRatio="none"
                      className="liquid-wave-track pointer-events-none absolute -top-[5px] left-0 h-[8px] w-[200%]"
                    >
                      <path
                        d="M0,6 Q15,0 30,6 T60,6 T90,6 T120,6 L120,12 L0,12 Z"
                        fill={waveFill}
                        opacity="0.9"
                      />
                    </svg>
                    {/* Rising micro-bubbles */}
                    <span
                      className="liquid-bubble pointer-events-none absolute bottom-1 left-[25%] h-1.5 w-1.5 rounded-full bg-white/70"
                      style={{ animationDelay: `${block * 220}ms` }}
                    />
                    <span
                      className="liquid-bubble pointer-events-none absolute bottom-1 left-[68%] h-1 w-1 rounded-full bg-white/60"
                      style={{ animationDelay: `${block * 350 + 400}ms` }}
                    />
                  </>
                )}
              </div>

              {/* 3D glass specular highlight */}
              <div className="pointer-events-none absolute inset-y-0 left-1 w-1.5 bg-white/25" />

              <span
                className={`relative z-10 flex h-full items-center justify-center font-semibold drop-shadow-sm ${
                  full > 50 ? 'text-white' : inPlan ? 'text-slate-800' : 'text-slate-500'
                } ${compact ? 'text-[9px]' : ''}`}
              >
                {t('{n} GB', { n: block })}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}
