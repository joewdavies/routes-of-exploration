import type { FeatureCollection, MultiLineString } from 'geojson';

/** MapLibre's Mercator sources end here; anything closer to a pole is drawn by the polar layer. */
export const MERCATOR_LIMIT = 85.051129;

export type Certainty = 'documented' | 'approximate' | 'conjectural';
export type Mode = 'sea' | 'land' | 'ice' | 'river' | 'air';

export interface LegProperties {
  /** Position of the expedition in the index. */
  expedition: number;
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
  places: string[];
}
