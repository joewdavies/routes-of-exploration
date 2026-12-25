/**
 * Modern place names for the background of the map: countries, seas, islands, mountains and towns from Natural Earth
 * (public domain), in every language of the site, and smaller towns from GeoNames (CC BY 4.0) under their local names.
 * Run by hand; the output is committed. cities5000.txt comes from https://download.geonames.org/export/dump/
 *
 *   node scripts/build-places.ts path/to/cities5000.txt
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import type { Position } from 'geojson';
import { LANGS, type Lang } from '../src/data/languages.ts';
import type { PackedPlaces, PlaceKind } from '../src/data/places.ts';
import { contains } from '../src/geo/rings.ts';
import { distanceKm } from '../src/geo/sphere.ts';
import { loadNaturalEarth } from './natural-earth.ts';

interface Place {
  kind: PlaceKind;
  /** The zoom it appears at. */
  zoom: number;
  at: Position;
  names: Record<Lang, string>;
}

/** Natural Earth counts zoom in tiles half as large as MapLibre's. A level earlier still, as names that collide are left out. */
const zoomOf = (theirs: number, first = 0) => Math.min(8, Math.max(first, Math.round(theirs - 1.6)));

type Properties = Record<string, string | number | null>;
/** Some of the files have their property names in capitals. */
async function load(name: string) {
  return (await loadNaturalEarth(name)).features.map((f) => ({
    p: Object.fromEntries(Object.entries(f.properties ?? {}).map(([k, v]) => [k.toLowerCase(), v])) as Properties,
    geometry: f.geometry,
  }));
}
const namesOf = (p: Properties) =>
  Object.fromEntries(LANGS.map((l) => [l, String(p[`name_${l}`] || p.name_en || p.name)])) as Record<Lang, string>;

/** Somewhere well inside the largest part of an area; the centre of a curved sea can be on land. */
function inside(polygons: Position[][][]): Position {
  const size = (ring: Position[]) => Math.abs(ring.slice(1).reduce((sum, p, i) => sum + ring[i][0] * p[1] - p[0] * ring[i][1], 0));
  const [outer] = polygons.reduce((a, b) => (size(b[0]) > size(a[0]) ? b : a));
  const [xs, ys] = [outer.map((p) => p[0]), outer.map((p) => p[1])];
  const [west, east, south, north] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const flatten = Math.cos((((south + north) / 2) * Math.PI) / 180);
  const STEPS = 24;
  let best: Position = [(west + east) / 2, (south + north) / 2];
  let room = 0;
  for (let i = 1; i < STEPS; i++) {
    for (let j = 1; j < STEPS; j++) {
      const p = [west + ((east - west) * i) / STEPS, south + ((north - south) * j) / STEPS];
      if (!contains(outer, p)) continue;
      const nearest = Math.min(...outer.map((q) => Math.hypot((p[0] - q[0]) * flatten, p[1] - q[1])));
      if (nearest > room) [best, room] = [p, nearest];
    }
  }
  return best;
}
const partsOf = (g: GeoJSON.Geometry): Position[][][] =>
  g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : [];

const LANDFORMS = new Set(['Island', 'Island group', 'Range/mtn', 'Desert', 'Plateau', 'Pen/cape', 'Peninsula']);

const [countries, seas, regions, points, cities] = await Promise.all(
  ['ne_50m_admin_0_countries', 'ne_10m_geography_marine_polys', 'ne_10m_geography_regions_polys', 'ne_10m_geography_regions_points', 'ne_10m_populated_places'].map(load),
);
/** Small enough for its name to cover that of a larger neighbour. */
const isTiny = (p: Properties) => Number(p.pop_est) < 500_000;
const townNames = new Set(cities.map(({ p }) => p.name_en));
const places: Place[] = [
  // Monaco, Djibouti and the like are on the map as towns already; Armenia only shares its name with a town.
  ...countries.filter(({ p }) => !townNames.has(p.name_en) || Number(p.pop_est) > 1.2e6)
    .map(({ p }): Place => ({ kind: 'country', zoom: zoomOf(Number(p.min_label), isTiny(p) ? 5 : 0), at: [Number(p.label_x), Number(p.label_y)], names: namesOf(p) })),
  ...seas.map(({ p, geometry }): Place => ({ kind: 'sea', zoom: zoomOf(Number(p.min_label)), at: inside(partsOf(geometry)), names: namesOf(p) })),
  ...regions.filter(({ p }) => LANDFORMS.has(String(p.featurecla)))
    .map(({ p, geometry }): Place => ({ kind: 'land', zoom: zoomOf(Number(p.min_label)), at: inside(partsOf(geometry)), names: namesOf(p) })),
  ...points.filter(({ p }) => /island|cape/.test(String(p.featurecla)))
    .map(({ p, geometry }): Place => ({ kind: 'land', zoom: 6, at: (geometry as GeoJSON.Point).coordinates, names: namesOf(p) })),
  ...cities.map(({ p, geometry }): Place => ({ kind: 'town', zoom: zoomOf(Number(p.min_zoom), 1), at: (geometry as GeoJSON.Point).coordinates, names: namesOf(p) })),
].filter((p) => p.names.en !== 'null');

/** A tenth of a kilometre or so is plenty for a name. */
const round = (n: number) => Math.round(n * 1000) / 1000;

function save(name: string, list: { kind: PlaceKind; zoom: number; at: Position; name: string }[]): void {
  const packed: PackedPlaces = {};
  for (const { kind, zoom, at, name: text } of list) ((packed[kind] ??= {})[zoom] ??= []).push(text, round(at[0]), round(at[1]));
  const out = JSON.stringify(packed);
  writeFileSync(`public/data/${name}.json`, out);
  console.log(`${name}.json: ${list.length} names, ${(out.length / 1024).toFixed(0)} KB, ${(gzipSync(out).length / 1024).toFixed(0)} KB gzipped`);
}
for (const l of LANGS) save(`places-${l}`, places.map((p) => ({ ...p, name: p.names[l] })));

/** Largest first, so that they win where names collide. */
const towns = readFileSync(process.argv[2], 'utf8').trim().split('\n').map((line) => line.split('\t'))
  // PPLX is a part of a town; the rest are abandoned, destroyed or historical.
  .filter((c) => !['PPLX', 'PPLQ', 'PPLW', 'PPLH', 'PPLCH'].includes(c[7]))
  .map((c) => ({ name: c[1], at: [Number(c[5]), Number(c[4])], people: Number(c[14]) }))
  .sort((a, b) => b.people - a.people);
const cell = ([lon, lat]: Position) => `${Math.floor(lon)},${Math.floor(lat)}`;
const known = new Map<string, Position[]>();
for (const p of places) if (p.kind === 'town') known.set(cell(p.at), [...(known.get(cell(p.at)) ?? []), p.at]);
const isKnown = (at: Position) => [-1, 0, 1].some((x) => [-1, 0, 1].some((y) => known.get(cell([at[0] + x, at[1] + y]))?.some((k) => distanceKm(k, at) < 8)));
save('places-towns', towns.filter((town) => !isKnown(town.at)).map(({ name, at, people }) => ({ kind: 'town', zoom: people >= 50000 ? 5 : people >= 15000 ? 6 : 7, at, name })));
