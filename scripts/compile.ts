import type { Position } from 'geojson';
import { MERCATOR_LIMIT, type ExpeditionSummary, type Routes } from '../src/data/types.ts';
import { distanceKm, greatCircle, middle, splitAtLatitude, unwrap } from '../src/geo/sphere.ts';
import type { Expedition, Leg } from './schema.ts';

/** Between waypoints a 2 degree step bends at most 3 km from the true curve and halves the download. */
const STEP_DEG = 2;
/** Nearly at the pole one step can sweep many meridians, which a straight Mercator chord cannot follow. */
const POLAR_STEP_DEG = 0.1;
/** About 50 degrees: further out, the globe's curve squeezes places together. */
const VISIBLE_KM = 5600;
const round = (n: number) => Math.round(n * 1000) / 1000;

function legPath(leg: Leg): Position[] {
  const path: Position[] = [];
  for (let i = 1; i < leg.waypoints.length; i++) {
    const [a, b] = [leg.waypoints[i - 1], leg.waypoints[i]];
    const step = Math.max(Math.abs(a.lat), Math.abs(b.lat)) > 80 ? POLAR_STEP_DEG : STEP_DEG;
    path.push(...greatCircle([a.lon, a.lat], [b.lon, b.lat], step).slice(i === 1 ? 0 : 1));
  }
  return unwrap(path);
}

export function compile(expeditions: Expedition[]): { routes: Routes; index: ExpeditionSummary[]; stories: Expedition[] } {
  const routes: Routes = { type: 'FeatureCollection', features: [] };
  expeditions.forEach((e, expedition) => {
    for (const leg of e.legs) {
      const pieces = splitAtLatitude(legPath(leg), MERCATOR_LIMIT);
      routes.features.push({
        type: 'Feature',
        id: routes.features.length,
        properties: {
          expedition,
          leader: e.leader,
          certainty: leg.certainty,
          mode: leg.mode,
          startYear: e.startYear,
          beyond: pieces.flatMap((p, i) => (p.beyond ? [i] : [])),
        },
        geometry: {
          type: 'MultiLineString',
          // The cut latitude keeps full precision so both renderers start from the same point.
          coordinates: pieces.map((p) => p.points.map(([x = 0, y = 0]) => [round(x), Math.abs(y) === MERCATOR_LIMIT ? y : round(y)])),
        },
      });
    }
  });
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
