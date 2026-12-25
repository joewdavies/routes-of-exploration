import { describe, expect, it } from 'vitest';
import { checkExpedition } from '../scripts/checks.ts';
import { busiestSide, compile } from '../scripts/compile.ts';
import { unpackRoutes } from '../src/data/routes.ts';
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
    ['days that do not exist', [at(0, 0, { date: '1901-02-30' }), at(1, 0)], /no such day/],
    ['disorder hidden behind a coarse date', [at(0, 0, { date: '1901-06-15' }), at(1, 0, { date: '1901' }), at(2, 0, { date: '1901-03-01' })], /is before 1901-06-15/],
    ['shaping points across open sea', [at(0, 0), { lon: 10, lat: 0, basis: 'shaping' }, at(20, 0), at(21, 0), at(22, 0)], /shaping point/],
    ['out-of-range coordinates', [at(0, 95), at(1, 0)], /lat/],
  ])('rejects %s', (_, waypoints, message) => {
    expect(errors(make(waypoints))).toMatch(message);
  });
  it('lets an unrecorded ocean crossing be joined end to end', () => {
    const crossing = [at(0, 0), at(38, 0)];
    expect(errors(make(crossing, { certainty: 'approximate' }))).toBe('');
    expect(errors(make(crossing))).toMatch(/jump/);
  });
  it('notices a continent crossed in small steps', () => {
    expect(errors(make(Array.from({ length: 20 }, (_, i) => at(i / 5, 0))), () => true)).toMatch(/crosses/);
  });
  it('accepts a repeated day when sailing east across the date line, but not elsewhere', () => {
    const dates = ['1901-01-02', '1901-01-01'];
    expect(errors(make([at(179, 0, { date: dates[0] }), at(-179, 0, { date: dates[1] })]))).toBe('');
    expect(errors(make([at(-179, 0, { date: dates[0] }), at(179, 0, { date: dates[1] })]))).toMatch(/is before/);
  });
  it('accepts parties travelling at the same time', () => {
    const e = make([at(0, 0, { date: '1901-01' }), at(1, 0, { date: '1901-06-01' })]);
    e.legs.push({ ...e.legs[0], id: 'second', waypoints: [at(1, 0, { date: '1901-02-01' }), at(2, 0, { date: '1901-03' })] });
    expect(errors(e)).toBe('');
  });
  it('rejects documented legs that shaping makes much longer', () => {
    const shaping: Waypoint = { lon: 1, lat: 1, basis: 'shaping' };
    const points = [at(0, 0), shaping, at(2, 0)];
    expect(errors(make(points))).toMatch(/41% longer/);
    expect(errors(make([at(0, 0), { ...shaping, lat: 0.2 }, at(2, 0)]))).toBe('');
    expect(errors(make(points, { certainty: 'approximate' }))).toBe('');
  });
  it('rejects sea legs over land but allows land legs', () => {
    const points = [at(0, 0), at(5, 0)];
    expect(errors(make(points), () => true)).toMatch(/crosses/);
    expect(errors(make(points, { mode: 'land' }), () => true)).toBe('');
  });
});

describe('busiestSide', () => {
  it('faces the most stops, not the empty middle', () => {
    expect(busiestSide([[0, 0], [170, 10], [180, 0], [170, -10]]).map(Math.round)).toEqual([173, 0]);
  });
});

describe('routes as packed for the browser', () => {
  const curved = (e: Expedition) => {
    const { routes, index } = compile([e]);
    return unpackRoutes(routes, index).features;
  };
  it('keeps every waypoint exactly', () => {
    const points = [at(179.123, -45.6), at(-179.5, 0.001), at(-120.25, 60)];
    const drawn = curved(make(points))[0].geometry.coordinates[0].map(([lon, lat]) => `${(((lon + 540) % 360) - 180).toFixed(3)} ${lat.toFixed(3)}`);
    for (const { lon, lat } of points) expect(drawn).toContain(`${lon.toFixed(3)} ${lat.toFixed(3)}`);
  });
  it('keeps the real pole and marks the part beyond the Mercator limit', () => {
    const [feature] = curved(make([at(-163, -80), at(-163, -90)], { mode: 'ice' }));
    expect(feature.properties.beyond).toEqual([1]);
    expect(feature.geometry.coordinates[0].at(-1)).toEqual(feature.geometry.coordinates[1][0]);
    expect(feature.geometry.coordinates[1].at(-1)).toEqual([-163, -90]);
  });
  it('never jumps across the map', () => {
    const lons = curved(make([at(170, 10), at(-170, 10), at(170, -10)]))[0].geometry.coordinates[0].map((p) => p[0]);
    for (let i = 1; i < lons.length; i++) expect(Math.abs(lons[i] - lons[i - 1])).toBeLessThan(10);
  });
});
