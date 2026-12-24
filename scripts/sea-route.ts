/**
 * Keeps sea legs off the land: where a straight line between two sourced points would cross it, adds `shaping`
 * points at the capes in between. They follow the shortest way round, so they suggest no course of their own.
 *   node scripts/sea-route.ts <expedition id>...
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import type { Position } from 'geojson';
import { distanceKm, greatCircle } from '../src/geo/sphere.ts';
import { loadLandTest } from './land.ts';
import type { Expedition, Waypoint } from './schema.ts';

const STEP = 0.25;
const COLS = 360 / STEP;
const ROWS = 180 / STEP;
/** A line may clip this much coast in one go, well inside what the data checks allow. */
const CLIP_KM = 25;
/** Ports and river mouths lie on or behind the coastline. */
const HARBOUR_KM = 60;
/** Cells beside the land cost more, which keeps the line a little offshore. */
const COAST_COST = 2;
/** Beyond this detour the way round is a guess about the course, and needs a source instead. */
const MAX_DETOUR = 4;

const centre = (cell: number): Position => [((cell % COLS) + 0.5) * STEP - 180, (Math.floor(cell / COLS) + 0.5) * STEP - 90];
const cellOf = ([lon, lat]: Position) =>
  Math.min(ROWS - 1, Math.floor((lat + 90) / STEP)) * COLS + (Math.floor((lon + 180) / STEP) % COLS);

export function seaRouter(isLand: (p: Position) => boolean) {
  const land = new Int8Array(COLS * ROWS).fill(-1);
  const blocked = (cell: number) => {
    if (land[cell] < 0) land[cell] = isLand(centre(cell)) ? 1 : 0;
    return land[cell] === 1;
  };
  const around = (cell: number) => {
    const [x, y] = [cell % COLS, Math.floor(cell / COLS)];
    const cells: number[] = [];
    for (let dy = -1; dy <= 1; dy++)
      for (let dx = -1; dx <= 1; dx++)
        if ((dx || dy) && y + dy >= 0 && y + dy < ROWS) cells.push((y + dy) * COLS + ((x + dx + COLS) % COLS));
    return cells;
  };

  /** Longest stretch of land under the line, leaving out what lies within reach of a harbour. */
  const clear = (a: Position, b: Position, harbours: Position[]) => {
    const path = greatCircle(a, b, 0.05);
    const step = distanceKm(a, b) / (path.length - 1);
    let run = 0;
    for (const p of path) {
      run = isLand(p) && !harbours.some((h) => distanceKm(h, p) < HARBOUR_KM) ? run + step : 0;
      if (run > CLIP_KM) return false;
    }
    return true;
  };

  const openWater = (from: Position) => {
    const seen = new Set([cellOf(from)]);
    for (const cell of seen) {
      if (distanceKm(from, centre(cell)) > 150) return undefined;
      if (!blocked(cell)) return cell;
      for (const next of around(cell)) seen.add(next);
    }
    return undefined;
  };

  /** Points to add between two places: none if the line is clear, undefined if there is no reasonable way by sea. */
  return function shapingBetween(a: Position, b: Position): Position[] | undefined {
    const harbours = [a, b];
    if (clear(a, b, harbours)) return [];
    const [start, goal] = [openWater(a), openWater(b)];
    if (start === undefined || goal === undefined) return undefined;

    const limit = MAX_DETOUR * distanceKm(a, b) + 500;
    const cost = new Map([[start, 0]]);
    const previous = new Map<number, number>();
    const done = new Set<number>();
    const queue = new Queue();
    queue.push(start, 0);
    for (let cell = queue.pop(); cell !== undefined && cell !== goal; cell = queue.pop()) {
      if (done.has(cell)) continue;
      done.add(cell);
      for (const next of around(cell)) {
        if (blocked(next)) continue;
        const total = cost.get(cell)! + distanceKm(centre(cell), centre(next)) * (around(next).some(blocked) ? COAST_COST : 1);
        if (total > limit * COAST_COST || total >= (cost.get(next) ?? Infinity)) continue;
        cost.set(next, total);
        previous.set(next, cell);
        queue.push(next, total + distanceKm(centre(next), centre(goal)));
      }
    }
    if (!previous.has(goal) && goal !== start) return undefined;

    const path = [centre(goal)];
    for (let cell = previous.get(goal); cell !== undefined; cell = previous.get(cell)) path.unshift(centre(cell));
    // Costs above include the coast allowance, so the real length is only known now.
    if (path.reduce((km, p, i) => km + (i > 0 ? distanceKm(path[i - 1], p) : 0), 0) > limit) return undefined;
    const all = [a, ...path, b];
    const kept: Position[] = [];
    for (let i = 0; i < all.length - 1; ) {
      let next = all.length - 1;
      while (next > i + 1 && !clear(all[i], all[next], harbours)) next--;
      if (next < all.length - 1) kept.push(all[next]);
      i = next;
    }
    return kept;
  };
}

/** Smallest first. */
class Queue {
  private readonly items: [number, number][] = [];
  push(cell: number, rank: number) {
    let i = this.items.push([cell, rank]) - 1;
    for (let up = (i - 1) >> 1; i > 0 && this.items[up][1] > rank; i = up, up = (i - 1) >> 1) this.swap(i, up);
  }
  pop(): number | undefined {
    const first = this.items[0];
    const last = this.items.pop();
    if (!first || !last) return undefined;
    if (this.items.length > 0) {
      this.items[0] = last;
      for (let i = 0; ; ) {
        const child = [2 * i + 1, 2 * i + 2].filter((c) => c < this.items.length).sort((x, y) => this.items[x][1] - this.items[y][1])[0];
        if (child === undefined || this.items[child][1] >= this.items[i][1]) break;
        this.swap(i, child);
        i = child;
      }
    }
    return first[0];
  }
  private swap(i: number, j: number) {
    [this.items[i], this.items[j]] = [this.items[j], this.items[i]];
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const between = seaRouter(loadLandTest());
  for (const id of process.argv.slice(2)) {
    const file = `data/expeditions/${id}.json`;
    const data: Expedition = JSON.parse(readFileSync(file, 'utf8'));
    let added = 0;
    for (const leg of data.legs) {
      if (leg.mode !== 'sea') continue;
      leg.waypoints = leg.waypoints.flatMap((w, i): Waypoint[] => {
        const last = leg.waypoints[i - 1];
        if (!last) return [w];
        const points = between([last.lon, last.lat], [w.lon, w.lat]);
        if (!points) console.warn(`${id}: ${leg.id} [${i}] ${last.place ?? ''} to ${w.place ?? ''}: no reasonable way by sea, needs a sourced point in between`);
        added += points?.length ?? 0;
        return [...(points ?? []).map(([lon, lat]): Waypoint => ({ lon: round(lon), lat: round(lat), basis: 'shaping' })), w];
      });
    }
    writeFileSync(file, `${JSON.stringify(data, null, 2)}\n`);
    console.log(`${id}: ${added} shaping points added`);
  }
}

function round(x: number): number {
  return Math.round(x * 1000) / 1000;
}
