import type { Vec3 } from './sphere.ts';

/** What the globe camera needs to turn a unit vector into a pixel; captured while rendering. */
export interface GlobeView {
  /** Column-major 4x4, unit sphere to clip space. */
  matrix: ArrayLike<number>;
  /** Points with a negative signed distance are behind the horizon. */
  clippingPlane: readonly [number, number, number, number];
  width: number;
  height: number;
}

export interface Pickable {
  id: number;
  lines: Vec3[][];
}

/** Pixel position of a point on the globe, or undefined when it is behind the horizon. */
export function toScreen(view: GlobeView, [x, y, z]: Vec3): [number, number] | undefined {
  const [a, b, c, d] = view.clippingPlane;
  if (a * x + b * y + c * z + d < 0) return undefined;
  const m = view.matrix;
  const w = m[3] * x + m[7] * y + m[11] * z + m[15];
  const cx = (m[0] * x + m[4] * y + m[8] * z + m[12]) / w;
  const cy = (m[1] * x + m[5] * y + m[9] * z + m[13]) / w;
  return [((cx + 1) / 2) * view.width, ((1 - cy) / 2) * view.height];
}

/** Ids of all features passing within `radius` pixels of the point, nearest first. */
export function pickOnGlobe(view: GlobeView, features: Pickable[], [px, py]: [number, number], radius: number): number[] {
  const hits: { id: number; distance: number }[] = [];
  for (const { id, lines } of features) {
    let nearest = Infinity;
    for (const line of lines) {
      let previous: [number, number] | undefined;
      for (const point of line) {
        const current = toScreen(view, point);
        if (previous && current) nearest = Math.min(nearest, distanceToSegment(px, py, previous, current));
        previous = current;
      }
    }
    if (nearest <= radius) hits.push({ id, distance: nearest });
  }
  return hits.sort((a, b) => a.distance - b.distance).map((h) => h.id);
}

function distanceToSegment(px: number, py: number, [ax, ay]: [number, number], [bx, by]: [number, number]): number {
  const [dx, dy] = [bx - ax, by - ay];
  const length = dx * dx + dy * dy;
  const t = length === 0 ? 0 : Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / length));
  return Math.hypot(px - ax - t * dx, py - ay - t * dy);
}
