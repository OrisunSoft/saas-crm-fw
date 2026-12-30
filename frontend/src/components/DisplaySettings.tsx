import { useState } from 'react';
import {
  Language,
  LANGUAGES,
  language,
  setLanguage,
  setTextSize,
  t,
  TEXT_SIZES,
  textSize,
} from '../lib/i18n';

const choice = (chosen: boolean) =>
  `flex-1 rounded-lg border px-2 py-2 ${
    chosen ? 'border-slate-900 bg-slate-900 text-white' : 'border-slate-200 hover:bg-slate-100'
  }`;

/** The "Aa" button: text size and language. The browser closes the panel on Escape or a click outside. */
export function DisplaySettings() {
  const [size, setSize] = useState(textSize);

  return (
    <>
      <button
        type="button"
        {...{ popovertarget: 'display-settings' }}
        aria-label={t('Text size and language')}
        title={t('Text size and language')}
        className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
      >
        {t('Aa')}
      </button>
      <div
        id="display-settings"
        {...{ popover: 'auto' }}
        className="popover-panel fixed inset-auto right-3 top-14 m-0 w-72 max-w-[calc(100vw-1.5rem)] rounded-2xl border border-slate-200 bg-white p-4 text-sm text-slate-900 shadow-2xl"
      >
        <p className="mb-2 font-semibold">{t('Text size')}</p>
        <div role="group" aria-label={t('Text size')} className="flex items-stretch gap-2">
          {TEXT_SIZES.map((percent) => (
            <button
              key={percent}
              type="button"
              aria-pressed={size === percent}
              aria-label={`${percent}%`}
              onClick={() => {
                setTextSize(percent);
                setSize(percent);
              }}
              // Fixed pixels, so the four samples keep their size when the text grows.
              style={{ fontSize: `${(14 * percent) / 100}px` }}
              className={`font-semibold ${choice(size === percent)}`}
            >
              A
            </button>
          ))}
        </div>
        <p className="mb-2 mt-4 font-semibold">{t('Language')}</p>
        <div role="group" aria-label={t('Language')} className="flex flex-wrap gap-2">
          {(Object.keys(LANGUAGES) as Language[]).map((code) => (
            <button
              key={code}
              type="button"
              lang={code}
              aria-pressed={language === code}
              onClick={() => code !== language && setLanguage(code)}
              className={choice(language === code)}
            >
              {LANGUAGES[code]}
            </button>
          ))}
        </div>
      </div>
    </>
  );
}
