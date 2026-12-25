/** English is the original and lives at the site root; the others have a folder of their own. */
export const LANGUAGES = { en: 'English', fr: 'Français', de: 'Deutsch', es: 'Español' } as const;

export type Lang = keyof typeof LANGUAGES;
/** Translations by their English text. */
export type Messages = Record<string, string>;
export type Translate = (text: string, values?: Record<string, string | number>) => string;

export const LANGS = Object.keys(LANGUAGES) as Lang[];
export const TRANSLATED = LANGS.filter((l) => l !== 'en');

/** Folder of a language below the site root. */
export const folder = (lang: Lang): string => (lang === 'en' ? '' : `${lang}/`);

/** Looks up the English text and fills in its {placeholders}. The tests check that no translation is missing. */
export const translator = (messages: Messages): Translate => (text, values = {}) =>
  (messages[text] ?? text).replace(/\{(\w+)\}/g, (_, name: string) => String(values[name]));
