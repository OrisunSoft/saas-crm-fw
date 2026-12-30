export const LANGUAGES = { en: 'English', hi: 'हिन्दी', mr: 'मराठी', gu: 'ગુજરાતી' } as const;
export type Language = keyof typeof LANGUAGES;

const LANGUAGE_KEY = 'nexus_language';
const savedLanguage = localStorage.getItem(LANGUAGE_KEY) as Language;
export const language: Language = savedLanguage in LANGUAGES ? savedLanguage : 'en';

/** For dates. "latn" keeps the digits the same in every language. */
export const dateLocale = {
  en: 'en-IN',
  hi: 'hi-IN-u-nu-latn',
  mr: 'mr-IN-u-nu-latn',
  gu: 'gu-IN-u-nu-latn',
}[language];

/** Reloads, so that every text on the page is made again in the new language. */
export function setLanguage(next: Language) {
  localStorage.setItem(LANGUAGE_KEY, next);
  window.location.reload();
}

let dictionary: Record<string, [string, string]> = {};
let guDictionary: Record<string, string> = {};

/** Fetches the translations only for people who need them. Must be done before any page loads. */
export async function loadLanguage() {
  if (language === 'hi' || language === 'mr') {
    dictionary = (await import('./translations')).translations;
  } else if (language === 'gu') {
    guDictionary = (await import('./translations-gu')).gujaratiTranslations;
  }
}

/** Translates an English text. Text that is not in the list stays English. */
export function t(text: string, values: Record<string, string | number> = {}): string {
  const found =
    language === 'gu'
      ? guDictionary[text]
      : dictionary[text]?.[language === 'hi' ? 0 : 1];
  return (found ?? text).replace(/\{(\w+)\}/g, (whole, name) => String(values[name] ?? whole));
}

/** Translates a fixed value from the database, like PROPOSAL_SENT. */
export const tCode = (code: unknown) => t(String(code ?? '').replace(/_/g, ' '));

export const TEXT_SIZES = [100, 115, 130, 150];
const TEXT_SIZE_KEY = 'nexus_text_size';
const savedSize = Number(localStorage.getItem(TEXT_SIZE_KEY));
export const textSize = TEXT_SIZES.includes(savedSize) ? savedSize : 100;

export function setTextSize(percent: number) {
  localStorage.setItem(TEXT_SIZE_KEY, String(percent));
  document.documentElement.style.fontSize = `${percent}%`;
}

export function applyDisplaySettings() {
  document.documentElement.lang = language;
  document.documentElement.style.fontSize = `${textSize}%`;
}
