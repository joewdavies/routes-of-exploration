import { Map as MapLibreMap, Marker, setWorkerUrl, type LineLayerSpecification, type StyleSpecification } from 'maplibre-gl';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import 'maplibre-gl/dist/maplibre-gl.css';
import type { Feature, FeatureCollection, MultiLineString, Polygon } from 'geojson';
import type { Routes } from '../data/types.ts';
import { pickOnGlobe, type Pickable } from '../geo/pick.ts';
import { coastline, decodeRing } from '../geo/rings.ts';
import { toVec } from '../geo/sphere.ts';
import { GlobeRoutes } from './globe-routes.ts';
import { byStatus, CASING_COLOR, CASING_WIDTH, colorExpression, dashExpression, OPACITY, WIDTH, type Status } from './route-style.ts';

setWorkerUrl(workerUrl);

export interface LandFile {
  land: number[][][];
  iceShelves: number[][][];
}
export type Projection = 'globe' | 'mercator';

/** Half the 44px minimum touch target. */
const HIT_RADIUS = 22;
/** MapLibre's globe starts turning into flat Mercator at zoom 11; the routes need nothing closer than this. */
const MAX_ZOOM = 9;

const only = (values: Partial<Record<Status, number>>) => byStatus({ normal: 0, selected: 0, faded: 0, hidden: 0, ...values });

export class AtlasMap {
  readonly map: MapLibreMap;
  /** Routes under a tap, nearest first, as expedition indices. Empty when the tap hit nothing. */
  onPick: (expeditions: number[]) => void = () => {};
  onProjection: (projection: Projection) => void = () => {};
  private readonly statuses = new Map<number, Status>();
  private readonly globeRoutes: GlobeRoutes;
  private readonly pickables: Pickable[];
  private poleMarkers: Marker[] = [];

  constructor(
    container: HTMLElement,
    land: LandFile,
    private readonly routes: Routes,
  ) {
    this.pickables = routes.features.map((f) => ({ id: Number(f.id), lines: f.geometry.coordinates.map((line) => line.map(toVec)) }));
    this.globeRoutes = new GlobeRoutes(routes, (leg) => this.statusOf(leg));
    this.map = new MapLibreMap({
      container,
      style: buildStyle(land, routes),
      center: [0, 20],
      zoom: 1.5,
      maxZoom: MAX_ZOOM,
      maxPitch: 0,
      attributionControl: false,
    });
    this.map.on('load', () => {
      this.map.addLayer(this.globeRoutes.layer('globe-routes', false), 'selected-casing');
      this.map.addLayer(this.globeRoutes.layer('globe-selected', true));
      this.applyStatuses();
    });
    this.map.on('click', (e) => this.onPick(this.pick(e.point.x, e.point.y)));
  }

  get projection(): Projection {
    return this.map.getProjection()?.type === 'mercator' ? 'mercator' : 'globe';
  }

  setProjection(projection: Projection): void {
    this.map.setProjection({ type: projection });
    // On the globe GlobeRoutes draws these; see there for why.
    const visibility = projection === 'mercator' ? 'visible' : 'none';
    for (const id of ['routes-broken', 'selected-broken']) this.map.setLayoutProperty(id, 'visibility', visibility);
    this.updatePoleMarkers();
    this.onProjection(projection);
  }

  /** Status per expedition index; unlisted expeditions are normal. */
  setStatuses(statusOf: (expedition: number) => Status): void {
    for (const f of this.routes.features) this.statuses.set(Number(f.id), statusOf(f.properties.expedition));
    if (this.map.getSource('routes')) this.applyStatuses();
  }

  pick(x: number, y: number): number[] {
    const view = this.projection === 'globe' ? this.globeRoutes.view : undefined;
    const legs = view
      ? pickOnGlobe(view, this.pickables, [x, y], HIT_RADIUS)
      : this.map
          .queryRenderedFeatures([[x - HIT_RADIUS, y - HIT_RADIUS], [x + HIT_RADIUS, y + HIT_RADIUS]], { layers: ['routes-solid', 'routes-broken'] })
          .map((f) => Number(f.id));
    const visible = legs.filter((leg) => this.statusOf(leg) !== 'hidden');
    return [...new Set(visible.map((leg) => this.routes.features[leg].properties.expedition))];
  }

  private statusOf(leg: number): Status {
    return this.statuses.get(leg) ?? 'normal';
  }

  private applyStatuses(): void {
    for (const f of this.routes.features) {
      const id = Number(f.id);
      this.map.setFeatureState({ source: 'routes', id }, { status: this.statusOf(id) });
    }
    this.updatePoleMarkers();
    this.map.triggerRepaint();
  }

