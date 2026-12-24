import type { Position } from 'geojson';
import type { Certainty, Routes } from '../data/types.ts';

const ORDER: Certainty[] = ['documented', 'approximate', 'conjectural'];

/**
 * Drops the stretches of an expedition that repeat an earlier line exactly, such as a way back by the
 * same route. Drawn twice, the dashes of one fill the gaps of the other, and an approximate route
 * would pass for a documented one. The most certain version stays.
 */
export function withoutRetraced(routes: Routes): Routes {
  const drawn = new Set<string>();
  const lines = new Map<unknown, Position[][]>();
  const byCertainty = [...routes.features].sort((a, b) => ORDER.indexOf(a.properties.certainty) - ORDER.indexOf(b.properties.certainty));
  for (const { id, properties, geometry } of byCertainty) {
    const kept: Position[][] = [];
    for (const line of geometry.coordinates) {
      let current: Position[] = [];
      for (let i = 1; i < line.length; i++) {
        const key = `${properties.expedition}:${[line[i - 1], line[i]].map(name).sort().join(':')}`;
        if (drawn.has(key)) {
          if (current.length > 0) kept.push(current);
          current = [];
          continue;
        }
        drawn.add(key);
        if (current.length === 0) current.push(line[i - 1]);
        current.push(line[i]);
      }
      if (current.length > 0) kept.push(current);
    }
    lines.set(id, kept);
  }
  return { ...routes, features: routes.features.map((f) => ({ ...f, geometry: { ...f.geometry, coordinates: lines.get(f.id)! } })) };
}

/** The same for the same place, whichever way round the world its longitude was counted. Precise to about a kilometre. */
const name = ([lon, lat]: Position) => `${Math.round((((lon % 360) + 360) % 360) * 100)},${Math.round(lat * 100)}`;
