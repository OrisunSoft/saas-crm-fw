import React from 'react';
import { ShieldCheck, SwitchCamera } from 'lucide-react';
import { t } from '../lib/i18n';
import { useCamera } from '../lib/useCamera';

/** The camera picture with an oval for the face. Text and arrows go on top as children. */
export function CameraView({
  camera,
  className = '',
  children,
}: {
  camera: ReturnType<typeof useCamera>;
  className?: string;
  children?: React.ReactNode;
}) {
  return (
    <div className={`relative overflow-hidden rounded-2xl bg-black ${className}`}>
      <video
        ref={camera.video}
        muted
        playsInline
        className={`h-full w-full object-cover ${camera.isMirrored ? '-scale-x-100' : ''}`}
      />
      <svg
        viewBox="0 0 100 100"
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 h-full w-full text-white/70"
      >
        <ellipse cx="50" cy="48" rx="25" ry="33" fill="none" stroke="currentColor" strokeDasharray="3 2" />
      </svg>
      <button
        type="button"
        onClick={camera.switchCamera}
        aria-label={t('Use the other camera')}
        title={t('Use the other camera')}
        className="absolute right-3 top-3 rounded-full bg-black/50 p-2.5 text-white hover:bg-black/70"
      >
        <SwitchCamera className="h-5 w-5" />
      </button>
      {camera.problem && (
        <div role="alert" className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-slate-900 p-6 text-center text-sm text-white">
          <p>{camera.problem}</p>
          {typeof window !== 'undefined' && !window.isSecureContext && (
            <a
              href={`https://${window.location.hostname}:5175${window.location.pathname}${window.location.search}`}
              className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-xs font-semibold text-white hover:bg-emerald-500"
            >
              <ShieldCheck className="h-4 w-4" />
              {t('Open Secure HTTPS Camera (Port 5175)')}
            </a>
          )}
        </div>
      )}
      {children}
    </div>
  );
}
