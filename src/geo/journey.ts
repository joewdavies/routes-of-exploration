import type { Position } from 'geojson';
import { angle, greatCircle, toVec } from './sphere.ts';

export interface JourneyPoint {
  lon: number;
  lat: number;
  stop?: boolean | undefined;
}

export interface Moment {
  head: Position;
  /** How much of each leg has been travelled, in radians. */
  travelled: number[];
  /** Position in `stops` of the last stop reached. */
  stop: number;
}

export interface Journey {
  /** `at` is the moment the stop is reached, on the same scale as `t`. */
  stops: { leg: number; index: number; at: number }[];
  /** `t` runs from 0 (departure) to 1 (end). */
  moment: (t: number) => Moment;
}

/** Pause before a leg that starts somewhere else, as a share of the whole distance: the arrival needs its own moment. */
const PAUSE = 0.04;
/** Share for all pauses together, so that a record with many gaps does not mostly stand still. */
const ALL_PAUSES = 0.25;

/**
 * Lays an expedition's legs end to end by distance, so it can be played back at an even pace.
 * Parties that split up are followed one after the other.
 */
export function buildJourney(legs: JourneyPoint[][]): Journey {
  const segments: { leg: number; from: Position; to: Position; start: number; length: number }[] = [];
  const stops: { leg: number; index: number; at: number }[] = [];
  const length = (points: JourneyPoint[]) => points.slice(1).reduce((sum, p, i) => sum + angle(vec(points[i]), vec(p)), 0);
  const separate = (leg: number) => {
    const [last, first] = [legs[leg - 1]?.at(-1), legs[leg][0]];
    return last !== undefined && (last.lon !== first.lon || last.lat !== first.lat);
  };
  const gaps = legs.filter((_, leg) => separate(leg)).length;
  const pause = Math.min(PAUSE, ALL_PAUSES / Math.max(1, gaps)) * legs.reduce((sum, points) => sum + length(points), 0);
  let total = 0;
  legs.forEach((points, leg) => {
    if (separate(leg)) total += pause;
    points.forEach((p, index) => {
      if (index > 0) {
        const [from, to]: Position[] = [[points[index - 1].lon, points[index - 1].lat], [p.lon, p.lat]];
        const distance = angle(toVec(from), toVec(to));
        segments.push({ leg, from, to, start: total, length: distance });
        total += distance;
      }
      if (p.stop) stops.push({ leg, index, at: total });
    });
  });
  for (const s of stops) s.at /= total;
  return {
    stops,
    moment(t) {
      const distance = Math.max(0, Math.min(1, t)) * total;
      const travelled = legs.map(() => 0);
      let head: Position = [legs[0][0].lon, legs[0][0].lat];
      for (const s of segments) {
        if (s.start > distance) break;
        const done = Math.min(s.length, distance - s.start);
        travelled[s.leg] += done;
        if (s.length > 0) head = done === s.length ? s.to : along(s.from, s.to, done / s.length);
      }
      return { head, travelled, stop: stops.findLastIndex((s) => s.at <= t + 1e-9) };
    },
  };
}

const vec = ({ lon, lat }: JourneyPoint) => toVec([lon, lat]);

function along(from: Position, to: Position, t: number): Position {
  // A hundred steps is finer than a pixel at the zooms used for playback.
  const path = greatCircle(from, to, (angle(toVec(from), toVec(to)) * 180) / Math.PI / 100);
  return path[Math.round(t * (path.length - 1))];
}
