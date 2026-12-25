import type { Position } from 'geojson';
import { toLonLat, toVec, type Vec3 } from './sphere.ts';

/** How the globe faces the viewer: the directions that point right, up and towards them. */
export type Facing = [right: Vec3, up: Vec3, front: Vec3];

const RAD = Math.PI / 180;
const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

/** East and north of a place. */
function compass([lon, lat]: Position): [Vec3, Vec3] {
  const east = toVec([lon + 90, 0]);
  return [east, cross(toVec([lon, lat]), east)];
}

export function facing(center: Position, bearing: number): Facing {
  const [east, north] = compass(center);
  const [s, c] = [Math.sin(bearing * RAD), Math.cos(bearing * RAD)];
  const up = north.map((n, i) => c * n + s * east[i]) as Vec3;
  const front = toVec(center);
  return [cross(up, front), up, front];
}

export function cameraOf([, up, front]: Facing): { center: Position; bearing: number } {
  const center = toLonLat(front);
  const [east, north] = compass(center);
  return { center, bearing: Math.atan2(dot(up, east), dot(up, north)) / RAD };
}

/** A place on the globe as the viewer sees it, and back. */
export const seen = (axes: Facing, place: Vec3): Vec3 => axes.map((axis) => dot(axis, place)) as Vec3;

/** Turns the globe the shortest way that brings what the viewer saw at `from` to `to`. */
export function roll(axes: Facing, from: Vec3, to: Vec3): Facing {
  const axis = cross(to, from);
  const c = dot(from, to);
  // Rodrigues' formula for the turn that takes `to` onto `from`, applied to the viewer rather than the globe.
  const turn = (v: Vec3): Vec3 => {
    const w = cross(axis, v);
    const ww = cross(axis, w);
    return v.map((n, i) => n + w[i] + ww[i] / (1 + c)) as Vec3;
  };
  const [x, y, z] = ([[1, 0, 0], [0, 1, 0], [0, 0, 1]] as Vec3[]).map(turn);
  const inWorld = (v: Vec3) => [0, 1, 2].map((i) => axes[0][i] * v[0] + axes[1][i] * v[1] + axes[2][i] * v[2]) as Vec3;
  return [inWorld(x), inWorld(y), inWorld(z)];
}
