import { readFileSync } from 'node:fs';
import type { Position } from 'geojson';
import { contains, decodeRing } from '../src/geo/rings.ts';

/** Point-in-land test on the bundled basemap, with a bounding box per polygon to keep it quick. */
export function loadLandTest(): (p: Position) => boolean {
  const { land }: { land: number[][][] } = JSON.parse(readFileSync('public/data/land.json', 'utf8'));
  const polygons = land.map((rings) => {
    const outer = decodeRing(rings[0]);
    const xs = outer.map((p) => p[0]);
    const ys = outer.map((p) => p[1]);
    return { rings: rings.map(decodeRing), box: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] as const };
  });
  return ([x = 0, y = 0]) =>
    polygons.some(({ rings, box }) => x >= box[0] && x <= box[2] && y >= box[1] && y <= box[3] && rings.filter((r) => contains(r, [x, y])).length % 2 === 1);
}