  /** In flat Mercator a route to the pole has to stop at the limit: say so, and offer the globe. */
  private updatePoleMarkers(): void {
    for (const marker of this.poleMarkers) marker.remove();
    this.poleMarkers = [];
    if (this.projection === 'globe') return;
    const marked = new Set<string>();
    for (const { id, properties, geometry } of this.routes.features) {
      if (this.statusOf(Number(id)) === 'hidden') continue;
      for (const i of properties.beyond) {
        const [lon = 0, lat = 0] = geometry.coordinates[i].find((p) => Math.abs(p[1]) < 86) ?? [];
        const pole = lat > 0 ? 'North' : 'South';
        const key = `${properties.expedition}-${pole}`;
        if (marked.has(key)) continue;
        marked.add(key);
        const element = document.createElement('button');
        element.className = 'pole-marker';
        element.textContent = 'Continues to the pole';
        element.setAttribute('aria-label', `Route continues to the ${pole} Pole. Show it on the globe`);
        element.addEventListener('click', (event) => {
          event.stopPropagation();
          this.setProjection('globe');
          this.map.easeTo({ center: [lon, Math.sign(lat) * 80], zoom: 0.5 });
        });
        const anchor = lat > 0 ? 'top' : 'bottom';
        this.poleMarkers.push(new Marker({ element, anchor }).setLngLat([lon, lat]).addTo(this.map));
      }
    }
  }
}

function buildStyle(file: LandFile, routes: Routes): StyleSpecification {
  const fills = (polygons: number[][][]): FeatureCollection<Polygon> => ({
    type: 'FeatureCollection',
    features: polygons.map((rings) => ({ type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: rings.map(decodeRing) } })),
  });
  const coast: Feature<MultiLineString> = {
    type: 'Feature',
    properties: {},
    geometry: { type: 'MultiLineString', coordinates: file.land.flat().flatMap((ring) => coastline(decodeRing(ring))) },
  };
  const inside: Routes = {
    ...routes,
    features: routes.features.map((f) => ({
      ...f,
      geometry: { ...f.geometry, coordinates: f.geometry.coordinates.filter((_, i) => !f.properties.beyond.includes(i)) },
    })),
  };

  const line = (id: string, kind: 'solid' | 'broken', paint: LineLayerSpecification['paint']): LineLayerSpecification => ({
    id,
    type: 'line',
    source: 'routes',
    filter: [kind === 'solid' ? '==' : '!=', ['get', 'certainty'], 'documented'],
    layout: {
      'line-join': 'round',
      visibility: kind === 'solid' ? 'visible' : 'none',
      ...(kind === 'broken' && { 'line-cap': ['match', ['get', 'certainty'], 'conjectural', 'round', 'butt'] }),
    },
    paint: { 'line-color': colorExpression, ...(kind === 'broken' && { 'line-dasharray': dashExpression }), ...paint },
  });
  const base = { 'line-width': byStatus(WIDTH), 'line-opacity': byStatus({ ...OPACITY, selected: 0 }) };
  const selected = { 'line-width': WIDTH.selected, 'line-opacity': only({ selected: OPACITY.selected }) };

  return {
    version: 8,
    projection: { type: 'globe' },
    sources: {
      land: { type: 'geojson', data: fills(file.land) },
      ice: { type: 'geojson', data: fills(file.iceShelves) },
      coast: { type: 'geojson', data: coast },
      routes: { type: 'geojson', data: inside, tolerance: 0.1 },
    },
    layers: [
      { id: 'sea', type: 'background', paint: { 'background-color': '#dfe6e8' } },
      { id: 'land', type: 'fill', source: 'land', paint: { 'fill-color': '#f4f2ec', 'fill-antialias': false } },
      { id: 'ice', type: 'fill', source: 'ice', paint: { 'fill-color': '#eceff0', 'fill-antialias': false } },
      { id: 'coast', type: 'line', source: 'coast', paint: { 'line-color': '#b9c3c6', 'line-width': 0.6 } },
      line('routes-solid', 'solid', base),
      line('routes-broken', 'broken', base),
      {
        id: 'selected-casing',
        type: 'line',
        source: 'routes',
        layout: { 'line-join': 'round' },
        paint: { 'line-color': CASING_COLOR, 'line-width': CASING_WIDTH, 'line-opacity': only({ selected: 1 }) },
      },
      line('selected-solid', 'solid', selected),
      line('selected-broken', 'broken', selected),
    ],
  };
}
