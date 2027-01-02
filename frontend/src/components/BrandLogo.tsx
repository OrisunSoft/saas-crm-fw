import React, { useEffect, useState } from 'react';
import { resolveFileUrl } from '../lib/api';

/** The client's own logo. Without one, or when it cannot load, shows the Founders Workplace FW badge. */
export function BrandLogo({ url, className = 'h-8' }: { url?: string | null; className?: string }) {
  const resolved = resolveFileUrl(url);
  const [failed, setFailed] = useState<string | null>(null);

  useEffect(() => {
    setFailed(null);
  }, [resolved]);

  if (!resolved || resolved === failed) {
    return (
      <span
        className={`inline-flex aspect-square items-center justify-center rounded-lg bg-gradient-to-br from-neutral-950 via-zinc-800 to-neutral-900 px-2 text-xs font-black tracking-tighter text-white ring-1 ring-zinc-400/50 ${className}`}
      >
        FW
      </span>
    );
  }

  return (
    <img
      src={resolved}
      alt=""
      onError={() => setFailed(resolved)}
      className={`max-w-40 shrink-0 object-contain ${className}`}
    />
  );
}
