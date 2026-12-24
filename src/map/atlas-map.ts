import { Map as MapLibreMap, Marker, MercatorCoordinate, setWorkerUrl, type PaddingOptions } from 'maplibre-gl';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import 'maplibre-gl/dist/maplibre-gl.css';
import type { Position } from 'geojson';
import { MERCATOR_LIMIT, type Routes } from '../data/types.ts';
import { boundingCap, globeRadius, zoomForGlobeRadius } from '../geo/cap.ts';
import { flatToScreen, pick, toScreen, type FlatView, type Pickable } from '../geo/pick.ts';
import { toVec, unwrap, type Vec3 } from '../geo/sphere.ts';
import { GlobeRoutes } from './globe-routes.ts';
import type { Status } from './route-style.ts';
import { StopLabels, type MapStop } from './stop-labels.ts';
import { buildStyle, drawArrow, ofExpedition, withoutPoles, type LandFile } from './style.ts';

setWorkerUrl(workerUrl);

export type Projection = 'globe' | 'mercator';

/** Half the 44px minimum touch target. */
const HIT_RADIUS = 22;
/** A mouse is more precise, and a label popping up far from the line would be confusing. */
const HOVER_RADIUS = 8;
/** MapLibre's globe starts turning into flat Mercator at zoom 11; the routes need nothing closer than this. */
const MAX_ZOOM = 9;
const MAX_FIT_ZOOM = 6;
/** In radians. Beyond this the ends of a route are too foreshortened to read. */
const WIDEST_CAP = 1;
const WORLD_COPIES = [-2, -1, 0, 1, 2];
const HOME: Position = [-28, 12];

export class AtlasMap {
  readonly map: MapLibreMap;
  /** Expeditions under a tap, nearest first. Empty when the tap hit nothing. */
  onPick: (expeditions: number[], x: number, y: number) => void = () => {};
  /** The expedition under the mouse, if any. */
  onHover: (expedition: number | undefined, x: number, y: number) => void = () => {};
  onProjection: (projection: Projection) => void = () => {};
  /** The user moved the map. */
  onGrab: () => void = () => {};

  private readonly statuses = new Map<number, Status>();
  private readonly globeRoutes: GlobeRoutes;
  private readonly onGlobe: Pickable<Vec3>[];
  private readonly onFlat: Pickable<[number, number]>[];
  private wanted: Projection = 'globe';
  /** False until the style has loaded, and again after the WebGL context is lost. */
  private ready = false;
  /** A view asked for before the style loaded: until then the map is Mercator, which would clamp it. */
  private firstView: (() => void) | undefined;
  private front: number | undefined;
  private readonly stops: StopLabels;
  private poleMarkers: Marker[] = [];
  private head: Marker | undefined;
  private padding: Required<PaddingOptions> = { top: 0, right: 0, bottom: 0, left: 0 };

  constructor(
    container: HTMLElement,
    land: LandFile,
    private readonly routes: Routes,
  ) {
    this.onGlobe = routes.features.map((f) => ({ id: Number(f.id), lines: f.geometry.coordinates.map((line) => line.map(toVec)) }));
    this.onFlat = withoutPoles(routes).features.map((f) => ({
      id: Number(f.id),
      lines: f.geometry.coordinates.map((line) => line.map(toMercator)),
    }));
    this.globeRoutes = new GlobeRoutes(routes, (leg) => this.statusOf(leg));
    this.map = new MapLibreMap({
      container,
      style: buildStyle(land, routes),
      center: HOME as [number, number],
      zoom: 1,
      minZoom: 0,
      maxZoom: MAX_ZOOM,
      maxPitch: 0,
      attributionControl: false,
    });
    // Also fires after a lost WebGL context is restored, when MapLibre has dropped the custom layers and all feature state.
    this.map.on('style.load', () => {
      if (!this.map.hasImage('arrow')) this.map.addImage('arrow', drawArrow(), { pixelRatio: 2 });
      this.map.addLayer(this.globeRoutes.layer('globe-routes', 'routes'), 'names');
      this.map.addLayer(this.globeRoutes.layer('globe-casing', 'casing'), 'selected-solid');
      this.map.addLayer(this.globeRoutes.layer('globe-selected', 'selected'), 'direction');
      this.ready = true;
      this.applyProjection();
      this.applyStatuses();
      this.firstView?.();
      this.firstView = undefined;
    });
    this.stops = new StopLabels(this.map.getContainer());
    this.map.on('render', () => this.updateStops());
    this.map.on('webglcontextlost', () => {
      this.ready = false;
      this.globeRoutes.view = undefined;
    });
    this.map.on('click', (e) => this.onPick(this.pick(e.point.x, e.point.y), e.point.x, e.point.y));
    this.map.on('movestart', (e) => e.originalEvent && this.onGrab());
    if (matchMedia('(hover: hover)').matches) {
      this.map.on('mousemove', (e) => {
        const [hit] = e.originalEvent.buttons === 0 ? this.pick(e.point.x, e.point.y, HOVER_RADIUS) : [];
        this.map.getCanvas().style.cursor = hit === undefined ? '' : 'pointer';
        this.onHover(hit, e.point.x, e.point.y);
      });
      this.map.on('mouseout', () => this.onHover(undefined, 0, 0));
    }
  }

