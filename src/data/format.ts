import type { Lang, Translate } from './languages.ts';
import type { Certainty, Expedition } from './types.ts';

const BCE: Record<Lang, string> = { en: 'BCE', fr: 'av.\u00a0J.-C.', de: 'v.\u00a0Chr.', es: 'a.\u00a0C.' };

const formatYear = (year: number, lang: Lang) => (year < 0 ? `${-year} ${BCE[lang]}` : String(year));

const formatMonth = (month: number, lang: Lang) => new Intl.DateTimeFormat(lang, { month: 'long', timeZone: 'UTC' }).format(Date.UTC(2000, month - 1));

function formatDay(day: number, lang: Lang): string {
  if (lang === 'fr' && day === 1) return '1er';
  return lang === 'de' ? `${day}.` : String(day);
}

/** Turns 1911-12-14, 1911-12 or 1911 into words. Not all by Intl, which rejects days such as 29 February 1700, a Julian date. */
export function formatDate(date: string, lang: Lang): string {
  const [, year, month, day] = date.match(/^(-?\d+)(?:-(\d\d))?(?:-(\d\d))?$/) ?? [];
  return [day && formatDay(Number(day), lang), month && formatMonth(Number(month), lang), formatYear(Number(year), lang)]
    .filter(Boolean).join(lang === 'es' ? ' de ' : ' ');
}

export const formatYears = ({ startYear, endYear }: Pick<Expedition, 'startYear' | 'endYear'>, lang: Lang): string =>
  startYear === endYear ? formatYear(startYear, lang) : `${endYear < 0 ? -startYear : formatYear(startYear, lang)}–${formatYear(endYear, lang)}`;

/** What the dashed and dotted lines of this route mean; empty if it has none. */
export function uncertainty({ legs }: { legs: { certainty: Certainty }[] }, t: Translate): string {
  const has = (certainty: Certainty) => legs.some((l) => l.certainty === certainty);
  return [
    has('approximate') && t('Dashed parts are approximate.'),
    has('conjectural') && t('Dotted parts are conjecture: our sources do not record the exact route.'),
  ].filter(Boolean).join(' ');
}

export function credit({ kind, by }: NonNullable<Expedition['photo']>, t: Translate): string {
  if (kind === 'painting') return t('Painting: {by}.', { by });
  if (kind === 'drawing') return t('Drawing: {by}.', { by });
  if (kind === 'engraving') return t('Engraving: {by}.', { by });
  return t('Photo: {by}.', { by });
}
