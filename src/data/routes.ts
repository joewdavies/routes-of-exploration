import type { Position } from 'geojson';
import { greatCircle, splitAtLatitude, unwrap } from '../geo/sphere.ts';
import { MERCATOR_LIMIT, type ExpeditionSummary, type LegProperties, type Routes } from './types.ts';

/** A leg as downloaded: only its real points, so thousands of logged positions stay a small file. */
export interface PackedLeg extends Pick<LegProperties, 'expedition' | 'certainty' | 'mode'> {
  /** Longitude and latitude in thousandths of a degree, each as the difference from the point before. */
  path: number[];
}

/** Between waypoints a 2 degree step bends at most 3 km from the true curve. */
const STEP_DEG = 2;
/** Nearly at the pole one step can sweep many meridians, which a straight Mercator chord cannot follow. */
const POLAR_STEP_DEG = 0.1;
const UNITS = 1000;
const round = (n: number) => Math.round(n * UNITS) / UNITS;

export function packPath(points: Position[]): number[] {
  let [x, y] = [0, 0];
  return points.flatMap(([lon, lat]) => {
    const [nextX, nextY] = [Math.round(lon * UNITS), Math.round(lat * UNITS)];
    const step = [nextX - x, nextY - y];
    [x, y] = [nextX, nextY];
    return step;
  });
}

function unpackPath(path: number[]): Position[] {
  const points: Position[] = [];
  let [x, y] = [0, 0];
  for (let i = 0; i < path.length; i += 2) {
    x += path[i];
    y += path[i + 1];
    points.push([x / UNITS, y / UNITS]);
  }
  return points;
}

/** Bends the lines along great circles and cuts them where the polar layer takes over. */
export function unpackRoutes(legs: PackedLeg[], index: Pick<ExpeditionSummary, 'leader' | 'startYear'>[]): Routes {
  return {
    type: 'FeatureCollection',
    features: legs.map(({ expedition, certainty, mode, path }, id) => {
      const points = unpackPath(path);
      const curve = points.slice(0, 1);
      for (let i = 1; i < points.length; i++) {
        const [a, b] = [points[i - 1], points[i]];
        curve.push(...greatCircle(a, b, Math.max(Math.abs(a[1]), Math.abs(b[1])) > 80 ? POLAR_STEP_DEG : STEP_DEG).slice(1));
      }
      const pieces = splitAtLatitude(unwrap(curve), MERCATOR_LIMIT);
      const { leader, startYear } = index[expedition];
      return {
        type: 'Feature',
        id,
        properties: { expedition, leader, certainty, mode, startYear, beyond: pieces.flatMap((p, i) => (p.beyond ? [i] : [])) },
        geometry: {
          type: 'MultiLineString',
          // The cut latitude keeps full precision so both renderers start from the same point.
          coordinates: pieces.map((p) => p.points.map(([x, y]) => [round(x), Math.abs(y) === MERCATOR_LIMIT ? y : round(y)])),
        },
      };
    }),
  };
}
