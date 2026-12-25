import type { FeatureCollection, MultiLineString, Position } from 'geojson';

/** MapLibre's sources end here; on the globe, anything closer to a pole is drawn by the polar layer. */
export const MERCATOR_LIMIT = 85.051129;

/** The full record, loaded when an expedition is opened. */
export type { Expedition, Waypoint } from '../../scripts/schema.ts';

export type Certainty = 'documented' | 'approximate' | 'conjectural';
export type Mode = 'sea' | 'land' | 'ice' | 'river' | 'air';

export interface LegProperties {
  /** Position of the expedition in the index. */
  expedition: number;
  leader: string;
  certainty: Certainty;
  mode: Mode;
  startYear: number;
  /** Indices of the lines that lie beyond MERCATOR_LIMIT. */
  beyond: number[];
}

/** One feature per leg, with a numeric id. Lines are ordered along the route and share end points. */
export type Routes = FeatureCollection<MultiLineString, LegProperties>;

export interface ExpeditionSummary {
  id: string;
  name: string;
  leader: string;
  people: string[];
  ships: string[];
  startYear: number;
  endYear: number;
  regions: string[];
  modes: Mode[];
  /** Empty until they have loaded: only the search needs them, and they outweigh the rest. */
  places: string[];
  /** Where most of its stops are: the side to look at when the route is too long to see at once. */
  focus: Position;
}
