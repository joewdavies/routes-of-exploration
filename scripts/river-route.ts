/**
 * Makes river legs follow the mapped river between the places a source names, with Natural Earth's
 * river lines (public domain). Rerunning replaces the points it added before:
 *   node scripts/river-route.ts lewis-clark-1804
 */
import { readFileSync, writeFileSync } from 'node:fs';
import type { FeatureCollection, LineString, MultiLineString, Position } from 'geojson';
import { distanceKm } from '../src/geo/sphere.ts';
import type { Expedition, Waypoint } from './schema.ts';

const BASE = 'https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson';
const FILES = ['ne_10m_rivers_lake_centerlines', 'ne_10m_rivers_north_america', 'ne_10m_rivers_europe'];
/** A town can lie this far from the mapped line of its river. */
const MAX_OFFSET_KM = 25;
/** Lines that should meet at a confluence sometimes stop just short of it. */
const MAX_GAP_KM = 6;
/** Rivers wind, but a path longer than this has gone round by another river. */
const MAX_WINDING = 3;
const MIN_HOP_KM = 12;
/** About three pixels at the closest zoom. */
const TOLERANCE_KM = 1;

export interface RiverMap {
  points: Position[];
  links: Map<number, number>[];
}

export function riverMap(lines: Position[][]): RiverMap {
  const points: Position[] = [];
  const links: Map<number, number>[] = [];
  const ids = new Map<string, number>();
  const cells = new Map<string, number[]>();
  const ends = new Set<number>();
  const link = (a: number, b: number) => {
    const km = distanceKm(points[a], points[b]);
    links[a].set(b, km);
    links[b].set(a, km);
  };
  for (const line of lines) {
    let previous: number | undefined;
    line.forEach(([lon, lat], i) => {
      const key = `${lon.toFixed(3)},${lat.toFixed(3)}`;
      let id = ids.get(key);
      if (id === undefined) {
        id = points.push([lon, lat]) - 1;
        links.push(new Map());
        ids.set(key, id);
        const cell = `${Math.floor(lon * 10)},${Math.floor(lat * 10)}`;
        cells.set(cell, [...(cells.get(cell) ?? []), id]);
      }
      if (previous !== undefined && previous !== id) link(previous, id);
      if (i === 0 || i === line.length - 1) ends.add(id);
      previous = id;
    });
  }
  for (const end of ends) {
    const [x, y] = [Math.floor(points[end][0] * 10), Math.floor(points[end][1] * 10)];
    const near = [-1, 0, 1].flatMap((dx) => [-1, 0, 1].flatMap((dy) => cells.get(`${x + dx},${y + dy}`) ?? []));
    const [closest] = near
      .filter((id) => id !== end && !links[end].has(id))
      .map((id) => ({ id, km: distanceKm(points[id], points[end]) }))
      .sort((a, b) => a.km - b.km);
    if (closest && closest.km < MAX_GAP_KM) link(end, closest.id);
  }
  return { points, links };
}

/** The way along rivers from one place to the other, without the places themselves. */
export function alongRiver({ points, links }: RiverMap, from: Position, to: Position): Position[] | undefined {
  const nearby = (p: Position) =>
    points.flatMap((q, id) => {
      if (Math.abs(q[1] - p[1]) > 0.5) return [];
      const km = distanceKm(p, q);
      return km < MAX_OFFSET_KM ? [{ id, km }] : [];
    });
  // Leaving the river costs extra, so the path joins it as soon as it can.
  const away = (km: number) => km * 3;
  const goal = new Map(nearby(to).map(({ id, km }) => [id, away(km)]));
  const best = new Map(nearby(from).map(({ id, km }) => [id, away(km)]));
  const came = new Map<number, number>();
  const open = new Set(best.keys());
  const limit = MAX_WINDING * distanceKm(from, to) + 6 * MAX_OFFSET_KM;
  const done = new Set<number>();
  let end: { id: number; km: number } | undefined;
  while (open.size > 0) {
    let id = -1;
    for (const o of open) if (id < 0 || best.get(o)! < best.get(id)!) id = o;
    const km = best.get(id)!;
    if (km > Math.min(limit, end?.km ?? Infinity)) break;
    open.delete(id);
    done.add(id);
    const finish = goal.get(id);
    if (finish !== undefined && km + finish < (end?.km ?? Infinity)) end = { id, km: km + finish };
    for (const [next, step] of links[id]) {
      if (done.has(next) || km + step >= (best.get(next) ?? Infinity)) continue;
      best.set(next, km + step);
      came.set(next, id);
      open.add(next);
    }
  }
  if (!end) return undefined;
  const path = [points[end.id]];
  for (let id = came.get(end.id); id !== undefined; id = came.get(id)) path.unshift(points[id]);
  return path;
}

