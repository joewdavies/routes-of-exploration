import './style.css';
import type { ExpeditionSummary, Routes } from './data/types.ts';
import { AtlasMap, type LandFile } from './map/atlas-map.ts';

async function load<T>(name: string): Promise<T> {
  const response = await fetch(`${import.meta.env.BASE_URL}data/${name}.json`);
  if (!response.ok) throw new Error(`Could not load ${name}: HTTP ${response.status}`);
  return response.json();
}

const byId = (id: string) => document.getElementById(id)!;

const [land, routes, index] = await Promise.all([load<LandFile>('land'), load<Routes>('routes'), load<ExpeditionSummary[]>('index')]);
const atlas = new AtlasMap(byId('map'), land, routes);

atlas.onPick = (hits) => {
  const [first] = hits;
  atlas.setStatuses((e) => (first === undefined ? 'normal' : e === first ? 'selected' : 'faded'));
  byId('status').textContent = hits.map((e) => index[e].name).join(' / ');
};
atlas.onProjection = (projection) => {
  byId('projection').textContent = projection === 'globe' ? 'Flat map' : 'Globe';
};
byId('projection').addEventListener('click', () => atlas.setProjection(atlas.projection === 'globe' ? 'mercator' : 'globe'));

// Lets the browser tests move the camera; not part of the app.
if (import.meta.env.MODE !== 'production' || location.hash === '#test') Object.assign(window, { atlas });
