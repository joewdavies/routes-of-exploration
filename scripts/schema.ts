import { z } from 'zod';

export const MODES = ['sea', 'land', 'ice', 'river', 'air'] as const;
export const CERTAINTIES = ['documented', 'approximate', 'conjectural'] as const;
export const REGIONS = [
  'arctic', 'antarctic', 'north-america', 'south-america', 'africa', 'europe',
  'asia', 'oceania', 'atlantic', 'pacific', 'indian-ocean',
] as const;

/**
 * How a waypoint got its coordinates:
 * - logged: latitude and longitude printed in the source
 * - gazetteer: the source names the place; coordinates come from `coordSource`
 * - chart: read off a published chart or track map
 * - derived: computed from the source (e.g. logged latitude on a stated meridian); explain in `note`
 * - river: follows the mapped course of a river the source says they travelled; the modern course, from Natural Earth
 * - shaping: only keeps the line in open water; no evidence the expedition was exactly there
 */
export const BASES = ['logged', 'gazetteer', 'chart', 'derived', 'river', 'shaping'] as const;

const slug = z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/);
/** YYYY, YYYY-MM or YYYY-MM-DD; a leading minus marks BCE. */
const date = z
  .string()
  .regex(/^-?\d{4}(-(0[1-9]|1[0-2])(-(0[1-9]|[12]\d|3[01]))?)?$/)
  .refine((text) => {
    const [, year, month, day] = text.match(/^(-?\d+)-(\d\d)-(\d\d)$/) ?? [];
    if (!day) return true;
    // Every fourth year is a leap year, as in the Julian calendar older sources use.
    const february = Number(year) % 4 === 0 ? 29 : 28;
    return Number(day) <= [31, february, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][Number(month) - 1];
  }, 'no such day');

const waypoint = z.strictObject({
  lon: z.number().min(-180).max(180),
  lat: z.number().min(-90).max(90),
  basis: z.enum(BASES),
  date: date.optional(),
  place: z.string().min(1).optional(),
  note: z.string().min(1).optional(),
  /** Key stop: labelled on the map and listed in the story. */
  stop: z.boolean().optional(),
  /** Page, chapter or journal date inside the source. */
  ref: z.string().min(1).optional(),
  /** Overrides the leg's source for this point. */
  source: slug.optional(),
  /** Source of the coordinates when the main source only names the place. */
  coordSource: slug.optional(),
});

const leg = z.strictObject({
  id: slug,
  mode: z.enum(MODES),
  certainty: z.enum(CERTAINTIES),
  source: slug,
  /** Heading for the stops of one party, where an expedition split up. */
  party: z.string().min(1).optional(),
  waypoints: z.array(waypoint).min(2),
});

const source = z.strictObject({
  id: slug,
  title: z.string().min(1),
  author: z.string().min(1).optional(),
  year: z.number().int().optional(),
  url: z.url(),
  licence: z.string().min(1),
});

/** A photograph, or a picture made by someone on the voyage or in its time; it is public/photos/<id>.webp. */
const photo = z.strictObject({
  /** Left out for a photograph. */
  kind: z.enum(['painting', 'drawing', 'engraving']).optional(),
  caption: z.string().min(1),
  /** The photographer or artist, or where the picture was published. */
  by: z.string().min(1),
  licence: z.string().min(1),
  url: z.url(),
  width: z.number().int(),
  height: z.number().int(),
  /** What a shallow strip shows: 0 is the top of the picture, 100 the bottom. */
  focus: z.number().min(0).max(100),
});

export const expeditionSchema = z.strictObject({
  id: slug,
  name: z.string().min(1),
  leader: z.string().min(1),
  people: z.array(z.strictObject({ name: z.string().min(1), role: z.string().min(1) })),
  ships: z.array(z.string().min(1)),
  startYear: z.number().int(),
  endYear: z.number().int(),
  regions: z.array(z.enum(REGIONS)).min(1),
  summary: z.string().min(80).max(900),
  outcome: z.string().min(20).max(400),
  photo: photo.optional(),
  sources: z.array(source).min(1),
  legs: z.array(leg).min(1),
});

export type Expedition = z.infer<typeof expeditionSchema>;
export type Leg = Expedition['legs'][number];
export type Waypoint = Leg['waypoints'][number];
