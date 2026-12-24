import type { Position } from 'geojson';
import { angle, toVec, type Vec3 } from './sphere.ts';

/** position (3), sideways direction (3), side (1), distance along the route in radians (1) */
export const FLOATS_PER_VERTEX = 8;
/** Longest allowed miter, as a multiple of the half width; sharper turns start a new strip. */
const MITER_LIMIT = 2;

export interface Ribbon {
  vertices: number[];
  indices: number[];
}

/**
 * Turns consecutive lines into a flat ribbon lying on the unit sphere. The strip is continuous, so
 * semi-transparent routes have no darker spots at the joints, and distance carries across lines.
 */
export function buildRibbon(lines: Position[][], ribbon: Ribbon = { vertices: [], indices: [] }): Ribbon {
  let distance = 0;
  for (const line of lines) {
    const points = line.map(toVec).filter((p, i, all) => i === 0 || angle(all[i - 1], p) > 1e-7);
    if (points.length < 2) continue;
    const sides = points.slice(1).map((p, i) => sideways(points[i], p));
    let open = false;
    points.forEach((p, i) => {
      if (i > 0) distance += angle(points[i - 1], p);
      const [before, after] = [sides[i - 1], sides[i]];
      const miter = before && after ? join(before, after) : (before ?? after)!;
      if (miter) {
        addPair(ribbon, p, miter, distance, open);
      } else {
        addPair(ribbon, p, before!, distance, open);
        addPair(ribbon, p, after!, distance, false);
      }
      open = true;
    });
  }
  return ribbon;
}

function addPair({ vertices, indices }: Ribbon, p: Vec3, side: Vec3, distance: number, connect: boolean): void {
  const first = vertices.length / FLOATS_PER_VERTEX;
  vertices.push(...p, ...side, 1, distance, ...p, ...side, -1, distance);
  if (connect) indices.push(first - 2, first - 1, first, first, first - 1, first + 1);
}

/** Unit vector on the surface, perpendicular to the segment. */
function sideways(a: Vec3, b: Vec3): Vec3 {
  const n: Vec3 = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const length = Math.hypot(...n);
  return [n[0] / length, n[1] / length, n[2] / length];
}

function join(a: Vec3, b: Vec3): Vec3 | undefined {
  const scale = 1 + a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const miter: Vec3 = [(a[0] + b[0]) / scale, (a[1] + b[1]) / scale, (a[2] + b[2]) / scale];
  return Math.hypot(...miter) <= MITER_LIMIT ? miter : undefined;
}
