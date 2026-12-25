import type { ExpressionSpecification, GeoJSONSource, Map as MapLibreMap, SymbolLayerSpecification } from 'maplibre-gl';
import type { FeatureCollection, Point, Position } from 'geojson';
import type { Place, PlaceKind } from '../data/places.ts';
import type { MapStop } from './stop-labels.ts';
import { COLOR, FONT } from './style.ts';

/** `main` has names in the language of the page; `towns` adds the smaller towns, needed only close up. */
export type PlaceSet = 'main' | 'towns';
const FROM_ZOOM: Record<PlaceSet, number> = { main: 0, towns: 5 };
const SETS = Object.keys(FROM_ZOOM) as PlaceSet[];

const ID = 'places';
const STOPS = 'places-stops';
const EMPTY: FeatureCollection = { type: 'FeatureCollection', features: [] };

const byKind = <T>(values: Record<PlaceKind, T>) =>
  ['match', ['get', 'kind'], 'country', values.country, 'sea', values.sea, 'land', values.land, values.town] as unknown as ExpressionSpecification;

/**
 * Today's names of countries, seas, islands and towns, quieter than anything about the routes: they give way to the
 * names of explorers and stops. Nothing is loaded until it is needed.
 */
export class PlaceNames {
  private on = false;
  private readonly loaded: Partial<Record<PlaceSet, Place[]>> = {};
  private readonly loading = new Set<PlaceSet>();
  private stops: MapStop[] = [];
  private toMap: (p: Position) => [number, number] = (p) => [p[0], p[1]];

  constructor(
    private readonly map: MapLibreMap,
    private readonly load: (set: PlaceSet) => Promise<Place[]>,
  ) {
    map.on('zoom', () => void this.fetch());
  }

  /** Needed again whenever the style has been loaded afresh. */
  add(): void {
    // After a lost WebGL context MapLibre brings back these itself.
    if (!this.map.getSource(STOPS)) {
      for (const id of [...SETS.map(sourceOf), STOPS]) this.map.addSource(id, { type: 'geojson', data: EMPTY });
      for (const set of [...SETS].reverse()) this.map.addLayer(layer(set));
      this.map.addLayer(room);
    }
    this.refresh();
  }

  show(on: boolean): void {
    if (on === this.on) return;
    this.on = on;
    this.refresh();
    void this.fetch();
  }

  /** `prefix` is that of the layers of the present map. */
  setProjection(prefix: string, toMap: (p: Position) => [number, number]): void {
    this.toMap = toMap;
    // Under the names of explorers, which are placed first and so win.
    for (const set of [...SETS].reverse()) this.map.moveLayer(sourceOf(set), `${prefix}names`);
    this.map.moveLayer(STOPS);
    this.refresh();
  }

  setStops(stops: MapStop[]): void {
    this.stops = stops;
    this.refreshStops();
  }

  private async fetch(): Promise<void> {
    if (!this.on) return;
    for (const set of SETS) {
      if (this.loaded[set] || this.loading.has(set) || this.map.getZoom() < FROM_ZOOM[set]) continue;
      this.loading.add(set);
      try {
        this.loaded[set] = await this.load(set);
        this.refresh();
      } catch {
        // Only background: the next zoom tries again.
      } finally {
        this.loading.delete(set);
      }
    }
  }

  private refresh(): void {
    for (const set of SETS) {
      const places = (this.on && this.loaded[set]) || [];
      this.source(sourceOf(set))?.setData({
        type: 'FeatureCollection',
        features: places.map(({ at, ...properties }) => ({ type: 'Feature', properties, geometry: this.pointAt(at) })),
      });
    }
    this.refreshStops();
  }

  private refreshStops(): void {
    this.source(STOPS)?.setData({
      type: 'FeatureCollection',
      features: (this.on ? this.stops : []).map(({ lon, lat, place, date }) => ({ type: 'Feature', properties: { name: `${place}\n${date}` }, geometry: this.pointAt([lon, lat]) })),
    });
  }

  private pointAt(p: Position): Point {
    return { type: 'Point', coordinates: this.toMap(p) };
  }

  private source(id: string): GeoJSONSource | undefined {
    return this.map.getSource(id);
  }
}

const sourceOf = (set: PlaceSet) => `${ID}-${set}`;

const text = { 'text-font': FONT, 'text-field': ['get', 'name'] as ExpressionSpecification, 'text-justify': 'auto' as const };

/** Beside a dot, in the order that placeLabels tries for the names of stops. Distances are in ems. */
const beside = (gap: number) => ['literal', ['left', [gap, 0], 'right', [-gap, 0], 'top', [0, gap], 'bottom', [0, -gap]]];

const layer = (set: PlaceSet): SymbolLayerSpecification => ({
  id: sourceOf(set),
  type: 'symbol',
  source: sourceOf(set),
  minzoom: FROM_ZOOM[set],
  filter: ['<=', ['get', 'zoom'], ['zoom']],
  layout: {
    ...text,
    'text-size': byKind({ country: 14, sea: 13, land: 12.5, town: 12.5 }),
    'text-letter-spacing': byKind({ country: 0.06, sea: 0.06, land: 0, town: 0 }),
    'text-max-width': 8,
    'text-variable-anchor-offset': ['case', ['==', ['get', 'kind'], 'town'], beside(0.5), ['literal', ['center', [0, 0]]]] as unknown as ExpressionSpecification,
    'icon-image': ['case', ['==', ['get', 'kind'], 'town'], 'town', ''],
    'symbol-sort-key': ['get', 'zoom'],
    'text-padding': 4,
  },
  paint: {
    'text-color': byKind({ country: '#b9d3d4', sea: '#7fb0ba', land: '#a3c4b4', town: '#a9c3c6' }),
    'text-halo-color': COLOR.sea,
    'text-halo-width': 1.2,
  },
});

/** Invisible copies of the names of stops, which are HTML, so that names of places keep clear of them. */
const room: SymbolLayerSpecification = {
  id: STOPS,
  type: 'symbol',
  source: STOPS,
  layout: { ...text, 'text-size': 14, 'text-variable-anchor-offset': beside(0.7) as unknown as ExpressionSpecification, 'text-max-width': 10, 'icon-image': 'arrow', 'text-optional': true },
  paint: { 'text-opacity': 0, 'icon-opacity': 0 },
};

/** A small dot, like the ones on any map. */
export function drawTown(): ImageData {
  const size = 10;
  const c = Object.assign(document.createElement('canvas'), { width: size, height: size }).getContext('2d')!;
  c.fillStyle = '#a9c3c6';
  c.beginPath();
  c.arc(size / 2, size / 2, 3.5, 0, 2 * Math.PI);
  c.fill();
  return c.getImageData(0, 0, size, size);
}
