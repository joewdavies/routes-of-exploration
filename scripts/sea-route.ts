/**
 * Keeps sea legs off the land: where the line between two points would cross it, adds `shaping` points round the
 * coast in between. They follow the shortest way round, so they suggest no course of their own.
 *   node scripts/sea-route.ts [expedition id]...
 */
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import type { Position } from 'geojson';
import { decodeRing } from '../src/geo/rings.ts';
import { distanceKm, greatCircle } from '../src/geo/sphere.ts';
import type { Expedition, Waypoint } from './schema.ts';

/** Cells of about 2.8 km. The shipped coast is no finer than that. */
const PER_DEGREE = 40;
const COLS = 360 * PER_DEGREE;
const ROWS = 180 * PER_DEGREE;
/**
 * What a kilometre costs. Land is dear but not forbidden: ports lie behind the simplified coast, and some straits are
 * closed on it, so a route may cut a corner of land where the way round would be far longer.
 */
const COST = { sea: 1, coast: 2, land: 60 };
/** How far before and after the land a way round may start. */
const RUN_UP_KM = 60;
/** Going further round than this would be a claim about the course; a logged position may just be on the wrong side of an island. */
const longestWay = (km: number) => 1.5 * km + 100;
/** The browser bends lines along great circles in steps of this size and draws them straight in between. */
const DRAWN_STEP_DEG = 2;
const SAMPLE_KM = 1.5;

/** One byte per cell: 1 is land, 2 is sea beside it. */
export type LandGrid = Uint8Array;

/** Fills the polygons row by row, much quicker than asking for each cell whether it is inside one. */
export function drawLand(polygons: Position[][][]): LandGrid {
  const grid = new Uint8Array(COLS * ROWS);
  for (const rings of polygons) {
    const crossings = new Map<number, number[]>();
    for (const ring of rings) {
      for (let i = 0; i < ring.length; i++) {
        const [[x1, y1], [x2, y2]] = [ring[i], ring[(i + 1) % ring.length]];
        const [low, high] = [Math.min(y1, y2), Math.max(y1, y2)];
        for (let row = Math.max(0, Math.ceil((low + 90) * PER_DEGREE - 0.5)); row < ROWS; row++) {
          const lat = (row + 0.5) / PER_DEGREE - 90;
          if (lat >= high) break;
          const at = x1 + ((lat - y1) / (y2 - y1)) * (x2 - x1);
          crossings.set(row, [...(crossings.get(row) ?? []), at]);
        }
      }
    }
    for (const [row, xs] of crossings) {
      xs.sort((a, b) => a - b);
      for (let i = 0; i + 1 < xs.length; i += 2) {
        const from = Math.max(0, Math.ceil((xs[i] + 180) * PER_DEGREE - 0.5));
        const to = Math.min(COLS, Math.ceil((xs[i + 1] + 180) * PER_DEGREE - 0.5));
        if (to > from) grid.fill(1, row * COLS + from, row * COLS + to);
      }
    }
  }
  for (let cell = COLS; cell < grid.length - COLS; cell++) {
    if (grid[cell] === 0 && (grid[cell - 1] === 1 || grid[cell + 1] === 1 || grid[cell - COLS] === 1 || grid[cell + COLS] === 1)) grid[cell] = 2;
  }
  return grid;
}

export const loadLandGrid = (): LandGrid => {
  const { land }: { land: number[][][] } = JSON.parse(readFileSync('public/data/land.json', 'utf8'));
  return drawLand(land.map((rings) => rings.map(decodeRing)));
};

const centre = (cell: number): Position => [((cell % COLS) + 0.5) / PER_DEGREE - 180, (Math.floor(cell / COLS) + 0.5) / PER_DEGREE - 90];
const cellOf = ([lon, lat]: Position) =>
  Math.max(0, Math.min(ROWS - 1, Math.floor((lat + 90) * PER_DEGREE))) * COLS + ((Math.floor((lon + 180) * PER_DEGREE) % COLS) + COLS) % COLS;

const mercator = (lat: number) => Math.asinh(Math.tan((lat * Math.PI) / 180));
const fromMercator = (y: number) => (Math.atan(Math.sinh(y)) * 180) / Math.PI;

/** The line as the map draws it, as closely spaced points. */
export function drawn(a: Position, b: Position): Position[] {
  const corners = greatCircle(a, b, DRAWN_STEP_DEG);
  const points = [a];
  for (let i = 1; i < corners.length; i++) {
    const [[x1, y1], [x, y2]] = [corners[i - 1], corners[i]];
    const x2 = x - x1 > 180 ? x - 360 : x - x1 < -180 ? x + 360 : x;
    const [m1, m2] = [mercator(y1), mercator(y2)];
    const n = Math.max(1, Math.ceil(distanceKm(corners[i - 1], corners[i]) / SAMPLE_KM));
    for (let k = 1; k <= n; k++) points.push([x1 + ((x2 - x1) * k) / n, fromMercator(m1 + ((m2 - m1) * k) / n)]);
  }
  return points;
}

