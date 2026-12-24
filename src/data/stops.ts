import type { Expedition } from './types.ts';

/** Key stops in order of travel, grouped by party where an expedition split up. */
export function stopsByParty(story: Pick<Expedition, 'legs'>) {
  const listed = new Set<string>();
  const groups: { party?: string; stops: Expedition['legs'][number]['waypoints'] }[] = [];
  for (const { party, waypoints } of story.legs) {
    // Consecutive legs share a stop, and parties that split up start from the same one; list it once.
    const stops = waypoints.filter((w) => {
      const key = [w.place, w.date, w.note].join('|');
      return w.stop && !listed.has(key) && listed.add(key);
    });
    if (stops.length === 0) continue;
    const last = groups.at(-1);
    if (last && last.party === party) last.stops.push(...stops);
    else groups.push({ party, stops });
  }
  return groups;
}
