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

const wordsOf = (text: string): string[] => fold(text).split(/[^\p{L}\p{N}]+/u).filter(Boolean);

const textsOf = (e: ExpeditionSummary): string[] => [e.name, e.leader, ...e.people, ...e.ships, ...e.places];

/** How many letters to change, add, drop or swap to turn a typed word into another word, and into just its beginning. */
function typos(typed: string, word: string): { whole: number; beginning: number } {
  let before: number[] = [];
  let row = Array.from({ length: word.length + 1 }, (_, j) => j);
  for (let i = 1; i <= typed.length; i++) {
    const next = [i];
    for (let j = 1; j <= word.length; j++) {
      next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + Number(typed[i - 1] !== word[j - 1]));
      if (i > 1 && j > 1 && typed[i - 1] === word[j - 2] && typed[i - 2] === word[j - 1]) next[j] = Math.min(next[j], before[j - 2] + 1);
    }
    before = row;
    row = next;
  }
  return { whole: row[word.length], beginning: Math.min(...row) };
}

/** The word and the known words closest to it: "drske" may be "drake". */
function guess(typed: string, known: Set<string>): string[] {
  if (typed.length < 4) return [typed];
  let best = typed.length < 8 ? 1.5 : 2.5;
  let found: string[] = [];
  for (const word of known) {
    if (word.includes(typed)) continue;
    const { whole, beginning } = typos(typed, word);
    // The beginning counts too, as the word may be half typed, but a whole word is the better guess.
    const cost = Math.min(whole, beginning + 0.5);
    if (cost > best) continue;
    if (cost < best) found = [];
    best = cost;
    found.push(word);
  }
  return [typed, ...found];
}

/** The spellings to accept for each word typed: other ones only if no expedition at all fits the search as typed. */
function spellings(query: string, index: ExpeditionSummary[]): string[][] {
  const words = wordsOf(query);
  const texts = index.map((e) => fold(textsOf(e).join(' ')));
  if (texts.some((text) => words.every((w) => text.includes(w)))) return words.map((w) => [w]);
  const known = new Set(texts.flatMap(wordsOf));
  return words.map((w) => guess(w, known));
}

/** Expeditions that fit every filter and every word of the query: those named after it or led by it first, then oldest first. */
export function search(index: ExpeditionSummary[], state: State): Result[] {
  const words = spellings(state.query, index);
  const isIn = (text: string) => (word: string[]) => word.some((w) => text.includes(w));
  const any = (wanted: string[], has: string[]) => wanted.length === 0 || wanted.some((w) => has.includes(w));
  // Whole beginnings of words, or "ross" would put every voyage "across" somewhere before Ross.
  const isNamed = ({ expedition: { name, leader } }: Result) => {
    const named = wordsOf(`${name} ${leader}`);
    return words.every((word) => word.some((w) => named.some((n) => n.startsWith(w))));
  };
  return index
    .filter((e) => any(state.eras, [eraOf(e.startYear).id]) && any(state.regions, e.regions) && any(state.modes, e.modes))
    .flatMap((expedition) => {
      const obvious = isIn(fold(`${expedition.name} ${expedition.leader}`));
      const hidden = [...expedition.people, ...expedition.ships, ...expedition.places];
      const missing = words.filter((w) => !obvious(w));
      if (missing.length === 0) return [{ expedition, reason: undefined }];
      const reason = hidden.find((text) => missing.every(isIn(fold(text))));
      return missing.every(isIn(fold(hidden.join(' ')))) ? [{ expedition, reason }] : [];
    })
    .sort((a, b) => Number(isNamed(b)) - Number(isNamed(a)) || a.expedition.startYear - b.expedition.startYear);
}
