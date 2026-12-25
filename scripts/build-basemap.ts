/**
 * Turns Natural Earth 50m land and Antarctic ice shelves (public domain) into two compact files: one in longitude and
 * latitude, and one already cut and drawn on the square of the ocean map (src/geo/ocean.ts).
 * Rings are delta-encoded by src/geo/rings.ts. Run by hand when the basemap changes; the output is committed.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { geoArea, geoProjection, geoStream } from 'd3-geo';
import type { FeatureCollection, MultiPolygon, Polygon, Position } from 'geojson';
import { adams, tilt } from '../src/geo/ocean.ts';
import { contains, encodeRing, simplify } from '../src/geo/rings.ts';
import { toLonLat } from '../src/geo/sphere.ts';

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

/** The square is 360 wide in the file, to use the same encoding as degrees. */
const square = geoProjection((lam, phi) => {
  const [x, y] = adams(lam, phi);
  return [x, -y];
}).scale(360).translate([180, 180]).precision(0.05);

/** Cuts polygons where the tilted globe is cut, which is what d3 does with the antimeridian. */
function onSquare(polygons: Position[][][]): Position[][][] {
  return polygons.flatMap((polygon) => {
    // d3 takes the inside of a ring to be on its right; Natural Earth does not say.
    const rings = polygon.map((ring, i) => {
      const tilted = ring.map((p) => toLonLat(tilt(p)));
      const isHole = i > 0;
      return geoArea({ type: 'Polygon', coordinates: [tilted] }) > 2 * Math.PI === isHole ? tilted : tilted.reverse();
    });
    const cut: Position[][] = [];
    const keep = (x: number, y: number) => cut.at(-1)!.push([Math.max(0, Math.min(360, x)), Math.max(0, Math.min(360, y))]);
    const nothing = () => {};
    geoStream({ type: 'Polygon', coordinates: rings }, square.stream({
      point: keep, lineStart: () => cut.push([]), lineEnd: () => cut.at(-1)!.push(cut.at(-1)![0]), polygonStart: nothing, polygonEnd: nothing,
    }));
    return assemble(cut);
  });
}

/** Sorts the rings of a cut polygon into outer rings with their holes. */
function assemble(rings: Position[][]): Position[][][] {
  const area = (r: Position[]) => r.slice(1).reduce((sum, p, i) => sum + (r[i][0] * p[1] - p[0] * r[i][1]) / 2, 0);
  const largestFirst = rings.filter((r) => Math.abs(area(r)) > 1e-4).sort((a, b) => Math.abs(area(b)) - Math.abs(area(a)));
  const outers: Position[][][] = [];
  for (const ring of largestFirst) {
    const around = outers.find(([outer]) => Math.sign(area(outer)) !== Math.sign(area(ring)) && contains(outer, ring[0]));
    if (around) around.push(ring);
    else outers.push([ring]);
  }
  return outers;
}

const [land, iceShelves] = [await load('ne_50m_land'), await load('ne_50m_antarctic_ice_shelves_polys')];
const save = (name: string, content: { land: number[][][]; iceShelves: number[][][] }) => {
  const out = JSON.stringify(content);
  writeFileSync(`public/data/${name}.json`, out);
  console.log(`${name}.json ${(out.length / 1024).toFixed(0)} KB, ${(gzipSync(out).length / 1024).toFixed(0)} KB gzipped`);
};
save('land', { land: encode(land), iceShelves: encode(iceShelves) });
save('land-ocean', { land: encode(onSquare(land)), iceShelves: encode(onSquare(iceShelves)) });
