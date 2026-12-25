import { translator, type Lang } from './data/languages.ts';

/** The language of this page. The build writes one page per language, with its messages inside. */
export const lang = document.documentElement.lang.slice(0, 2) as Lang;
export const t = translator(JSON.parse(document.getElementById('messages')?.textContent ?? '{}'));
/** The site root, seen from this page. */
export const ROOT = lang === 'en' ? './' : '../';
