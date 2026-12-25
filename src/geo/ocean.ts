import type { Position } from 'geojson';
import { angle, type Vec3 } from './sphere.ts';

/**
 * The ocean map is the Spilhaus projection: the world in a square with the seas in one piece, cut open
 * through Asia and the Americas. It is Adams's "World in a Square II" on a tilted globe. Formulas and
 * constants follow PROJ (spilhaus.cpp and adams.cpp, MIT licence: see proj-LICENSE.txt).
 */
const RAD = Math.PI / 180;
const [LON_0, LAT_0, AZIMUTH] = [66.94970198 * RAD, -49.56371678 * RAD, 40.17823482 * RAD];
const SIN_ALPHA = -Math.cos(LAT_0) * Math.cos(AZIMUTH);
const COS_ALPHA = Math.sqrt(1 - SIN_ALPHA ** 2);
const LAMBDA_0 = LON_0 + Math.atan2(Math.tan(AZIMUTH), -Math.sin(LAT_0));
const BETA = Math.PI + Math.atan2(-Math.sin(AZIMUTH), -Math.tan(LAT_0));

/** On the tilted globe the map is cut along the meridian of 180 degrees, from pole to pole. */
export function tilt(p: Position): Vec3 {
  const [lam, phi] = [p[0] * RAD - LAMBDA_0, p[1] * RAD];
  const [east, north] = [Math.cos(phi) * Math.cos(lam), Math.sin(phi)];
  const turned = BETA + Math.atan2(Math.cos(phi) * Math.sin(lam), SIN_ALPHA * east + COS_ALPHA * north);
  const y = Math.max(-1, Math.min(1, SIN_ALPHA * north - COS_ALPHA * east));
  const r = Math.sqrt(1 - y * y);
  return [r * Math.sin(turned), y, r * Math.cos(turned)];
}

/** The way back: the point of the Earth at a point of the tilted globe. */
export function untilt([x, y, z]: Vec3): Vec3 {
  const r = Math.sqrt(Math.max(0, 1 - y * y));
  const turned = Math.atan2(x, z) - BETA;
  const [along, across] = [r * Math.cos(turned), r * Math.sin(turned)];
  const [east, north] = [SIN_ALPHA * along - COS_ALPHA * y, COS_ALPHA * along + SIN_ALPHA * y];
  const [sin, cos] = [Math.sin(LAMBDA_0), Math.cos(LAMBDA_0)];
  return [across * cos + east * sin, north, east * cos - across * sin];
}

/** Elliptic integral of the first kind for k² = 0.5, as a Chebyshev series. */
function elliptic(phi: number): number {
  const y = 2 * ((phi * 2) / Math.PI) ** 2 - 1;
  let [d1, d2] = [0, 0];
  for (const c of [-8.58691003636495e-7, 2.02692115653689e-7, 3.12960480765314e-5, 5.30394739921063e-5, -0.0012804644680613, -0.00575574836830288, 0.0914203033408211]) {
    [d1, d2] = [2 * y * d1 - d2 + c, d1];
  }
  return phi * (y * d1 - d2 + 0.5 * 2.19174570831038);
}
const HALF_SIDE = elliptic(Math.PI / 2);

const unit = (n: number) => Math.max(-1, Math.min(1, n));

/** Longitude and latitude on the tilted globe, in radians, to a position on the square: 0 to 1, from the top left. */
export function adams(lam: number, phi: number): [number, number] {
  const t = Math.tan(phi / 2);
  const s = Math.sqrt(Math.max(0, 1 - t * t)) * Math.sin(lam / 2);
  const [a, b] = [Math.acos(unit(s)), Math.acos(unit(t))];
  const m = Math.asin(Math.sqrt(unit(1 + Math.min(0, Math.cos(a + b)))));
  const n = Math.asin(Math.sqrt(unit(Math.abs(1 - Math.max(0, Math.cos(a - b))))));
  const [x, y] = [elliptic(t + s < 0 ? -m : m), elliptic(t - s < 0 ? -n : n)];
  // PROJ turns the square by 45 degrees twice, which leaves its sides upright.
  return [0.5 - x / HALF_SIDE / 2, 0.5 + y / HALF_SIDE / 2];
}

const onSquare = ([x, y, z]: Vec3): [number, number] => adams(Math.atan2(x, z), Math.asin(unit(y)));

export const oceanPoint = (p: Position): [number, number] => onSquare(tilt(p));

/** How far a drawn line may stray from the true curve, as a fraction of the map. */
const TOLERANCE = 0.0004;

/** Draws a path on the square, cut in two wherever it leaves by one side and comes back by another. */
export function oceanLines(path: Position[]): [number, number][][] {
  const points = path.map(tilt);
  const lines: [number, number][][] = [[onSquare(points[0])]];
  for (let i = 1; i < points.length; i++) {
    const [a, b] = [points[i - 1], points[i]];
    const seam = crossing(a, b);
    if (seam) {
      const phi = Math.asin(unit(seam[1]));
      const side = Math.sign(a[0]) || -Math.sign(b[0]);
      const [leaving, entering] = [adams(side * Math.PI, phi), adams(-side * Math.PI, phi)];
      bend(lines.at(-1)!, a, seam, leaving);
      lines.push([entering]);
      bend(lines.at(-1)!, seam, b, onSquare(b));
    } else {
      bend(lines.at(-1)!, a, b, onSquare(b));
    }
  }
  return lines.filter((l) => l.length > 1);
}

/** Where the great circle from a to b crosses the cut, if it does. */
function crossing(a: Vec3, b: Vec3): Vec3 | undefined {
  if (a[0] >= 0 === b[0] >= 0) return undefined;
  const at = between(a, b, a[0] / (a[0] - b[0]));
  return at[2] < 0 ? at : undefined;
}

function between(a: Vec3, b: Vec3, t: number): Vec3 {
  const v = a.map((n, i) => n + t * (b[i] - n)) as Vec3;
  const length = Math.hypot(...v);
  return v.map((n) => n / length) as Vec3;
}

/** Adds the way from a, already on the line, to b, with as many points between as the curve needs. */
function bend(line: [number, number][], a: Vec3, b: Vec3, end: [number, number], depth = 0): void {
  const start = line.at(-1)!;
  if (depth < 8 && angle(a, b) > 1e-5) {
    const middle = between(a, b, 0.5);
    const [x, y] = onSquare(middle);
    if (Math.hypot(x - (start[0] + end[0]) / 2, y - (start[1] + end[1]) / 2) > TOLERANCE) {
      bend(line, a, middle, [x, y], depth + 1);
      bend(line, middle, b, end, depth + 1);
      return;
    }
  }
  line.push(end);
}
