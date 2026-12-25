import { existsSync, readFileSync, readdirSync } from 'node:fs';
import type { Lang, Messages } from '../src/data/languages.ts';
import type { Expedition } from './schema.ts';

const read = (lang: Lang, file: string): Messages => {
  const path = `data/translations/${lang}/${file}.json`;
  return existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : {};
};
/** The interface and the fixed parts of the pages. */
export const readMessages = (lang: Lang): Messages => read(lang, 'interface');
export const readTexts = (lang: Lang): Messages => read(lang, 'expeditions');

export const readExpeditions = (): Expedition[] =>
  readdirSync('data/expeditions').sort().map((f) => JSON.parse(readFileSync(`data/expeditions/${f}`, 'utf8')));

/** Puts expeditions into another language. Collects the English texts that have no translation yet, and translations nothing uses. */
export function translateAll(expeditions: Expedition[], texts: Messages): { translated: Expedition[]; missing: string[]; unused: string[] } {
  const missing: string[] = [];
  const unused = new Set(Object.keys(texts));
  /** Names are often the same in every language, so only those that differ are listed. */
  const name = (text: string) => {
    unused.delete(text);
    return texts[text] ?? text;
  };
  const prose = (text: string) => {
    if (!(text in texts)) missing.push(text);
    return name(text);
  };
  const translated = expeditions.map((e): Expedition => ({
    ...e,
    name: prose(e.name),
    leader: name(e.leader),
    summary: prose(e.summary),
    outcome: prose(e.outcome),
    photo: e.photo && { ...e.photo, caption: prose(e.photo.caption), by: name(e.photo.by), licence: prose(e.photo.licence) },
    ships: e.ships.map(name),
    people: e.people.map((p) => ({ name: name(p.name), role: prose(p.role) })),
    sources: e.sources.map((s) => ({ ...s, licence: prose(s.licence) })),
    legs: e.legs.map((l) => ({
      ...l,
      party: l.party && prose(l.party),
      waypoints: l.waypoints.map((w) => ({
        ...w,
        place: w.place && name(w.place),
        // Notes on other points are for whoever checks the data; the site never shows them.
        note: w.stop && w.note ? prose(w.note) : undefined,
      })),
    })),
  }));
  return { translated, missing: [...new Set(missing)], unused: [...unused] };
}
