import type { Position } from 'geojson';
import { FLAT_HEIGHT, flatPoint } from './flat.ts';
import { oceanLines, oceanPoint } from './ocean.ts';

export type Projection = 'globe' | 'flat' | 'ocean';

/** Where the map is looking. On a plane, `lon` and `lat` are MapLibre's own for that spot, not those of the place drawn there. */
export interface Camera {
  lat: number;
  lon: number;
  zoom: number;
  bearing: number;
}

type Point = [number, number];

/** A map drawn on a plane 1 wide, measured from the top left; MapLibre's own world is 1 high as well. */
export interface Plane {
  /** What its sources and layers are called after. */
  prefix: string;
  height: number;
  /** Whether it repeats sideways without end. */
  wraps: boolean;
  point: (p: Position) => Point;
  /** A path as drawn, in as many parts as the edges of the map cut it into. */
  lines: (path: Position[]) => Point[][];
}

export const PLANES: Record<Exclude<Projection, 'globe'>, Plane> = {
  flat: { prefix: 'flat-', height: FLAT_HEIGHT, wraps: true, point: flatPoint, lines: (path) => [path.map(flatPoint)] },
  ocean: { prefix: 'ocean-', height: 1, wraps: false, point: oceanPoint, lines: oceanLines },
};

/**
 * MapLibre can draw flat maps in Mercator only. All our data is bundled, so we hand it the longitude
 * and latitude that Mercator draws at the point we want.
 */
export const toLngLat = ([x, y]: Point): Point => [x * 360 - 180, (Math.atan(Math.sinh(Math.PI * (1 - 2 * y))) * 180) / Math.PI];
