import type { Certainty } from './types.ts';
import type { Expedition } from './types.ts';

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

const formatYear = (year: number) => (year < 0 ? `${-year} BCE` : String(year));

/** Turns 1911-12-14, 1911-12 or 1911 into words. */
export function formatDate(date: string): string {
  const [, year, month, day] = date.match(/^(-?\d+)(?:-(\d\d))?(?:-(\d\d))?$/) ?? [];
  return [day && Number(day), month && MONTHS[Number(month) - 1], formatYear(Number(year))].filter(Boolean).join(' ');
}

export const formatYears = ({ startYear, endYear }: Pick<Expedition, 'startYear' | 'endYear'>): string =>
  startYear === endYear ? formatYear(startYear) : `${endYear < 0 ? -startYear : formatYear(startYear)}–${formatYear(endYear)}`;

/** What the dashed and dotted lines of this route mean; empty if it has none. */
export function uncertainty({ legs }: { legs: { certainty: Certainty }[] }): string {
  const has = (certainty: Certainty) => legs.some((l) => l.certainty === certainty);
  return [
    has('approximate') && 'Dashed parts are approximate.',
    has('conjectural') && 'Dotted parts are conjecture: our sources do not record the exact route.',
  ].filter(Boolean).join(' ');
}
