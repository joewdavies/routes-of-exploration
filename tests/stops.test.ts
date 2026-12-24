import { expect, it } from 'vitest';
import { stopsByParty } from '../src/data/stops.ts';
import type { Expedition } from '../src/data/types.ts';

const stop = (place: string, note?: string) => ({ lon: 0, lat: 0, basis: 'gazetteer' as const, place, note, stop: true });
const leg = (party: string | undefined, ...waypoints: Expedition['legs'][number]['waypoints']) =>
  ({ id: 'a', mode: 'sea' as const, certainty: 'documented' as const, source: 's', party, waypoints });

it('groups stops by party, lists a shared stop once and keeps a second visit with its own note', () => {
  const groups = stopsByParty({
    legs: [leg(undefined, stop('Port'), stop('Bay')), leg(undefined, stop('Bay'), stop('Port', 'Home again')), leg('Second ship', stop('Bay'), stop('Cape'))],
  });
  expect(groups.map((g) => [g.party, g.stops.map((s) => s.place)])).toEqual([
    [undefined, ['Port', 'Bay', 'Port']],
    ['Second ship', ['Cape']],
  ]);
});