export function seaRouter(grid: LandGrid) {
  const costPerKm = (cell: number) => (grid[cell] === 1 ? COST.land : grid[cell] === 2 ? COST.coast : COST.sea);
  const costOf = (a: Position, b: Position) => {
    const points = drawn(a, b);
    const step = distanceKm(a, b) / (points.length - 1);
    return points.reduce((sum, p, i) => (i > 0 ? sum + costPerKm(cellOf(p)) * step : 0), 0);
  };

  /** The cheapest way from cell to cell, by A*. */
  function way(from: Position, to: Position): Position[] {
    const [start, goal] = [cellOf(from), cellOf(to)];
    const cost = new Map([[start, 0]]);
    const longest = longestWay(distanceKm(from, to));
    const previous = new Map<number, number>();
    const done = new Set<number>();
    const queue = new Queue();
    queue.push(start, 0);
    for (let cell = queue.pop(); cell !== undefined && cell !== goal; cell = queue.pop()) {
      if (done.has(cell)) continue;
      done.add(cell);
      const [x, y] = [cell % COLS, Math.floor(cell / COLS)];
      const here = centre(cell);
      const north = 111.2 / PER_DEGREE;
      const east = north * Math.cos((here[1] * Math.PI) / 180);
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          if ((!dx && !dy) || y + dy < 0 || y + dy >= ROWS) continue;
          const next = (y + dy) * COLS + ((x + dx + COLS) % COLS);
          const total = cost.get(cell)! + Math.hypot(dx * east, dy * north) * costPerKm(next);
          if (total >= (cost.get(next) ?? Infinity)) continue;
          const left = distanceKm(centre(next), to);
          if (distanceKm(from, centre(next)) + left > longest) continue;
          cost.set(next, total);
          previous.set(next, cell);
          queue.push(next, total + left);
        }
      }
    }
    const path: Position[] = [];
    for (let cell = previous.get(goal); cell !== undefined && cell !== start; cell = previous.get(cell)) path.unshift(centre(cell));
    return path;
  }

  /** Points to add between two places; none if the line is clear, or if going round would be no better. */
  return function shapingBetween(a: Position, b: Position): Position[] {
    const line = drawn(a, b);
    const runUp = Math.ceil(RUN_UP_KM / SAMPLE_KM);
    // Each stretch of land on its own, so that no corner is left in the open sea between two of them.
    const stretches: [number, number][] = [];
    line.forEach((p, i) => {
      if (grid[cellOf(p)] !== 1) return;
      const last = stretches.at(-1);
      if (last && i - last[1] <= 2 * runUp) last[1] = i;
      else stretches.push([i, i]);
    });
    if (stretches.length === 0) return [];
    const all = [a, ...stretches.flatMap(([first, last]) => way(line[Math.max(0, first - runUp)], line[Math.min(line.length - 1, last + runUp)])), b];

    // Pull the string tight: the fewest corners that cost no more than the way found.
    const soFar = [0];
    for (let i = 1; i < all.length; i++) soFar.push(soFar[i - 1] + costOf(all[i - 1], all[i]));
    const kept: Position[] = [];
    for (let i = 0; i < all.length - 1; ) {
      let next = i + 1;
      for (let step = all.length; step >= 1; step = Math.floor(step / 2)) {
        while (next + step < all.length && costOf(all[i], all[next + step]) <= soFar[next + step] - soFar[i] + 0.01) next += step;
      }
      if (next < all.length - 1) kept.push(all[next]);
      i = next;
    }
    const corners = [a, ...kept, b];
    const cost = corners.reduce((sum, p, i) => (i > 0 ? sum + costOf(corners[i - 1], p) : 0), 0);
    return cost < costOf(a, b) ? kept : [];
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
        let child = 2 * i + 1;
        if (child + 1 < this.items.length && this.items[child + 1][1] < this.items[child][1]) child++;
        if (child >= this.items.length || this.items[child][1] >= this.items[i][1]) break;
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

const round = (x: number): number => Math.round(x * 1000) / 1000;

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const grid = loadLandGrid();
  const between = seaRouter(grid);
  const ids = process.argv.length > 2 ? process.argv.slice(2) : readdirSync('data/expeditions').map((f) => f.replace('.json', ''));
  for (const id of ids) {
    const file = `data/expeditions/${id}.json`;
    const data: Expedition = JSON.parse(readFileSync(file, 'utf8'));
    let [added, removed] = [0, 0];
    for (const leg of data.legs) {
      if (leg.mode !== 'sea') continue;
      const kept = leg.waypoints.filter((w) => w.basis !== 'shaping' || grid[cellOf([w.lon, w.lat])] !== 1);
      removed += leg.waypoints.length - kept.length;
      leg.waypoints = kept.flatMap((w, i): Waypoint[] => {
        const last = kept[i - 1];
        if (!last) return [w];
        const points = between([last.lon, last.lat], [w.lon, w.lat]).map(([lon, lat]): Waypoint => ({ lon: round(lon), lat: round(lat), basis: 'shaping' }));
        added += points.length;
        return [...points, w];
      });
    }
    if (added + removed === 0) continue;
    writeFileSync(file, `${JSON.stringify(data, null, 2)}\n`);
    console.log(`${id}: ${added} shaping points added, ${removed} on land removed`);
  }
}
