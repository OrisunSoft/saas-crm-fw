import React, { useEffect, useRef, useState } from 'react';
import { Eye, EyeOff, X } from 'lucide-react';
import { t, tCode } from '../lib/i18n';

export const inputClass = 'w-full border border-slate-200 rounded-lg px-3 py-2 bg-white';
export const primaryButton =
  'inline-flex items-center justify-center gap-1.5 px-4 py-2 bg-slate-900 text-white rounded-lg text-xs font-medium hover:bg-slate-800 disabled:opacity-50';
export const plainButton =
  'inline-flex items-center justify-center gap-1.5 px-3 py-2 border border-slate-200 bg-white rounded-lg text-xs font-medium hover:bg-slate-50 disabled:opacity-50';

export function PasswordInput({
  className = inputClass,
  onKeyDown,
  ...props
}: Omit<React.InputHTMLAttributes<HTMLInputElement>, 'type'>) {
  const [show, setShow] = useState(false);
  return (
    <div className="relative">
      <input
        {...props}
        type={show ? 'text' : 'password'}
        onKeyDown={(e) => {
          if (e.altKey && e.key.toLowerCase() === 'e') {
            e.preventDefault();
            setShow((v) => !v);
          }
          onKeyDown?.(e);
        }}
        className={`${className} pr-10 text-slate-900`}
      />
      <button
        type="button"
        onMouseDown={(e) => e.preventDefault()}
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setShow((v) => !v);
        }}
        aria-label={show ? t('Hide password') : t('Show password')}
        title={`${show ? t('Hide password') : t('Show password')} (Alt+E)`}
        className="absolute right-1.5 top-1/2 z-10 -translate-y-1/2 cursor-pointer rounded p-1.5 text-slate-400 hover:text-slate-700"
      >
        {show ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
      </button>
    </div>
  );
}

export function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block text-xs">
      <span className="block font-medium text-slate-700 mb-1">{label}</span>
      {children}
    </label>
  );
}

export function Tabs<T extends string>({
  tabs,
  value,
  onChange,
}: {
  tabs: Partial<Record<T, string>>;
  value: T;
  onChange: (tab: T) => void;
}) {
  return (
    <div className="mb-4 flex w-fit max-w-full flex-wrap gap-1 rounded-lg border border-slate-200 bg-white p-1">
      {(Object.keys(tabs) as T[]).map((tab) => (
        <button
          key={tab}
          onClick={() => onChange(tab)}
          aria-pressed={value === tab}
          className={`rounded-md px-3 py-1.5 text-xs font-medium ${
            value === tab ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-100'
          }`}
        >
          {tabs[tab]}
        </button>
      ))}
    </div>
  );
}