  get projection(): Projection {
    return this.wanted;
  }

  setProjection(projection: Projection): void {
    if (projection === this.wanted) return;
    this.wanted = projection;
    if (this.ready) this.applyProjection();
    this.onProjection(projection);
  }

  /** Status per expedition index. */
  setStatuses(statusOf: (expedition: number) => Status): void {
    this.front = undefined;
    for (const f of this.routes.features) {
      const status = statusOf(f.properties.expedition);
      if (status === 'selected') this.front = f.properties.expedition;
      this.statuses.set(Number(f.id), status);
    }
    if (this.ready) this.applyStatuses();
  }

  setStops(stops: MapStop[]): void {
    // Names give way in this order: beyond the Mercator limit, then both ends, then the rest.
    const rank = (s: MapStop) => (Math.abs(s.lat) > MERCATOR_LIMIT ? 0 : s === stops[0] || s === stops.at(-1) ? 1 : 2);
    this.stops.set([...stops].sort((a, b) => rank(a) - rank(b)));
    this.map.triggerRepaint();
  }

  /** Shows how far a playing expedition has come. Leave out `head` when it is over. */
  setJourney(expedition: number, travelled: number[], head: Position | undefined): void {
    const legs = this.routes.features.filter((f) => f.properties.expedition === expedition);
    this.globeRoutes.travelled = new Map(legs.map((f, i) => [Number(f.id), travelled[i]]));
    if (head) {
      const element = Object.assign(document.createElement('div'), { className: 'journey-head' });
      this.head ??= new Marker({ element, opacityWhenCovered: '0' }).setLngLat(head as [number, number]).addTo(this.map);
      this.head.setLngLat(head as [number, number]);
    } else {
      this.head?.remove();
      this.head = undefined;
    }
    this.map.triggerRepaint();
  }

  /** Space covered by the interface, which every view keeps clear. */
  setPadding(padding: Required<PaddingOptions>): void {
    this.padding = padding;
  }

  /** Slides the present view into the free space. */
  recentre(): void {
    this.map.easeTo({ padding: this.padding, duration: 280 });
  }

  /** The whole globe, or the whole world. */
  showAll(animate = true): void {
    const [width, height] = this.freeSize();
    // A little wider than a phone: the globe reads better when it runs off the sides.
    const zoom = this.wanted === 'globe' ? this.zoomForCap(Math.min(width * 0.56, height * 0.47), Math.PI, HOME[1]) : Math.max(0, Math.log2(width / 512));
    this.move(HOME, zoom, animate);
  }

  /** All of one expedition, or the side of the globe around `focus` when it is too long for that. */
  fit(expedition: number, focus: Position, animate = true): void {
    const legs = this.routes.features.filter((f) => f.properties.expedition === expedition);
    const points = legs.flatMap((f) => f.geometry.coordinates.flat());
    const [width, height] = this.freeSize();
    if (this.wanted === 'globe') {
      const cap = boundingCap(points);
      const center = cap.radius > WIDEST_CAP ? focus : cap.center;
      const zoom = this.zoomForCap(0.46 * Math.min(width, height), cap.radius, center[1]);
      this.move(center, Math.min(MAX_FIT_ZOOM, zoom), animate);
    } else {
      const flat = unwrap(points.filter((p) => Math.abs(p[1]) <= MERCATOR_LIMIT)).map(toMercator);
      const [xs, ys] = [flat.map((p) => p[0]), flat.map((p) => p[1])];
      const [west, east, north, south] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
      const scale = 0.85 * Math.min(width / Math.max(east - west, 1e-6), height / Math.max(south - north, 1e-6));
      const { lng, lat } = new MercatorCoordinate((west + east) / 2, (north + south) / 2).toLngLat();
      this.move([lng, lat], Math.min(MAX_FIT_ZOOM, Math.log2(scale / 512)), animate);
    }
  }

  /** Brings one place into view without zooming out. */
  flyTo(point: Position): void {
    const closeUp = 700;
    const zoom = this.wanted === 'globe' ? zoomForGlobeRadius(closeUp, point[1], MERCATOR_LIMIT) : 3;
    this.move(point, Math.max(zoom, this.sameSizeAt(point[1])), true);
  }

  /** Keeps a moving point in the middle; the globe keeps its size. */
  follow([lon, lat]: Position): void {
    // Going right over a pole would spin the globe round.
    const calm = Math.max(-80, Math.min(80, lat));
    this.map.jumpTo({ center: [lon, calm], zoom: this.sameSizeAt(calm), padding: this.padding });
  }

