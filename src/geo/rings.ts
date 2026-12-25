import type { Position } from 'geojson';

const SCALE = 100;

/** Douglas-Peucker in plain degrees; good enough for a small, fixed tolerance. */
export function simplify(points: Position[], tolerance: number): Position[] {
  const keep = new Uint8Array(points.length);
  keep[0] = keep[points.length - 1] = 1;
  const stack: [number, number][] = [[0, points.length - 1]];
  for (let span = stack.pop(); span; span = stack.pop()) {
    const [from, to] = span;
    let worst = tolerance;
    let index = -1;
    for (let i = from + 1; i < to; i++) {
      const d = segmentDistance(points[i], points[from], points[to]);
      if (d > worst) [worst, index] = [d, i];
    }
    if (index > 0) {
      keep[index] = 1;
      stack.push([from, index], [index, to]);
    }
  }
  return points.filter((_, i) => keep[i]);
}

function segmentDistance(p: Position, a: Position, b: Position): number {
  const [px, py, ax, ay] = [p[0], p[1], a[0], a[1]];
  const [dx, dy] = [b[0] - ax, b[1] - ay];
  const len = dx * dx + dy * dy;
  const t = len === 0 ? 0 : Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len));
  return Math.hypot(px - ax - t * dx, py - ay - t * dy);
}

/** Flat array of [x0, y0, dx1, dy1, ...] in hundredths of a degree. */
export function encodeRing(ring: Position[]): number[] {
  const out: number[] = [];
  let [x, y] = [0, 0];
  for (const p of ring) {
    const [nx, ny] = [Math.round(p[0] * SCALE), Math.round(p[1] * SCALE)];
    if (out.length > 0 && nx === x && ny === y) continue;
    out.push(nx - x, ny - y);
    [x, y] = [nx, ny];
  }
  return out;
}

export function decodeRing(flat: number[]): Position[] {
  const ring: Position[] = [];
  let [x, y] = [0, 0];
  for (let i = 0; i < flat.length; i += 2) {
    x += flat[i];
    y += flat[i + 1];
    ring.push([x / SCALE, y / SCALE]);
  }
  return ring;
}

/**
 * Splits a ring into the parts that are real coastline, dropping the artificial edges that close
 * polygons along the antimeridian and the pole.
 */
export function coastline(ring: Position[]): Position[][] {
  const lines: Position[][] = [];
  let line: Position[] = [];
  for (let i = 1; i < ring.length; i++) {
    const [a, b] = [ring[i - 1], ring[i]];
    const artificial =
      (Math.abs(a[0]) >= 179.99 && Math.abs(b[0]) >= 179.99) || (Math.abs(a[1]) >= 89.9 && Math.abs(b[1]) >= 89.9);
    if (artificial) {
      if (line.length > 1) lines.push(line);
      line = [];
    } else {
      if (line.length === 0) line.push(a);
      line.push(b);
    }
  }
  if (line.length > 1) lines.push(line);
  return lines;
}

/** Whether a point lies inside a ring, in plain coordinates. */
export function contains(ring: Position[], [x, y]: Position): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi, xj, yj] = [ring[i][0], ring[i][1], ring[j][0], ring[j][1]];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
