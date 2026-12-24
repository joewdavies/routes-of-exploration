import type { Position } from 'geojson';

export type Vec3 = [number, number, number];

const RAD = Math.PI / 180;
const EARTH_KM = 6371.0088;

/** Unit vector in MapLibre's globe frame: y points north, z points to 0N 0E. */
export function toVec(p: Position): Vec3 {
  const [lon, lat] = [p[0] * RAD, p[1] * RAD];
  return [Math.sin(lon) * Math.cos(lat), Math.sin(lat), Math.cos(lon) * Math.cos(lat)];
}

export function toLonLat(v: Vec3): Position {
  return [Math.atan2(v[0], v[2]) / RAD, Math.atan2(v[1], Math.hypot(v[0], v[2])) / RAD];
}

export function angle(a: Vec3, b: Vec3): number {
  const cross = Math.hypot(a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]);
  return Math.atan2(cross, a[0] * b[0] + a[1] * b[1] + a[2] * b[2]);
}

export const distanceKm = (a: Position, b: Position): number => angle(toVec(a), toVec(b)) * EARTH_KM;

function slerp(a: Vec3, b: Vec3, omega: number, t: number): Vec3 {
  const [p, q] = [Math.sin((1 - t) * omega) / Math.sin(omega), Math.sin(t * omega) / Math.sin(omega)];
  return [p * a[0] + q * b[0], p * a[1] + q * b[1], p * a[2] + q * b[2]];
}

/** Points along the great circle, both ends included and exact, at most `stepDeg` apart. */
export function greatCircle(a: Position, b: Position, stepDeg: number): Position[] {
  const [va, vb] = [toVec(a), toVec(b)];
  const omega = angle(va, vb);
  const steps = Math.max(1, Math.ceil(omega / (stepDeg * RAD) - 1e-9));
  const path: Position[] = [a];
  for (let i = 1; i < steps; i++) path.push(toLonLat(slerp(va, vb, omega, i / steps)));
  path.push(b);
  return path;
}

/** Shifts longitudes by whole turns so consecutive points never jump across the antimeridian. */
export function unwrap(path: Position[]): Position[] {
  const out: Position[] = [];
  for (const [lon, lat] of path as [number, number][]) {
    const previous = out.at(-1)?.[0] ?? lon;
    out.push([lon - 360 * Math.round((lon - previous) / 360), lat]);
  }
  return out;
}

export interface Piece {
  points: Position[];
  beyond: boolean;
}

/**
 * Cuts a path wherever it crosses the given latitude (north or south), keeping the pieces in order
 * and adding the exact crossing point to both sides so they meet. `path` must be unwrapped.
 */
export function splitAtLatitude(path: Position[], limit: number): Piece[] {
  const isBeyond = (p: Position) => Math.abs(p[1]) > limit;
  const pieces: Piece[] = [{ points: [path[0]], beyond: isBeyond(path[0]) }];
  for (let i = 1; i < path.length; i++) {
    const [p, q] = [path[i], path[i - 1]];
    if (isBeyond(p) !== isBeyond(q)) {
      const edge = Math.sign(isBeyond(p) ? p[1] : q[1]) * limit;
      const t = (edge - q[1]) / (p[1] - q[1]);
      const cut: Position = [q[0] + t * (p[0] - q[0]), edge];
      pieces.at(-1)!.points.push(cut);
      pieces.push({ points: [cut], beyond: isBeyond(p) });
    }
    pieces.at(-1)!.points.push(p);
  }
  return pieces;
}

/** The centre of a group of points on the globe. */
export function middle(points: Position[]): Position {
  return toLonLat(points.map(toVec).reduce(([x, y, z], v) => [x + v[0], y + v[1], z + v[2]], [0, 0, 0]));
}
