import type { Position } from 'geojson';
import { describe, expect, it } from 'vitest';
import { drawLand, drawn, seaRouter } from '../scripts/sea-route.ts';

const box = (west: number, south: number, east: number, north: number): Position[] => [[west, south], [east, south], [east, north], [west, north]];
const isIn = ([w, s, e, n]: number[], [x, y]: Position) => x > w && x < e && y > s && y < n;
const pathOf = (a: Position, b: Position, between: Position[]) => {
  const all = [a, ...between, b];
  return all.slice(1).flatMap((p, i) => drawn(all[i], p));
};

describe('seaRouter', () => {
  const island = [-0.5, -0.5, 0.5, 0.5];
  const between = seaRouter(drawLand([[box(-0.5, -0.5, 0.5, 0.5)]]));

  it('leaves a clear line alone', () => {
    expect(between([-3, 0.8], [3, 0.8])).toEqual([]);
  });
  it('rounds even a small island by its near corners, without touching it', () => {
    const [a, b]: Position[] = [[-3, 0.2], [3, 0.2]];
    const points = between(a, b);
    expect(points.length).toBeGreaterThan(0);
    expect(points.length).toBeLessThan(6);
    expect(pathOf(a, b, points).some((p) => isIn(island, p))).toBe(false);
    for (const [lon, lat] of points) {
      expect(lat).toBeGreaterThan(0.2);
      expect(Math.abs(lon)).toBeLessThan(1.2);
    }
  });
  it('leaves a harbour behind the coast by the shortest way', () => {
    const [a, b]: Position[] = [[0, 0.4], [0, -3]];
    const inside = pathOf(a, b, between(a, b)).filter((p) => isIn(island, p));
    expect(Math.min(...inside.map((p) => p[1]))).toBeGreaterThan(0.3);
  });
  it('adds nothing in the open sea between two islands', () => {
    const both = seaRouter(drawLand([[box(-0.5, -0.5, 0.5, 0.5)], [box(19.5, -0.5, 20.5, 0.5)]]));
    const points = both([-3, 0.1], [23, 0.1]);
    expect(points.filter(([lon]) => lon < 5).length).toBeGreaterThan(0);
    expect(points.filter(([lon]) => lon > 15).length).toBeGreaterThan(0);
    expect(points.filter(([lon]) => lon > 1.2 && lon < 18.8)).toEqual([]);
  });
  it('does not go the long way round a coast that is far longer than the gap', () => {
    const wall = seaRouter(drawLand([[box(-0.2, -40, 0.2, 40)]]));
    for (const [, lat] of wall([-1, 0], [1, 0])) expect(Math.abs(lat)).toBeLessThan(2);
  });
});
