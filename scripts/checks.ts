import type { Position } from 'geojson';
import { distanceKm, greatCircle } from '../src/geo/sphere.ts';
import { expeditionSchema, type Expedition, type Leg } from './schema.ts';

/** Generous sustained averages; anything faster is almost certainly a data error. */
const MAX_KM_PER_DAY: Record<Leg['mode'], number> = { sea: 550, land: 120, ice: 110, river: 200, air: 5000 };
const MAX_JUMP_KM: Record<Leg['mode'], number> = { sea: 3000, land: 1000, ice: 600, river: 600, air: 6000 };
/** Coastline and logged positions are both imprecise, so a leg may clip this much land. */
const LAND_TOLERANCE_KM = 60;

export interface Report {
  errors: string[];
  warnings: string[];
}

export function checkExpedition(raw: unknown, isLand: (p: Position) => boolean): Report & { data?: Expedition } {
  const parsed = expeditionSchema.safeParse(raw);
  if (!parsed.success) {
    return { errors: parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`), warnings: [] };
  }
  const data = parsed.data;
  const errors: string[] = [];
  const warnings: string[] = [];
  const sources = new Set(data.sources.map((s) => s.id));

  if (data.endYear < data.startYear) errors.push('endYear is before startYear');
  if (new Set(data.legs.map((l) => l.id)).size !== data.legs.length) errors.push('duplicate leg id');

  let lastDate: { days: number; text: string } | undefined;
  let lastEnd: Position | undefined;
  for (const leg of data.legs) {
    const at = (i: number) => `leg ${leg.id} [${i}] ${leg.waypoints[i]!.place ?? ''}`.trimEnd();
    if (!sources.has(leg.source)) errors.push(`leg ${leg.id}: unknown source "${leg.source}"`);
    const start: Position = [leg.waypoints[0]!.lon, leg.waypoints[0]!.lat];
    if (lastEnd && distanceKm(lastEnd, start) > 50) warnings.push(`leg ${leg.id}: starts ${distanceKm(lastEnd, start).toFixed(0)} km from the previous leg's end`);

    let dated: { i: number; days: number } | undefined;
    let sinceDated = 0;
    leg.waypoints.forEach((w, i) => {
      const here: Position = [w.lon, w.lat];
      for (const id of [w.source, w.coordSource]) if (id && !sources.has(id)) errors.push(`${at(i)}: unknown source "${id}"`);
      if (w.basis === 'gazetteer' && !(w.place && w.coordSource)) errors.push(`${at(i)}: gazetteer points need place and coordSource`);
      if (w.basis === 'derived' && !w.note) errors.push(`${at(i)}: derived points need a note`);
      if (w.basis === 'shaping' && (w.stop || w.place || w.date)) errors.push(`${at(i)}: shaping points carry no stop, place or date`);
      if ((w.basis === 'logged' || w.basis === 'chart') && !w.ref) errors.push(`${at(i)}: ${w.basis} points need a ref`);

      if (i > 0) {
        const previous = leg.waypoints[i - 1]!;
        const from: Position = [previous.lon, previous.lat];
        const km = distanceKm(from, here);
        sinceDated += km;
        if (km > MAX_JUMP_KM[leg.mode]) errors.push(`${at(i)}: ${km.toFixed(0)} km jump`);
        if (leg.mode === 'sea') {
          const path = greatCircle(from, here, 0.1);
          const landKm = (path.filter(isLand).length / path.length) * km;
          if (landKm > LAND_TOLERANCE_KM) errors.push(`${at(i)}: sea leg crosses about ${landKm.toFixed(0)} km of land`);
        }
      }
      if (w.date) {
        const { first, last, exact } = dateRange(w.date);
        if (lastDate && last < lastDate.days) errors.push(`${at(i)}: ${w.date} is before ${lastDate.text}`);
        lastDate = { days: first, text: w.date };
        const year = Number(w.date.match(/^-?\d+/)![0]);
        if (year < data.startYear || year > data.endYear) errors.push(`${at(i)}: ${w.date} is outside ${data.startYear}-${data.endYear}`);
        if (exact) {
          if (dated) {
            const speed = sinceDated / Math.max(1, first - dated.days);
            if (speed > MAX_KM_PER_DAY[leg.mode]) errors.push(`${at(i)}: ${speed.toFixed(0)} km/day since [${dated.i}]`);
          }
          dated = { i, days: first };
          sinceDated = 0;
        }
      }
    });
    const end = leg.waypoints.at(-1)!;
    lastEnd = [end.lon, end.lat];
  }
  return { data, errors, warnings };
}

function dateRange(text: string): { first: number; last: number; exact: boolean } {
  const [, year, month, day] = text.match(/^(-?\d{4})(?:-(\d\d))?(?:-(\d\d))?$/)!;
  const days = (y: number, m: number, d: number) => {
    const t = new Date(0);
    t.setUTCFullYear(y, m, d);
    return t.getTime() / 86_400_000;
  };
  const y = Number(year);
  if (day) return { first: days(y, Number(month) - 1, Number(day)), last: days(y, Number(month) - 1, Number(day)), exact: true };
  if (month) return { first: days(y, Number(month) - 1, 1), last: days(y, Number(month), 0), exact: false };
  return { first: days(y, 0, 1), last: days(y, 11, 31), exact: false };
}
