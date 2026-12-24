import type { Position } from 'geojson';
import { angle, toLonLat, toVec, type Vec3 } from './sphere.ts';

/**
 * Smallest circle on the globe around all points, by the Badoiu-Clarkson iteration: keep stepping
 * towards the farthest point, less each time. Works across the antimeridian and the poles, where a
 * longitude and latitude box does not.
 */
export function boundingCap(points: Position[]): { center: Position; radius: number } {
  const vectors = points.map(toVec);
  let center = vectors[0];
  const farthest = () => vectors.reduce((far, v) => (angle(center, v) > angle(center, far) ? v : far), vectors[0]);
  for (let i = 2; i < 60; i++) {
    const far = farthest();
    const moved = center.map((c, k) => c + (far[k] - c) / i) as Vec3;
    const length = Math.hypot(...moved);
    if (length < 1e-6) break;
    center = moved.map((c) => c / length) as Vec3;
  }
  return { center: toLonLat(center), radius: angle(center, farthest()) };
}

/** MapLibre zoom at which a globe has the given radius in pixels, seen from above this latitude. */
export function zoomForGlobeRadius(pixels: number, latitude: number, limit: number): number {
  const scale = Math.cos((Math.min(Math.abs(latitude), limit) * Math.PI) / 180);
  return Math.log2((pixels * 2 * Math.PI * scale) / 512);
}

/**
 * Globe radius at which a cap of `angle` radians, seen from above its middle, appears `size` pixels
 * from middle to edge. A cap that reaches past the horizon gets the whole globe at that size.
 * `distance` is the camera's height above the surface in pixels: 1.5 times the view height in MapLibre.
 */
export function globeRadius(size: number, distance: number, angle: number): number {
  const wholeGlobe = (size * (size + Math.hypot(size, distance))) / distance;
  const facing = distance * Math.sin(angle) - size * (1 - Math.cos(angle));
  const horizon = Math.acos(wholeGlobe / (wholeGlobe + distance));
  return angle >= horizon || facing <= 0 ? wholeGlobe : (size * distance) / facing;
}
