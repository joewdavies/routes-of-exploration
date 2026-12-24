import { describe, expect, it } from 'vitest';
import { checkExpedition } from '../scripts/checks.ts';
import { compile } from '../scripts/compile.ts';
import type { Expedition, Waypoint } from '../scripts/schema.ts';

const at = (lon: number, lat: number, extra: Partial<Waypoint> = {}): Waypoint => ({ lon, lat, basis: 'logged', ref: 'p. 1', ...extra });
const make = (waypoints: Waypoint[], extra: Partial<Expedition['legs'][number]> = {}): Expedition => ({
  id: 'test', name: 'Test', leader: 'Test', people: [], ships: [], startYear: 1900, endYear: 1901, regions: ['pacific'],
  summary: 'x'.repeat(100), outcome: 'x'.repeat(30),
  sources: [{ id: 'log', title: 'Log', url: 'https://example.org', licence: 'Public domain' }],
  legs: [{ id: 'out', mode: 'sea', certainty: 'documented', source: 'log', waypoints, ...extra }],
});
const errors = (e: Expedition, isLand = () => false) => checkExpedition(e, isLand).errors.join('\n');

describe('checkExpedition', () => {
  it('accepts a sound route across the antimeridian', () => {
    expect(errors(make([at(179, 0, { date: '1900-01-01' }), at(-179, 0, { date: '1900-01-02' })]))).toBe('');
  });
  it.each<[string, Waypoint[], RegExp]>([
    ['unordered dates', [at(0, 0, { date: '1901-02' }), at(1, 0, { date: '1901-01-31' })], /is before/],
    ['dates outside the expedition', [at(0, 0, { date: '1899' }), at(1, 0)], /outside/],
    ['big jumps', [at(0, 0), at(60, 0)], /jump/],
    ['impossible speed', [at(0, 0, { date: '1900-01-01' }), at(20, 0, { date: '1900-01-02' })], /km\/day/],
    ['unknown sources', [at(0, 0, { source: 'nope' }), at(1, 0)], /unknown source/],
    ['logged points without a reference', [at(0, 0, { ref: undefined }), at(1, 0)], /need a ref/],
    ['out-of-range coordinates', [at(0, 95), at(1, 0)], /lat/],
  ])('rejects %s', (_, waypoints, message) => {
    expect(errors(make(waypoints))).toMatch(message);
  });
  it('rejects sea legs over land but allows land legs', () => {
    const points = [at(0, 0), at(5, 0)];
    expect(errors(make(points), () => true)).toMatch(/crosses/);
    expect(errors(make(points, { mode: 'land' }), () => true)).toBe('');
  });
});

describe('compile', () => {
  it('keeps the real pole and marks the part beyond the Mercator limit', () => {
    const { routes } = compile([make([at(-163, -80), at(-163, -90)], { mode: 'ice' })]);
    const [feature] = routes.features;
    expect(feature.properties.beyond).toEqual([1]);
    expect(feature.geometry.coordinates[0].at(-1)).toEqual(feature.geometry.coordinates[1][0]);
    expect(feature.geometry.coordinates[1].at(-1)).toEqual([-163, -90]);
  });
  it('never jumps across the map', () => {
    const { routes } = compile([make([at(170, 10), at(-170, 10), at(170, -10)])]);
    const lons = routes.features[0].geometry.coordinates[0].map((p) => p[0]);
    for (let i = 1; i < lons.length; i++) expect(Math.abs(lons[i] - lons[i - 1])).toBeLessThan(2);
  });
});
