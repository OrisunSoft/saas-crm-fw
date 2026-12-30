import React, { useState } from 'react';
import { Clock } from 'lucide-react';
import { EMOJIS, recentEmojis, rememberEmoji } from '../../lib/emojis';
import { t } from '../../lib/i18n';

const RECENT = 'recent';

export function EmojiPicker({ onPick }: { onPick: (emoji: string) => void }) {
  // Read once, so that the emojis do not change places while someone is choosing.
  const [recent] = useState(recentEmojis);
  const [tab, setTab] = useState(Object.keys(EMOJIS)[0]);
  const shown = tab === RECENT ? recent : EMOJIS[tab].split(' ');

  return (
    <div
      role="dialog"
      aria-label={t('Emojis')}
      className="rise absolute bottom-full left-2.5 mb-2 w-80 max-w-[calc(100%-1.25rem)] overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl"
    >
      <div className="flex border-b border-slate-200 bg-slate-50">
        {[...(recent.length > 0 ? [RECENT] : []), ...Object.keys(EMOJIS)].map((name) => (
          <button
            key={name}
            onClick={() => setTab(name)}
            aria-pressed={tab === name}
            aria-label={name === RECENT ? t('Recent') : name}
            className={`flex flex-1 items-center justify-center border-b-2 py-2 text-lg leading-6 ${
              tab === name ? 'border-slate-900' : 'border-transparent opacity-60'
            }`}
          >
            {name === RECENT ? <Clock className="h-4 w-4" /> : name}
          </button>
        ))}
      </div>
      <div className="grid h-52 auto-rows-min grid-cols-8 overflow-y-auto p-2">
        {shown.map((emoji) => (
          <button
            key={emoji}
            onClick={() => {
              rememberEmoji(emoji);
              onPick(emoji);
            }}
            className="rounded-lg py-1 text-2xl hover:bg-slate-100"
          >
            {emoji}
          </button>
        ))}
      </div>
    </div>
  );
}
