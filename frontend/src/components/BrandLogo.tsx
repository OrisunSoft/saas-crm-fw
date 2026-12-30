import React, { useState } from 'react';

/** The client's own logo. Without one, or when it cannot load, the NexusOps sign. */
export function BrandLogo({ url, className = 'h-8' }: { url?: string | null; className?: string }) {
  const [failed, setFailed] = useState<string | null>(null);
  const src = url && url !== failed ? url : '/logo.svg';
  return (
    <img
      src={src}
      alt=""
      onError={() => url && setFailed(url)}
      className={`max-w-40 shrink-0 object-contain ${className}`}
    />
  );
}
