import { eraOf } from '../data/eras.ts';
import type { ExpeditionSummary } from '../data/types.ts';
import type { State } from './state.ts';

export interface Result {
  expedition: ExpeditionSummary;
  /** Why it matched, when the name and leader do not already show it. */
  reason: string | undefined;
}

/** Lower case, without accents or apostrophe-like letters, so "hokulea" finds Hōkūleʻa and "maori" finds Māori. */
export const fold = (text: string): string =>
  text
    .normalize('NFD')
    .replace(/[\u0300-\u036f'’‘ʻʼ]/g, '')
    .replace(/ø/gi, 'o')
    .replace(/æ/gi, 'ae')
    .toLowerCase();

/** Expeditions that fit every filter and every word of the query, oldest first. */
export function search(index: ExpeditionSummary[], state: State): Result[] {
  const words = fold(state.query).split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  const any = (wanted: string[], has: string[]) => wanted.length === 0 || wanted.some((w) => has.includes(w));
  return index
    .filter((e) => any(state.eras, [eraOf(e.startYear).id]) && any(state.regions, e.regions) && any(state.modes, e.modes))
    .flatMap((expedition) => {
      const obvious = fold(`${expedition.name} ${expedition.leader}`);
      const hidden = [...expedition.people, ...expedition.ships, ...expedition.places];
      const missing = words.filter((w) => !obvious.includes(w));
      if (missing.length === 0) return [{ expedition, reason: undefined }];
      const reason = hidden.find((text) => missing.every((w) => fold(text).includes(w)));
      const everywhere = fold(hidden.join(' '));
      return missing.every((w) => everywhere.includes(w)) ? [{ expedition, reason }] : [];
    })
    .sort((a, b) => a.expedition.startYear - b.expedition.startYear);
}
