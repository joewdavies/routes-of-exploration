import { describe, expect, it } from 'vitest';
import { seaRouter } from '../scripts/sea-route.ts';

/** An island on the equator, 10 degrees wide and 10 high. */
const between = seaRouter(([lon, lat]) => Math.abs(lon) < 5 && Math.abs(lat) < 5);

describe('seaRouter', () => {
  it('leaves a clear line alone', () => {
    expect(between([-10, 8], [10, 8])).toEqual([]);
  });
  it('rounds an island by its corners', () => {
    const points = between([-10, 2], [10, 2])!;
    expect(points.length).toBeGreaterThan(0);
    expect(points.length).toBeLessThan(4);
    for (const [lon, lat] of points) {
      expect(lat).toBeGreaterThan(4.7);
      expect(lat).toBeLessThan(6.5);
      expect(Math.abs(lon)).toBeLessThan(8);
    }
  });
  it('gives up when there is no way through', () => {
    expect(seaRouter(([lon, lat]) => Math.abs(lon) < 5 || Math.abs(lon) > 20 || Math.abs(lat) > 20)([-10, 0], [10, 0])).toBeUndefined();
  });
});