/** A table with the headings of the whole app. An empty text gives an empty heading. */
export function Table({ headings, children }: { headings: string[]; children: React.ReactNode }) {
  return (
    <Card className="overflow-x-auto">
      <table className="w-full text-left text-xs">
        <thead>
          <tr className="border-b border-slate-200 bg-slate-50 text-2xs font-semibold uppercase text-slate-500">
            {headings.map((heading, i) => (
              <th key={i} className="px-4 py-3">
                {heading}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">{children}</tbody>
      </table>
    </Card>
  );
}

/** Database codes like PROPOSAL_SENT inside a badge are translated here. */
export function Badge({
  children,
  variant = 'slate',
}: {
  children: React.ReactNode;
  variant?: 'slate' | 'emerald' | 'amber' | 'rose' | 'blue' | 'indigo';
}) {
  const styles: Record<string, string> = {
    slate: 'bg-slate-100 text-slate-700 border-slate-200',
    emerald: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    amber: 'bg-amber-50 text-amber-700 border-amber-200',
    rose: 'bg-rose-50 text-rose-700 border-rose-200',
    blue: 'bg-slate-200 text-slate-900 border-slate-300',
    indigo: 'bg-slate-800 text-white border-slate-800',
  };
  return (
    <span
      className={`inline-flex shrink-0 items-center whitespace-nowrap px-2 py-0.5 rounded-md text-xs font-medium border ${
        styles[variant] || styles.slate
      }`}
    >
      {typeof children === 'string' && /^[A-Z_]+$/.test(children) ? tCode(children) : children}
    </span>
  );
}

export function Card({
  children,
  className = '',
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={`card bg-white border border-slate-200 rounded-xl ${className}`}>
      {children}
    </div>
  );
}

export function PageHeader({
  title,
  subtitle,
  actions,
}: {
  title: string;
  subtitle?: string;
  actions?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mb-6">
      <div>
        <h1 className="text-2xl font-semibold text-slate-900">{title}</h1>
        {subtitle && <p className="text-sm text-slate-500 mt-0.5">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function EmptyState({
  icon: Icon,
  title,
  description,
  action,
}: {
  icon: React.ComponentType<{ className?: string }>;
  title: string;
  description: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center py-12 px-4 text-center bg-white border border-dashed border-slate-300 rounded-xl">
      <div className="w-10 h-10 rounded-full bg-slate-100 flex items-center justify-center mb-3">
        <Icon className="w-5 h-5 text-slate-500" />
      </div>
      <h3 className="text-sm font-medium text-slate-900">{title}</h3>
      <p className="text-xs text-slate-500 max-w-sm mt-1 mb-4">{description}</p>
      {action}
    </div>
  );
}

interface DialogProps {
  open: boolean;
  onClose: () => void;
  title: string;
  children: React.ReactNode;
}

/** Native dialog: keeps focus inside, closes on Escape and always sits above the page. */
function useDialog({ open, onClose, title, children }: DialogProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const [present, setPresent] = useState(open);
  if (open && !present) setPresent(true);

  // Pages often clear the content when they close, so remember it for the closing movement.
  const shown = useRef({ title, children });
  if (open) shown.current = { title, children };

  useEffect(() => {
    if (open && !ref.current!.open) ref.current!.showModal();
    if (!open) ref.current!.close();
  }, [open]);

  const onCancel = (e: React.SyntheticEvent) => {
    // A dialog inside this one, or a closed file picker, also sends "cancel" here.
    if (e.target !== ref.current) return;
    e.preventDefault();
    onClose();
  };
  const onTransitionEnd = (e: React.TransitionEvent) => {
    if (e.target === ref.current && !open) setPresent(false);
  };
  return {
    ref,
    onCancel,
    onTransitionEnd,
    title: shown.current.title,
    content: open || present ? shown.current.children : null,
  };
}

function CloseButton({ onClose }: { onClose: () => void }) {
  return (
    <button
      type="button"
      onClick={onClose}
      aria-label={t('Close')}
      className="p-1.5 rounded-full bg-slate-100 text-slate-500 hover:text-slate-900 hover:bg-slate-200"
    >
      <X className="w-4 h-4" />
    </button>
  );
}

export function Modal({ maxWidth = 'max-w-lg', ...props }: DialogProps & { maxWidth?: string }) {
  const { onClose } = props;
  const { ref, title, content, onCancel, onTransitionEnd } = useDialog(props);
  return (
    <dialog
      ref={ref}
      onCancel={onCancel}
      onTransitionEnd={onTransitionEnd}
      aria-label={title}
      // "!" because pages with even spacing set a margin on every child.
      className={`sheet !m-auto w-[calc(100%-2rem)] ${maxWidth} max-h-[90vh] flex-col rounded-2xl bg-white p-0 text-sm text-slate-900 shadow-2xl`}
    >
      <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-200">
        <h2 className="text-base font-semibold">{title}</h2>
        <CloseButton onClose={onClose} />
      </div>
      <div className="p-5 overflow-y-auto">{content}</div>
    </dialog>
  );
}

/** Side panel. Its top bar can be dragged or flicked to the right to close it. */
export function Drawer(props: DialogProps) {
  const { onClose } = props;
  const { ref, title, content, onCancel, onTransitionEnd } = useDialog(props);
  const drag = useRef<{ startX: number; path: { x: number; time: number }[] } | null>(null);

  const startDrag = (e: React.PointerEvent) => {
    if ((e.target as Element).closest('button')) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { startX: e.clientX, path: [{ x: 0, time: e.timeStamp }] };
  };
  const moveDrag = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    const pulled = e.clientX - d.startX;
    // Pulling the wrong way gives a little, like a rubber band.
    const x = pulled > 0 ? pulled : pulled / 8;
    d.path.push({ x, time: e.timeStamp });
    ref.current!.style.transition = 'none';
    ref.current!.style.transform = `translateX(${x}px)`;
  };
  const endDrag = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    drag.current = null;
    // Speed over the last 100 ms, so a pause before letting go is not a flick.
    const last = d.path[d.path.length - 1];
    const recent = d.path.find((p) => e.timeStamp - p.time <= 100) ?? last;
    const speed = (last.x - recent.x) / Math.max(e.timeStamp - recent.time, 16);
    // Where the flick would carry the panel decides if it closes.
    const landing = last.x + speed * 100;
    // The style read makes the movement start from where the finger let go.
    ref.current!.getBoundingClientRect();
    ref.current!.style.transition = '';
    ref.current!.style.transform = '';
    if (landing > ref.current!.offsetWidth / 3) onClose();
  };

  return (
    <dialog
      ref={ref}
      onCancel={onCancel}
      onClick={(e) => e.target === e.currentTarget && onClose()}
      onTransitionEnd={onTransitionEnd}
      aria-label={title}
      className="sheet drawer !m-0 !ml-auto h-dvh max-h-none w-full max-w-xl flex-col rounded-l-2xl bg-white p-0 text-sm text-slate-900 shadow-2xl"
    >
      <div
        onPointerDown={startDrag}
        onPointerMove={moveDrag}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        className="flex touch-none select-none items-center justify-between px-5 py-4 border-b border-slate-200 cursor-grab active:cursor-grabbing"
      >
        <h2 className="text-base font-semibold">{title}</h2>
        <CloseButton onClose={onClose} />
      </div>
      <div className="p-5 overflow-y-auto flex-1">{content}</div>
    </dialog>
  );
}

export function SkeletonRows({ rows = 4 }: { rows?: number }) {
  return (
    <div className="space-y-3 p-4">
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="h-10 bg-slate-100 rounded-lg animate-pulse" />
      ))}
    </div>
  );
}

/** Shows how much of a plan limit is used. Turns red when it is full. */
export function UsageBar({
  label,
  used,
  max,
  format = String,
}: {
  label: string;
  used: number;
  max: number;
  format?: (value: number) => string;
}) {
  const percent = Math.min(100, (used / max) * 100);
  const color = percent >= 100 ? 'bg-rose-500' : percent >= 80 ? 'bg-amber-500' : 'metal-dark';
  return (
    <div className="text-xs">
      <div className="flex justify-between gap-3 mb-1">
        <span className="text-slate-500">{label}</span>
        <span className="font-medium text-slate-900 whitespace-nowrap">
          {format(used)} / {format(max)}
        </span>
      </div>
      <div
        role="progressbar"
        aria-label={label}
        aria-valuenow={Math.round(percent)}
        className="h-1.5 bg-slate-100 rounded-full overflow-hidden"
      >
        <div className={`grow-right h-full rounded-full ${color}`} style={{ width: `${percent}%` }} />
      </div>
    </div>
  );
}

/** Confirmation popup before deleting or moving any item to the 7-Day Recycle Bin. */
export function ConfirmDialog({
  open,
  title,
  message,
  confirmLabel = 'Move to Recycle Bin',
  danger = true,
  busy = false,
  onConfirm,
  onCancel,
}: {
  open: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  danger?: boolean;
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  return (
    <Modal open={open} onClose={onCancel} title={title} maxWidth="max-w-md">
      <div className="space-y-4 text-xs">
        <p className="text-slate-600 leading-relaxed">{message}</p>
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onCancel} disabled={busy} className={plainButton}>
            {t('Cancel')}
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={busy}
            className={`px-4 py-2 rounded-lg font-medium text-white disabled:opacity-50 ${
              danger ? 'bg-rose-600 hover:bg-rose-700' : 'bg-slate-900 hover:bg-slate-800'
            }`}
          >
            {busy ? t('Deleting...') : confirmLabel}
          </button>
        </div>
      </div>
    </Modal>
  );
}
