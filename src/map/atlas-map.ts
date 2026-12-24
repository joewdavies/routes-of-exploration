import { Map as MapLibreMap, Marker, MercatorCoordinate, setWorkerUrl, type LineLayerSpecification, type StyleSpecification } from 'maplibre-gl';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import 'maplibre-gl/dist/maplibre-gl.css';
import type { Feature, FeatureCollection, MultiLineString, Polygon } from 'geojson';
import { MERCATOR_LIMIT, type Routes } from '../data/types.ts';
import { flatToScreen, pick, toScreen, type FlatView, type Pickable } from '../geo/pick.ts';
import { coastline, decodeRing } from '../geo/rings.ts';
import { toVec, type Vec3 } from '../geo/sphere.ts';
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
const WORLD_COPIES = [-2, -1, 0, 1, 2];

const only = (values: Partial<Record<Status, number>>) => byStatus({ normal: 0, selected: 0, faded: 0, hidden: 0, ...values });

export class AtlasMap {
  readonly map: MapLibreMap;
  /** Routes under a tap, nearest first, as expedition indices. Empty when the tap hit nothing. */
  onPick: (expeditions: number[]) => void = () => {};
  onProjection: (projection: Projection) => void = () => {};
  private readonly statuses = new Map<number, Status>();
  private readonly globeRoutes: GlobeRoutes;
  private readonly onGlobe: Pickable<Vec3>[];
  private readonly onFlat: Pickable<[number, number]>[];
  private wanted: Projection = 'globe';
  /** False until the style has loaded, and again after the WebGL context is lost. */
  private ready = false;
  private poleMarkers: Marker[] = [];

  constructor(
    container: HTMLElement,
    land: LandFile,
    private readonly routes: Routes,
  ) {
    this.onGlobe = routes.features.map((f) => ({ id: Number(f.id), lines: f.geometry.coordinates.map((line) => line.map(toVec)) }));
    this.onFlat = withoutPoles(routes).features.map((f) => ({
      id: Number(f.id),
      lines: f.geometry.coordinates.map((line) => line.map(([lng, lat]) => {
        const { x, y } = MercatorCoordinate.fromLngLat({ lng, lat });
        return [x, y];
      })),
    }));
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
    // Also fires after a lost WebGL context is restored, when MapLibre has dropped the custom layers and all feature state.
    this.map.on('style.load', () => {
      this.map.addLayer(this.globeRoutes.layer('globe-routes', 'routes'), 'selected-casing');
      this.map.addLayer(this.globeRoutes.layer('globe-casing', 'casing'), 'selected-solid');
      this.map.addLayer(this.globeRoutes.layer('globe-selected', 'selected'));
      this.ready = true;
      this.applyProjection();
      this.applyStatuses();
    });
    this.map.on('webglcontextlost', () => {
      this.ready = false;
      this.globeRoutes.view = undefined;
    });
    this.map.on('click', (e) => this.onPick(this.pick(e.point.x, e.point.y)));
  }

  get projection(): Projection {
    return this.wanted;
  }

  setProjection(projection: Projection): void {
    this.wanted = projection;
    if (this.ready) this.applyProjection();
    this.onProjection(projection);
  }

  /** Status per expedition index; unlisted expeditions are normal. */
  setStatuses(statusOf: (expedition: number) => Status): void {
    for (const f of this.routes.features) this.statuses.set(Number(f.id), statusOf(f.properties.expedition));
    if (this.ready) this.applyStatuses();
  }

  pick(x: number, y: number): number[] {
    const legs = this.projection === 'globe' ? this.pickGlobe(x, y) : this.pickFlat(x, y);
    const visible = legs.filter((leg) => this.statusOf(leg) !== 'hidden');
    return [...new Set(visible.map((leg) => this.routes.features[leg].properties.expedition))];
  }

  private pickGlobe(x: number, y: number): number[] {
    const { view } = this.globeRoutes;
    return view ? pick((p) => toScreen(view, p), this.onGlobe, [x, y], HIT_RADIUS) : [];
  }

  private pickFlat(x: number, y: number): number[] {
    const center = this.map.getCenter();
    const centre = MercatorCoordinate.fromLngLat(center);
    const origin = this.map.project(center);
    const view: FlatView = { centre: [centre.x, centre.y], origin: [origin.x, origin.y], worldSize: 512 * 2 ** this.map.getZoom(), bearing: this.map.getBearing() };
    // The flat map repeats sideways; look for the copy of the route that was tapped.
    const copies = this.onFlat.flatMap(({ id, lines }) => WORLD_COPIES.map((shift) => ({ id, lines: lines.map((line) => line.map(([px, py]): [number, number] => [px + shift, py])) })));
    return pick((p) => flatToScreen(view, p), copies, [x, y], HIT_RADIUS);
  }

  private applyProjection(): void {
    this.map.setProjection({ type: this.wanted });
    // On the globe GlobeRoutes draws these; see there for why.
    const visibility = this.wanted === 'mercator' ? 'visible' : 'none';
    for (const id of ['routes-broken', 'selected-broken']) this.map.setLayoutProperty(id, 'visibility', visibility);
    this.updatePoleMarkers();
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
    if (this.wanted === 'globe') return;
    // One marker per expedition and hemisphere, however often it crosses the limit.
    const exits = new Map<string, { lon: number; south: boolean; furthest: number }>();
    for (const { id, properties, geometry } of this.routes.features) {
      if (this.statusOf(Number(id)) === 'hidden') continue;
      for (const i of properties.beyond) {
        const line = geometry.coordinates[i];
        const cut = line.find((p) => Math.abs(p[1]) === MERCATOR_LIMIT) ?? line[0];
        const south = cut[1] < 0;
        const key = `${properties.expedition}-${south}`;
        const furthest = Math.max(exits.get(key)?.furthest ?? 0, ...line.map((p) => Math.abs(p[1])));
        exits.set(key, { lon: exits.get(key)?.lon ?? cut[0], south, furthest });
      }
    }
    for (const { lon, south, furthest } of exits.values()) {
      const reachesPole = furthest > 89.9;
      const element = document.createElement('button');
      element.className = 'pole-marker';
      element.textContent = reachesPole ? 'Continues to the pole' : 'Continues on the globe';
      const where = reachesPole ? `to the ${south ? 'South' : 'North'} Pole` : `further into the ${south ? 'Antarctic' : 'Arctic'}`;
      element.setAttribute('aria-label', `${element.textContent}: this route goes ${where}. Show the globe`);
      element.addEventListener('click', (event) => {
        event.stopPropagation();
        this.setProjection('globe');
        this.map.easeTo({ center: [lon, south ? -80 : 80], zoom: 0.5 });
      });
      this.poleMarkers.push(
        new Marker({ element, anchor: south ? 'bottom' : 'top' }).setLngLat([lon, south ? -MERCATOR_LIMIT : MERCATOR_LIMIT]).addTo(this.map),
      );
    }
  }
}

const withoutPoles = (routes: Routes): Routes => ({
  ...routes,
  features: routes.features.map((f) => ({
    ...f,
    geometry: { ...f.geometry, coordinates: f.geometry.coordinates.filter((_, i) => !f.properties.beyond.includes(i)) },
  })),
});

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
      routes: { type: 'geojson', data: withoutPoles(routes), tolerance: 0.1 },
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
