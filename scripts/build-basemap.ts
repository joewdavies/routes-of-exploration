/**
 * Turns Natural Earth 50m land and Antarctic ice shelves (public domain) into one compact file.
 * Rings are delta-encoded by src/geo/rings.ts. Run by hand when the basemap changes; the output is committed.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import type { FeatureCollection, MultiPolygon, Polygon, Position } from 'geojson';
import { encodeRing, simplify } from '../src/geo/rings.ts';

const CACHE = '.cache/ne';
const BASE = 'https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson';
const TOLERANCE = 0.03;

async function load(name: string): Promise<Position[][][]> {
  const file = `${CACHE}/${name}.geojson`;
  if (!existsSync(file)) {
    const res = await fetch(`${BASE}/${name}.geojson`);
    if (!res.ok) throw new Error(`${name}: HTTP ${res.status}`);
    mkdirSync(CACHE, { recursive: true });
    writeFileSync(file, await res.text());
  }
  const fc: FeatureCollection<Polygon | MultiPolygon> = JSON.parse(readFileSync(file, 'utf8'));
  return fc.features.flatMap((f) => (f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates));
}

const encode = (polygons: Position[][][]) =>
  polygons
    .map((rings) => rings.map((ring) => encodeRing(simplify(ring, TOLERANCE))).filter((ring) => ring.length >= 8))
    .filter((rings) => rings.length > 0);

const out = JSON.stringify({
  land: encode(await load('ne_50m_land')),
  iceShelves: encode(await load('ne_50m_antarctic_ice_shelves_polys')),
});
writeFileSync('public/data/land.json', out);
console.log(`land.json ${(out.length / 1024).toFixed(0)} KB, ${(gzipSync(out).length / 1024).toFixed(0)} KB gzipped`);
