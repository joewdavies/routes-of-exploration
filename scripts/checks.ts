import type { Position } from 'geojson';
import { distanceKm, greatCircle } from '../src/geo/sphere.ts';
import { expeditionSchema, type Expedition, type Leg } from './schema.ts';

/** Generous sustained averages; anything faster is almost certainly a data error. */
const MAX_KM_PER_DAY: Record<Leg['mode'], number> = { sea: 550, land: 120, ice: 110, river: 200, air: 5000 };
const MAX_JUMP_KM: Record<Leg['mode'], number> = { sea: 3000, land: 1000, ice: 600, river: 600, air: 6000 };
/** A stretch whose track is unknown is joined end to end, dashed or dotted, rather than given invented midpoints. */
const MAX_UNRECORDED_LAND_JUMP_KM = 2500;
const MAX_UNRECORDED_SEA_JUMP_KM = { documented: MAX_JUMP_KM.sea, approximate: 5000, conjectural: 15000 };
/** Coastline and logged positions are both imprecise, so a leg may clip this much land in one go. */
const LAND_TOLERANCE_KM = 80;
/** A leg that our own shaping makes this much longer than its sourced points do cannot claim to be documented. */
const MAX_SHAPING_DETOUR = 0.3;
/** Shaping rounds a coast, so land or one neighbour is always near. Otherwise it is inventing a course across open sea,
 *  which only a conjectural leg may do, and then only along the shortest way. */
const MAX_SHAPING_KM = 600;
const MAX_OPEN_SEA_BEND = 1.1;
const COAST_DEGREES = [0.05, 0.1, 0.2, 0.4, 0.8, 1.2, 1.6];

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
  if (!data.legs.some((l) => l.waypoints.some((w) => w.stop))) warnings.push('no stops, so the map does not know where to look');
  if (new Set(data.legs.map((l) => l.id)).size !== data.legs.length) errors.push('duplicate leg id');

  let lastEnd: Position | undefined;
  for (const leg of data.legs) {
    const at = (i: number) => `leg ${leg.id} [${i}] ${leg.waypoints[i].place ?? ''}`.trimEnd();
    const detour = lengthKm(leg.waypoints) / lengthKm(leg.waypoints.filter((w) => w.basis !== 'shaping')) - 1;
    if (leg.certainty === 'documented' && detour > MAX_SHAPING_DETOUR) {
      errors.push(`leg ${leg.id}: documented, but shaping points make it ${Math.round(detour * 100)}% longer`);
    }
    if (!sources.has(leg.source)) errors.push(`leg ${leg.id}: unknown source "${leg.source}"`);
    const start: Position = [leg.waypoints[0].lon, leg.waypoints[0].lat];
    if (lastEnd && distanceKm(lastEnd, start) > 50) warnings.push(`leg ${leg.id}: starts ${distanceKm(lastEnd, start).toFixed(0)} km from the previous leg's end`);

    // Per leg, because parties of one expedition can travel at the same time.
    let lastDate: { days: number; text: string } | undefined;
    let dated: { i: number; days: number } | undefined;
    let sinceDated = 0;
    let gainedDay = false;
    let landKm = 0;
    let worstLandKm = 0;
    leg.waypoints.forEach((w, i) => {
      const here: Position = [w.lon, w.lat];
      for (const id of [w.source, w.coordSource]) if (id && !sources.has(id)) errors.push(`${at(i)}: unknown source "${id}"`);
      if (w.basis === 'gazetteer' && !(w.place && w.coordSource)) errors.push(`${at(i)}: gazetteer points need place and coordSource`);
      if (w.basis === 'derived' && !w.note) errors.push(`${at(i)}: derived points need a note`);
      if (w.basis === 'river' && leg.mode !== 'river') errors.push(`${at(i)}: river points belong in river legs`);
      if ((w.basis === 'shaping' || w.basis === 'river') && (w.stop || w.place || w.date)) errors.push(`${at(i)}: shaping points carry no stop, place or date`);
      if ((w.basis === 'logged' || w.basis === 'chart') && !w.ref) errors.push(`${at(i)}: ${w.basis} points need a ref`);

      if (w.basis === 'shaping') {
        const neighbours = [leg.waypoints[i - 1], leg.waypoints[i + 1]].filter(Boolean).map((n): Position => [n.lon, n.lat]);
        const [before = 0, after = 0] = neighbours.map((n) => distanceKm(here, n));
        const near = neighbours.length > 1 ? Math.min(before, after) : before;
        const straight = neighbours.length > 1 && before + after < MAX_OPEN_SEA_BEND * distanceKm(neighbours[0], neighbours[1]);
        if (near > MAX_SHAPING_KM && !nearCoast(here, isLand) && !(leg.certainty === 'conjectural' && straight)) errors.push(`${at(i)}: shaping point ${near.toFixed(0)} km from its nearest neighbour`);
      }
      if (i > 0) {
        const previous = leg.waypoints[i - 1];
        const from: Position = [previous.lon, previous.lat];
        const km = distanceKm(from, here);
        sinceDated += km;
        if (km > maxJump(leg)) errors.push(`${at(i)}: ${km.toFixed(0)} km jump`);
        // Sailing east across 180 degrees, a ship that corrects its calendar repeats a day.
        if (w.lon - previous.lon < -180) gainedDay = true;
        if (leg.mode === 'sea') {
          const path = greatCircle(from, here, 0.1).slice(1);
          // Counted across segments, or a densely logged route could cross a continent unnoticed.
          for (const p of path) {
            landKm = isLand(p) ? landKm + km / path.length : 0;
            worstLandKm = Math.max(worstLandKm, landKm);
          }
        }
      }
      if (w.date) {
        const { first, last, exact } = dateRange(w.date);
        if (lastDate && last < lastDate.days - (gainedDay ? 1 : 0)) errors.push(`${at(i)}: ${w.date} is before ${lastDate.text}`);
        if (!lastDate || gainedDay || first > lastDate.days) lastDate = { days: first, text: w.date };
        gainedDay = false;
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
    if (worstLandKm > LAND_TOLERANCE_KM) errors.push(`leg ${leg.id}: sea leg crosses about ${worstLandKm.toFixed(0)} km of land`);
    const end = leg.waypoints.at(-1)!;
    lastEnd = [end.lon, end.lat];
  }
  return { data, errors, warnings };
}

const lengthKm = (points: { lon: number; lat: number }[]): number =>
  points.reduce((km, p, i) => (i > 0 ? km + distanceKm([points[i - 1].lon, points[i - 1].lat], [p.lon, p.lat]) : 0), 0);

function maxJump({ mode, certainty }: Leg): number {
  if (mode === 'sea') return MAX_UNRECORDED_SEA_JUMP_KM[certainty];
  return mode === 'land' && certainty === 'conjectural' ? MAX_UNRECORDED_LAND_JUMP_KM : MAX_JUMP_KM[mode];
}

function nearCoast([lon, lat]: Position, isLand: (p: Position) => boolean): boolean {
  const stretch = 1 / Math.max(0.1, Math.cos((lat * Math.PI) / 180));
  return COAST_DEGREES.some((r) =>
    Array.from({ length: 16 }, (_, i) => (i * Math.PI) / 8).some((a) => isLand([lon + r * stretch * Math.cos(a), lat + r * Math.sin(a)])),
  );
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