/** Douglas-Peucker, keeping both ends. */
export function simplify(path: Position[], toleranceKm: number): Position[] {
  if (path.length < 3) return path;
  const [a, b] = [path[0], path.at(-1)!];
  const squeeze = Math.cos((a[1] * Math.PI) / 180);
  const flat = (p: Position) => [(p[0] - a[0]) * squeeze * 111.2, (p[1] - a[1]) * 111.2];
  const [bx, by] = flat(b);
  const length = bx * bx + by * by;
  let worst = { i: 0, km: 0 };
  for (let i = 1; i < path.length - 1; i++) {
    const [x, y] = flat(path[i]);
    const t = length ? Math.max(0, Math.min(1, (x * bx + y * by) / length)) : 0;
    const km = Math.hypot(x - t * bx, y - t * by);
    if (km > worst.km) worst = { i, km };
  }
  if (worst.km <= toleranceKm) return [a, b];
  return [...simplify(path.slice(0, worst.i + 1), toleranceKm).slice(0, -1), ...simplify(path.slice(worst.i), toleranceKm)];
}

if (import.meta.main) {
  const files = await Promise.all(FILES.map(async (f) => (await (await fetch(`${BASE}/${f}.geojson`)).json()) as FeatureCollection<LineString | MultiLineString | null>));
  const lines = files.flatMap((f) => f.features).flatMap(({ geometry: g }) => (!g ? [] : g.type === 'LineString' ? [g.coordinates] : g.coordinates));
  const map = riverMap(lines);
  const round = (x: number) => Math.round(x * 1000) / 1000;
  for (const id of process.argv.slice(2)) {
    const file = `data/expeditions/${id}.json`;
    const data: Expedition = JSON.parse(readFileSync(file, 'utf8'));
    for (const leg of data.legs.filter((l) => l.mode === 'river')) {
      const places = leg.waypoints.filter((w) => w.basis !== 'river');
      leg.waypoints = places.flatMap((w, i): Waypoint[] => {
        const last = places[i - 1];
        // Shaping points cross lakes and estuaries; a hop this short is a walk to or from the bank.
        if (!last || last.basis === 'shaping' || w.basis === 'shaping' || distanceKm([last.lon, last.lat], [w.lon, w.lat]) < MIN_HOP_KM) return [w];
        const path = alongRiver(map, [last.lon, last.lat], [w.lon, w.lat]);
        const name = `${id}: ${leg.id}: ${last.place ?? '?'} to ${w.place ?? '?'}`;
        if (!path) console.warn(`${name}: no mapped river joins them`);
        else console.log(`${name}: joins ${distanceKm([last.lon, last.lat], path[0]).toFixed(0)} km away, leaves ${distanceKm([w.lon, w.lat], path.at(-1)!).toFixed(0)} km away`);
        return [...simplify(path ?? [], TOLERANCE_KM).map(([lon, lat]): Waypoint => ({ lon: round(lon), lat: round(lat), basis: 'river' })), w];
      });
    }
    writeFileSync(file, `${JSON.stringify(data, null, 2)}\n`);
  }
}
