import React, { createContext, useContext, useEffect, useRef, useState, useCallback } from 'react';
import { CheckCircle2, AlertCircle, Info, X } from 'lucide-react';

interface Toast {
  id: number;
  type: 'success' | 'error' | 'info';
  message: string;
}

interface ToastContextValue {
  toast: (message: string, type?: 'success' | 'error' | 'info') => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);

  const toast = useCallback((message: string, type: 'success' | 'error' | 'info' = 'info') => {
    const id = Date.now() + Math.random();
    setToasts((prev) => [...prev, { id, type, message }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((item) => item.id !== id));
    }, 3800);
  }, []);

  // A popover shows above open dialogs. Showing it again puts it on top of the newest one.
  const popover = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = popover.current;
    if (!el?.showPopover) return;
    if (el.matches(':popover-open')) el.hidePopover();
    if (toasts.length > 0) el.showPopover();
  }, [toasts]);

  return (
    <ToastContext.Provider value={{ toast }}>
      {children}
      <div
        ref={popover}
        {...{ popover: 'manual' }}
        role="status"
        className={`fixed inset-auto bottom-4 right-4 z-50 m-0 max-w-sm flex-col gap-2 border-0 bg-transparent p-0 no-print ${
          toasts.length > 0 ? 'flex' : 'hidden'
        }`}
      >
        {toasts.map((item) => (
          <div
            key={item.id}
            className={`rise flex items-center gap-2.5 px-3.5 py-2.5 rounded-xl border shadow-xl text-sm glass ${
              item.type === 'success'
                ? 'border-emerald-200 text-emerald-900'
                : item.type === 'error'
                ? 'border-rose-200 text-rose-900'
                : 'border-slate-200 text-slate-800'
            }`}
          >
            {item.type === 'success' && <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />}
            {item.type === 'error' && <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />}
            {item.type === 'info' && <Info className="w-4 h-4 text-slate-600 shrink-0" />}
            <span className="flex-1">{item.message}</span>
            <button
              onClick={() => setToasts((prev) => prev.filter((x) => x.id !== item.id))}
              className="text-slate-400 hover:text-slate-600"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast() {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error('useToast must be used inside ToastProvider');
  return ctx;
}