  pick(x: number, y: number, radius = HIT_RADIUS): number[] {
    const legs = this.wanted === 'globe' ? this.pickGlobe(x, y, radius) : this.pickFlat(x, y, radius);
    const visible = legs.filter((leg) => this.statusOf(leg) !== 'hidden');
    return [...new Set(visible.map((leg) => this.routes.features[leg].properties.expedition))];
  }

  private pickGlobe(x: number, y: number, radius: number): number[] {
    const { view } = this.globeRoutes;
    return view ? pick((p) => toScreen(view, p), this.onGlobe, [x, y], radius) : [];
  }

  private pickFlat(x: number, y: number, radius: number): number[] {
    const center = this.map.getCenter();
    const origin = this.map.project(center);
    const view: FlatView = {
      centre: toMercator([center.lng, center.lat]),
      origin: [origin.x, origin.y],
      worldSize: 512 * 2 ** this.map.getZoom(),
      bearing: this.map.getBearing(),
    };
    // The flat map repeats sideways; look for the copy of the route that was tapped.
    const copies = this.onFlat.flatMap(({ id, lines }) =>
      WORLD_COPIES.map((shift) => ({ id, lines: lines.map((line) => line.map(([px, py]): [number, number] => [px + shift, py])) })),
    );
    return pick((p) => flatToScreen(view, p), copies, [x, y], radius);
  }

  private updateStops(): void {
    const { clientWidth, clientHeight } = this.map.getContainer();
    const { top, right, bottom, left } = this.padding;
    const area = { left: left + 6, top, right: clientWidth - right - 6, bottom: clientHeight - bottom - 6 };
    const { view } = this.globeRoutes;
    const middle = this.map.getCenter().lng;
    this.stops.update(({ lon, lat }) => {
      if (this.wanted === 'globe') return view && toScreen(view, toVec([lon, lat]));
      if (Math.abs(lat) > MERCATOR_LIMIT) return undefined;
      const { x, y } = this.map.project([lon + 360 * Math.round((middle - lon) / 360), lat]);
      return [x, y];
    }, area);
  }

  private zoomForCap(size: number, angle: number, latitude: number): number {
    const distance = 1.5 * this.map.getContainer().clientHeight;
    return zoomForGlobeRadius(globeRadius(size, distance, angle), latitude, MERCATOR_LIMIT);
  }

  private freeSize(): [number, number] {
    const { clientWidth, clientHeight } = this.map.getContainer();
    const { top, right, bottom, left } = this.padding;
    return [Math.max(120, clientWidth - left - right), Math.max(120, clientHeight - top - bottom)];
  }

  /** The zoom that keeps the globe as large as it is now after moving to another latitude. */
  private sameSizeAt(latitude: number): number {
    const zoom = this.map.getZoom();
    if (this.wanted !== 'globe') return zoom;
    const now = zoomForGlobeRadius(1, this.map.getCenter().lat, MERCATOR_LIMIT);
    return zoom + zoomForGlobeRadius(1, latitude, MERCATOR_LIMIT) - now;
  }

  private move(center: Position, zoom: number, animate: boolean): void {
    if (!this.ready) {
      this.firstView = () => this.move(center, zoom, false);
      return;
    }
    // MapLibre turns this into a jump by itself when the user prefers reduced motion.
    this.map.easeTo({ center: center as [number, number], zoom, bearing: 0, padding: this.padding, duration: animate ? 1100 : 0 });
  }

  private statusOf(leg: number): Status {
    return this.statuses.get(leg) ?? 'normal';
  }

  private applyProjection(): void {
    this.map.setProjection({ type: this.wanted });
    const visibility = this.wanted === 'mercator' ? 'visible' : 'none';
    for (const id of ['routes-broken', 'selected-broken']) this.map.setLayoutProperty(id, 'visibility', visibility);
    this.updatePoleMarkers();
  }

  private applyStatuses(): void {
    for (const f of this.routes.features) {
      const id = Number(f.id);
      this.map.setFeatureState({ source: 'routes', id }, { status: this.statusOf(id) });
    }
    this.map.setFilter('direction', ofExpedition(this.front));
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
      // With one expedition selected, the markers of the others would only be in the way.
      if (['hidden', 'faded'].includes(this.statusOf(Number(id)))) continue;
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
        this.flyTo([lon, south ? -84 : 84]);
      });
      this.poleMarkers.push(
        new Marker({ element, anchor: south ? 'bottom' : 'top' }).setLngLat([lon, south ? -MERCATOR_LIMIT : MERCATOR_LIMIT]).addTo(this.map),
      );
    }
  }
}

function toMercator([lng, lat]: Position): [number, number] {
  const { x, y } = MercatorCoordinate.fromLngLat({ lng, lat });
  return [x, y];
}
