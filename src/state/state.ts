import { ERAS } from '../data/eras.ts';
import type { ExpeditionSummary } from '../data/types.ts';

export interface State {
  selected: string | undefined;
  query: string;
  eras: string[];
  regions: string[];
  modes: string[];
  flat: boolean;
}

export type Facet = 'eras' | 'regions' | 'modes';

export const EMPTY: State = { selected: undefined, query: '', eras: [], regions: [], modes: [], flat: false };

const PARAMS: Record<Facet, string> = { eras: 'era', regions: 'region', modes: 'mode' };
const FACETS = Object.keys(PARAMS) as Facet[];

/** Reads a shared link, dropping anything this version of the atlas does not know. */
export function fromUrl(search: string, index: ExpeditionSummary[]): State {
  const params = new URLSearchParams(search);
  const known: Record<Facet, Set<string>> = {
    eras: new Set(ERAS.map((e) => e.id)),
    regions: new Set(index.flatMap((e) => e.regions)),
    modes: new Set(index.flatMap((e) => e.modes)),
  };
  const state: State = {
    ...EMPTY,
    selected: index.find((e) => e.id === params.get('expedition'))?.id,
    query: params.get('q') ?? '',
    flat: params.get('map') === 'flat',
  };
  for (const facet of FACETS) state[facet] = (params.get(PARAMS[facet]) ?? '').split(',').filter((v) => known[facet].has(v));
  return state;
}

export function toUrl(state: State): string {
  const params = new URLSearchParams();
  if (state.selected) params.set('expedition', state.selected);
  if (state.query.trim()) params.set('q', state.query.trim());
  for (const facet of FACETS) if (state[facet].length > 0) params.set(PARAMS[facet], state[facet].join(','));
  if (state.flat) params.set('map', 'flat');
  // Commas are safe in a query string and keep shared links readable.
  return params.size > 0 ? `?${params.toString().replaceAll('%2C', ',')}` : '';
}

export const filterCount = (state: State): number => FACETS.reduce((n, facet) => n + state[facet].length, 0);

export const isFiltered = (state: State): boolean => filterCount(state) > 0 || state.query.trim() !== '';
