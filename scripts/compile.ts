import type { Position } from 'geojson';
import { packPath, type PackedLeg } from '../src/data/routes.ts';
import type { ExpeditionSummary } from '../src/data/types.ts';
import { distanceKm, middle } from '../src/geo/sphere.ts';
import type { Expedition } from './schema.ts';

/** About 50 degrees: further out, the globe's curve squeezes places together. */
const VISIBLE_KM = 5600;

export function compile(expeditions: Expedition[]): { routes: PackedLeg[]; index: ExpeditionSummary[]; stories: Expedition[] } {
  const routes = expeditions.flatMap((e, expedition) =>
    e.legs.map(({ certainty, mode, waypoints }) => ({ expedition, certainty, mode, path: packPath(waypoints.map((w) => [w.lon, w.lat])) })));
  const index = expeditions.map((e) => ({
    id: e.id,
    name: e.name,
    leader: e.leader,
    people: e.people.map((p) => p.name),
    ships: e.ships,
    startYear: e.startYear,
    endYear: e.endYear,
    regions: e.regions,
    modes: [...new Set(e.legs.map((l) => l.mode))],
    places: [...new Set(e.legs.flatMap((l) => l.waypoints.flatMap((w) => (w.place ? [w.place] : []))))],
    focus: busiestSide(e.legs.flatMap((l) => l.waypoints.filter((w) => w.stop).map((w) => [w.lon, w.lat]))).map((n) => Math.round(n)),
  }));
  return { routes, index, stories: expeditions };
}

/** Middle of the largest group of stops that can be seen at once. On a voyage round the world, the middle of all stops may show none of them. */
export function busiestSide(stops: Position[]): Position {
  const groups = stops.map((centre) => stops.filter((s) => distanceKm(centre, s) < VISIBLE_KM));
  return middle(groups.reduce((best, group) => (group.length > best.length ? group : best), []));
}
