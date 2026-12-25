import type { Position } from 'geojson';
import { angle, greatCircle, toVec } from './sphere.ts';

export interface JourneyPoint {
  lon: number;
  lat: number;
  stop?: boolean | undefined;
}

export interface Moment {
  /** Where the travellers are; left out while the view crosses a gap, where the sources say nothing of a journey. */
  head: Position | undefined;
  /** What to look at: the travellers, or the way to where the record goes on. */
  view: Position;
  /** How much of each leg has been travelled, in radians. */
  travelled: number[];
  /** Position in `stops` of the last stop reached. */
  stop: number;
}

export interface Journey {
  /** How long it plays at normal speed. */
  seconds: number;
  /** `at` is the second at which the stop is reached. */
  stops: { leg: number; index: number; at: number }[];
  moment: (second: number) => Moment;
}

const SECONDS_PER_STOP = 1.6;
const [MIN_SECONDS, MAX_SECONDS] = [10, 28];
/** An arrival needs its own moment before the view leaves for a leg that starts somewhere else. */
const ARRIVAL = 0.5;

/** The view on its way from one place to another, from `t` = 0 to 1. Straight on the map: over a pole the globe would spin round. */
export function glide(from: Position, to: Position, t: number): Position {
  const eased = t * t * (3 - 2 * t);
  return [from[0] + turn(from, to) * eased, from[1] + (to[1] - from[1]) * eased];
}

/** Longer for a longer way, but never long enough to be a wait. */
export const glideSeconds = (from: Position, to: Position): number =>
  Math.min(3, 0.4 + Math.max(Math.abs(turn(from, to)), Math.abs(to[1] - from[1])) / 30);

/** Degrees of longitude, the short way round. */
const turn = (from: Position, to: Position) => ((((to[0] - from[0]) % 360) + 540) % 360) - 180;

/**
 * Lays an expedition's legs end to end, so it can be played back at an even pace.
 * Parties that split up are followed one after the other.
 */
export function buildJourney(legs: JourneyPoint[][]): Journey {
  const lines = legs.map((points) => points.map((p): Position => [p.lon, p.lat]));
  const distance = (from: Position, to: Position) => angle(toVec(from), toVec(to));
  const whole = lines.reduce((sum, line) => sum + line.slice(1).reduce((s, p, i) => s + distance(line[i], p), 0), 0);
  const count = legs.flat().filter((p) => p.stop).length;
  const pace = whole / Math.max(MIN_SECONDS, Math.min(MAX_SECONDS, count * SECONDS_PER_STOP));

  const segments: { leg: number; from: Position; to: Position; start: number; seconds: number }[] = [];
  const gaps: { from: Position; to: Position; start: number; end: number }[] = [];
  const stops: Journey['stops'] = [];
  let clock = 0;
  lines.forEach((line, leg) => {
    const last = lines[leg - 1]?.at(-1);
    if (last && (last[0] !== line[0][0] || last[1] !== line[0][1])) {
      const start = clock + ARRIVAL;
      clock = start + glideSeconds(last, line[0]);
      gaps.push({ from: last, to: line[0], start, end: clock });
    }
    line.forEach((to, index) => {
      if (index > 0) {
        const from = line[index - 1];
        const seconds = distance(from, to) / pace;
        segments.push({ leg, from, to, start: clock, seconds });
        clock += seconds;
      }
      if (legs[leg][index].stop) stops.push({ leg, index, at: clock });
    });
  });

  return {
    seconds: clock,
    stops,
    moment(second) {
      const travelled = legs.map(() => 0);
      let place = lines[0][0];
      for (const s of segments) {
        if (s.start > second) break;
        const done = Math.min(s.seconds, second - s.start);
        travelled[s.leg] += done * pace;
        if (s.seconds > 0) place = done === s.seconds ? s.to : along(s.from, s.to, done / s.seconds);
      }
      const gap = gaps.find((g) => second > g.start && second < g.end);
      return {
        head: gap ? undefined : place,
        view: gap ? glide(gap.from, gap.to, (second - gap.start) / (gap.end - gap.start)) : place,
        travelled,
        stop: stops.findLastIndex((s) => s.at <= second + 1e-9),
      };
    },
  };
}

function along(from: Position, to: Position, t: number): Position {
  const path = greatCircle(from, to, (angle(toVec(from), toVec(to)) * 180) / Math.PI / 100);
  // Straight between the steps, which would show as jerks once the user has zoomed in.
  const step = t * (path.length - 1);
  const i = Math.min(Math.floor(step), path.length - 2);
  const [a, b] = [path[i], path[i + 1]];
  return [a[0] + turn(a, b) * (step - i), a[1] + (b[1] - a[1]) * (step - i)];
}
