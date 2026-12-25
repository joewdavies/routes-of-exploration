import { LngLat, Map as MapLibreMap, Marker, MercatorCoordinate, setWorkerUrl, type PaddingOptions } from 'maplibre-gl';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import 'maplibre-gl/dist/maplibre-gl.css';
import type { Position } from 'geojson';
import type { Place } from '../data/places.ts';
import { MERCATOR_LIMIT, type Routes } from '../data/types.ts';
import { boundingCap, globeRadius, zoomForGlobeRadius } from '../geo/cap.ts';
import { flatToScreen, pick, toScreen, type FlatView, type Pickable } from '../geo/pick.ts';
import { PLANES, toLngLat, type Plane, type Projection, type Camera } from '../geo/plane.ts';
import { cameraOf, facing, roll, seen, type Facing } from '../geo/roll.ts';
import { toVec, unwrap, type Vec3 } from '../geo/sphere.ts';
import { t } from '../i18n.ts';
import { GlobeRoutes } from './globe-routes.ts';
import { drawTown, PlaceNames, type PlaceSet } from './place-names.ts';
import { Relief } from './relief.ts';
import type { Status } from './route-style.ts';
import { StopLabels, type MapStop } from './stop-labels.ts';
import { buildOcean, buildStyle, drawArrow, ofExpedition, type LandFile } from './style.ts';

setWorkerUrl(workerUrl);

/** Half the 44px minimum touch target. */
const HIT_RADIUS = 22;
/** A mouse is more precise, and a label popping up far from the line would be confusing. */
const HOVER_RADIUS = 8;
/** MapLibre's globe starts turning into flat Mercator at zoom 11; the routes need nothing closer than this. */
const MAX_ZOOM = 9;
const MAX_FIT_ZOOM = 6;
/** In radians. Beyond this the ends of a route are too foreshortened to read. */
const WIDEST_CAP = 1;
/** Latitude from which a drag rolls the globe freely. MapLibre's own way starts to swing it round at 73 degrees. */
const ROLL_FROM = 70;
/** Pixels to leave beyond the edges of a flat map. */
const NAME_ROOM = 45;
/** Phones have little memory to spare, and reload the page when it runs out. */
const RELIEF_WIDTH = matchMedia('(pointer: coarse)').matches ? 4096 : 6000;
const WORLD_COPIES = [-2, -1, 0, 1, 2];
const HOME: Position = [-28, 12];
const FLAT_HOME: Position = [10, 0];
/** How much of the shorter side of the screen the whole ocean map takes up. */
const OCEAN_SHARE = 0.96;

/** MapLibre's own limits, less the one that keeps a close view away from the poles: it draws nothing there, but we do. */
function limitGlobe(center: LngLat, zoom: number): { center: LngLat; zoom: number } {
  const lat = Math.max(-90, Math.min(90, center.lat));
  // Zoom is counted at the latitude in view, so the same globe has a lower zoom near a pole.
  const shift = Math.log2(Math.cos((Math.min(Math.abs(lat), MERCATOR_LIMIT) * Math.PI) / 180));
  return { center: new LngLat(center.lng, lat), zoom: Math.max(shift, Math.min(MAX_ZOOM, zoom)) };
}

export class AtlasMap {
  readonly map: MapLibreMap;
  /** Expeditions under a tap, nearest first. Empty when the tap hit nothing. */
  onPick: (expeditions: number[], x: number, y: number) => void = () => {};
  /** The expedition under the mouse, if any. */
  onHover: (expedition: number | undefined, x: number, y: number) => void = () => {};
  onProjection: (projection: Projection) => void = () => {};
  /** The space available has changed. */
  onResize: () => void = () => {};
  onMoved: () => void = () => {};
  /** The user moved the map. */
  onGrab: () => void = () => {};
  /** A gesture that zoomed has ended. */
  onZoomed: () => void = () => {};

  private readonly statuses = new Map<number, Status>();
  private readonly globeRoutes: GlobeRoutes;
  private readonly onGlobe: Pickable<Vec3>[];
  private readonly onPlane: Partial<Record<Projection, Pickable<[number, number]>[]>> = {};
  private ocean: LandFile | undefined;
  /** The globe and the pointer at the last step of a drag. */
  private dragged: { axes: Facing; at: Vec3 } | undefined;
  private wanted: Projection = 'globe';
  /** False until the style has loaded, and again after the WebGL context is lost. */
  private ready = false;
  /** A view asked for before the style loaded: until then MapLibre limits the latitude as on a flat map. */
  private firstView: (() => void) | undefined;
  private front: number | undefined;
  private readonly stops: StopLabels;
  private readonly places: PlaceNames;
  private readonly relief = new Relief();
  private reliefPicture: ImageBitmap | undefined;
  private head: Marker | undefined;
  /** Zoom levels still to come while the view follows a journey. */
  private zoomLeft = 0;
  /** The gesture under way has zoomed. */
  private zoomed = false;
  private padding: Required<PaddingOptions> = { top: 0, right: 0, bottom: 0, left: 0 };

  constructor(
    container: HTMLElement,
    private readonly land: LandFile,
    private readonly routes: Routes,
    loadPlaces: (set: PlaceSet) => Promise<Place[]>,
  ) {
    this.onGlobe = routes.features.map((f) => ({ id: Number(f.id), lines: f.geometry.coordinates.map((line) => line.map(toVec)) }));
    this.onPlane.flat = this.drawnOn(PLANES.flat);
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
      locale: { 'Map.Title': t('Map') },
    });
    // Also fires after a lost WebGL context is restored, when MapLibre has dropped the custom layers and all feature state.
    this.map.on('style.load', () => {
      if (!this.map.hasImage('arrow')) this.map.addImage('arrow', drawArrow(), { pixelRatio: 2 });
      this.map.addLayer(this.globeRoutes.layer('globe-routes', 'routes'), 'names');
      this.map.addLayer(this.globeRoutes.layer('globe-casing', 'casing'), 'selected-solid');
      this.map.addLayer(this.globeRoutes.layer('globe-selected', 'selected'), 'direction');
      if (!this.map.hasImage('town')) this.map.addImage('town', drawTown(), { pixelRatio: 2 });
      this.addOceanLayers();
      this.places.add();
      this.ready = true;
      this.applyProjection();
      this.applyStatuses();
      this.firstView?.();
      this.firstView = undefined;
      // Last, so that a phone without room for the picture still shows which route is selected.
      this.addRelief();
    });
    this.stops = new StopLabels(this.map.getContainer());
    this.places = new PlaceNames(this.map, loadPlaces);
    this.map.on('render', () => this.updateStops());
    this.map.on('webglcontextlost', () => {
      this.ready = false;
      this.globeRoutes.view = undefined;
    });
    this.map.on('resize', () => this.onResize());
    this.map.on('moveend', () => this.onMoved());
    this.map.on('click', (e) => this.onPick(this.pick(e.point.x, e.point.y), e.point.x, e.point.y));
    this.map.on('movestart', (e) => {
      if (!e.originalEvent) return;
      this.zoomed = false;
      this.onGrab();
    });
    this.map.on('zoom', (e) => {
      if (e.originalEvent) this.zoomed = true;
    });
    this.map.on('moveend', () => {
      if (this.zoomed) this.onZoomed();
      this.zoomed = false;
    });
    this.map.on('dragstart', () => (this.dragged = undefined));
    this.map.on('drag', (e) => e.originalEvent && this.rollNearPole(e.originalEvent));
    // Not MapLibre's mousemove: a tap sends one too, and no finger ever leaves to clear the name again.
    const canvas = this.map.getCanvas();
    canvas.addEventListener('pointermove', (e) => {
      if (e.pointerType !== 'mouse') return;
      const [hit] = e.buttons === 0 ? this.pick(e.offsetX, e.offsetY, HOVER_RADIUS) : [];
      canvas.style.cursor = hit === undefined ? '' : 'pointer';
      this.onHover(hit, e.offsetX, e.offsetY);
    });
    canvas.addEventListener('pointerleave', () => this.onHover(undefined, 0, 0));
  }

  get projection(): Projection {
    return this.wanted;
  }

  get hasOcean(): boolean {
    return this.ocean !== undefined;
  }

  /** Needed once before the ocean map can be shown; it is not part of the first download. */
  addOcean(land: LandFile): void {
    if (this.ocean) return;
    this.ocean = land;
    this.onPlane.ocean = this.drawnOn(PLANES.ocean);
    if (!this.ready) return;
    this.addOceanLayers();
    this.applyStatuses();
  }

  get hasRelief(): boolean {
    return this.reliefPicture !== undefined;
  }

  /** Needed once before the relief can be shown; it is not part of the first download. */
  async addReliefPicture(file: Blob): Promise<void> {
    const gl = this.map.getCanvas().getContext('webgl2');
    // Some older phones cannot hold a picture this wide.
    const width = Math.min(RELIEF_WIDTH, gl?.getParameter(gl.MAX_TEXTURE_SIZE) ?? RELIEF_WIDTH);
    const picture = await createImageBitmap(file, { resizeWidth: width, resizeHeight: width / 2 });
    if (this.reliefPicture) return;
    this.reliefPicture = picture;
    if (this.ready) this.addRelief();
  }

  showRelief(on: boolean): void {
    this.relief.on = on;
    this.map.triggerRepaint();
  }

  showPlaceNames(on: boolean): void {
    this.places.show(on);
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
    // Names give way in this order: nearest a pole, then both ends, then the rest.
    const rank = (s: MapStop) => (Math.abs(s.lat) > MERCATOR_LIMIT ? -Math.abs(s.lat) : s === stops[0] || s === stops.at(-1) ? 1 : 2);
    const ranked = [...stops].sort((a, b) => rank(a) - rank(b));
    this.stops.set(ranked);
    this.places.setStops(ranked);
    this.map.triggerRepaint();
  }

  /** Shows how far a playing expedition has come, and where it is now, if that is known. */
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

  endJourney(): void {
    this.globeRoutes.travelled = new Map();
    this.zoomLeft = 0;
    this.head?.remove();
    this.head = undefined;
    this.map.triggerRepaint();
  }

  /** The middle of the present view. */
  get center(): Position {
    return this.map.getCenter().toArray();
  }

  get camera(): Camera {
    const { lng, lat } = this.map.getCenter().wrap();
    return { lat, lon: lng, zoom: this.map.getZoom(), bearing: this.map.getBearing() };
  }

  show({ lat, lon, zoom, bearing }: Camera, animate = true): void {
    this.move([lon, lat], zoom, animate, bearing);
  }

  /** Space covered by the interface, which every view keeps clear. */
  setPadding(padding: Required<PaddingOptions>): void {
    this.padding = padding;
  }

  /** Slides the present view into the free space. */
  recentre(): void {
    this.map.easeTo({ padding: this.padding, duration: 280 });
  }

  /** The whole globe, or the whole map. */
  showAll(animate = true): void {
    const [width, height] = this.freeSize();
    // Both run off the sides of a narrow phone, where they would otherwise be too small to read.
    if (this.wanted === 'globe') this.move(HOME, this.zoomForCap(Math.min(width * 0.56, height * 0.47), Math.PI, HOME[1]), animate);
    else if (this.wanted === 'ocean') this.move([0, 0], this.zoomForOcean(), animate);
    else this.move(FLAT_HOME, Math.log2(Math.max(width, height) / 512), animate);
  }

  zoomBy(levels: number): void {
    this.map.easeTo({ zoom: this.map.getZoom() + levels, duration: 300 });
  }

  /** The same while `follow` moves the view on every frame, which would cut an animation short. */
  zoomFollowing(levels: number): void {
    this.zoomLeft += levels;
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
      const flat = (this.plane!.wraps ? unwrap(points) : points).map(this.plane!.point);
      const [xs, ys] = [flat.map((p) => p[0]), flat.map((p) => p[1])];
      const [west, east, north, south] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
      const scale = 0.85 * Math.min(width / Math.max(east - west, 1e-6), height / Math.max(south - north, 1e-6));
      this.move(toLngLat([(west + east) / 2, (north + south) / 2]), Math.min(MAX_FIT_ZOOM, Math.log2(scale / 512)), animate);
    }
  }

  /** Brings one place into view without zooming out. */
  flyTo(point: Position): void {
    const closeUp = 700;
    const zoom = this.wanted === 'globe' ? zoomForGlobeRadius(closeUp, point[1], MERCATOR_LIMIT) : 3;
    this.move(this.toMap(point), Math.max(zoom, this.sameSizeAt(point[1])), true);
  }

  /** What MapLibre's own methods need for a place, in the present projection. */
  toMap(point: Position): [number, number] {
    return this.plane ? toLngLat(this.plane.point(point)) : [point[0], point[1]];
  }

  /** The keyboard's way back to the map. */
  focus(): void {
    this.map.getCanvas().focus({ preventScroll: true });
  }

  /** Keeps a moving point in the middle; the globe keeps its size. `smooth` lets it slide when the free space changes. */
  follow([lon, lat]: Position, smooth: boolean): void {
    // Going right over a pole would spin the globe round.
    const calm = Math.max(-80, Math.min(80, lat));
    const now = this.map.getPadding();
    const step = (side: keyof typeof this.padding) => (now[side] ?? 0) + (this.padding[side] - (now[side] ?? 0)) * (smooth ? 0.12 : 1);
    const padding = { top: step('top'), right: step('right'), bottom: step('bottom'), left: step('left') };
    const zoom = this.zoomLeft * (smooth ? 0.12 : 1);
    this.zoomLeft -= zoom;
    this.map.jumpTo({ center: [lon, calm], zoom: this.sameSizeAt(calm) + zoom, padding });
  }

  pick(x: number, y: number, radius = HIT_RADIUS): number[] {
    const legs = this.plane ? this.pickOnPlane(this.plane, x, y, radius) : this.pickGlobe(x, y, radius);
    const visible = legs.filter((leg) => this.statusOf(leg) !== 'hidden');
    return [...new Set(visible.map((leg) => this.routes.features[leg].properties.expedition))];
  }

  private pickGlobe(x: number, y: number, radius: number): number[] {
    const { view } = this.globeRoutes;
    return view ? pick((p) => toScreen(view, p), this.onGlobe, [x, y], radius) : [];
  }

  private pickOnPlane(plane: Plane, x: number, y: number, radius: number): number[] {
    const center = this.map.getCenter();
    const origin = this.map.project(center);
    const { x: cx, y: cy } = MercatorCoordinate.fromLngLat(center);
    const view: FlatView = {
      centre: [cx, cy],
      origin: [origin.x, origin.y],
      worldSize: 512 * 2 ** this.map.getZoom(),
      bearing: this.map.getBearing(),
    };
    // The flat map repeats sideways; look for the copy of the route that was tapped.
    const drawn = this.onPlane[this.wanted] ?? [];
    const copies = !plane.wraps ? drawn : drawn.flatMap(({ id, lines }) =>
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
      const { x, y } = this.map.project(this.toMap(this.plane?.wraps ? [lon + 360 * Math.round((middle - lon) / 360), lat] : [lon, lat]));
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

  /**
   * MapLibre keeps north up, so close to a pole a drag swings the globe round and ends at the pole. There, this lets
   * the globe roll freely instead: the place under the pointer stays under it, on across the pole.
   */
  private rollNearPole(event: MouseEvent | TouchEvent): void {
    const points = 'touches' in event ? [...event.touches] : [event];
    // Two fingers also zoom and turn the map, which is best left to MapLibre.
    if (this.plane || points.length !== 1) {
      this.dragged = undefined;
      return;
    }
    const { left, top } = this.map.getCanvas().getBoundingClientRect();
    const { lng, lat } = this.map.getCenter();
    const moved = facing([lng, lat], this.map.getBearing());
    const under = this.map.unproject([points[0].clientX - left, points[0].clientY - top]);
    const at = seen(moved, toVec([under.lng, under.lat]));
    const last = this.dragged;
    this.dragged = { axes: moved, at };
    if (!last || Math.abs(lat) < ROLL_FROM) return;
    this.dragged.axes = roll(last.axes, last.at, at);
    const { center, bearing } = cameraOf(this.dragged.axes);
    this.map.jumpTo({ center: center as [number, number], bearing });
  }

  private move(center: Position, zoom: number, animate: boolean, bearing = 0): void {
    if (!this.ready) {
      this.firstView = () => this.move(center, zoom, false, bearing);
      return;
    }
    // MapLibre turns this into a jump by itself when the user prefers reduced motion.
    this.map.easeTo({ center: center as [number, number], zoom, bearing, padding: this.padding, duration: animate ? 1100 : 0 });
  }

  /** The plane the present map is drawn on; none for the globe. */
  private get plane(): Plane | undefined {
    return this.wanted === 'globe' ? undefined : PLANES[this.wanted];
  }

  private prefixOf(layer: string): string {
    return Object.values(PLANES).find((p) => layer.startsWith(p.prefix))?.prefix ?? '';
  }

  private drawnOn(plane: Plane): Pickable<[number, number]>[] {
    return this.routes.features.map((f) => ({ id: Number(f.id), lines: f.geometry.coordinates.flatMap(plane.lines) }));
  }

  private addOceanLayers(): void {
    if (!this.ocean || this.map.getSource(`${PLANES.ocean.prefix}sea`)) return;
    const { sources, layers } = buildOcean(this.ocean, this.land, this.routes);
    for (const [id, source] of Object.entries(sources)) this.map.addSource(id, source);
    for (const layer of layers) this.map.addLayer(layer);
  }

  private addRelief(): void {
    if (!this.reliefPicture || this.map.getLayer('relief')) return;
    this.map.addLayer(this.relief.layer('relief', this.reliefPicture), `${this.plane?.prefix ?? ''}coast`);
  }

  private zoomForOcean(): number {
    return Math.log2((OCEAN_SHARE * Math.min(...this.freeSize())) / 512);
  }

  private statusOf(leg: number): Status {
    return this.statuses.get(leg) ?? 'normal';
  }

  private applyProjection(): void {
    const { plane } = this;
    for (const { id, type } of this.map.getStyle().layers) {
      if (type !== ('custom' as string) && !id.startsWith('places-')) this.map.setLayoutProperty(id, 'visibility', this.prefixOf(id) === (plane?.prefix ?? '') ? 'visible' : 'none');
    }
    this.relief.projection = this.wanted;
    if (this.map.getLayer('relief')) this.map.moveLayer('relief', `${plane?.prefix ?? ''}coast`);
    this.places.setProjection(plane?.prefix ?? '', (p) => this.toMap(p));
    this.map.setProjection({ type: plane ? 'mercator' : 'globe' });
    this.map.setRenderWorldCopies(plane?.wraps ?? true);
    // The whole ocean map has to fit across a phone.
    this.map.setMinZoom(this.wanted === 'ocean' ? -2 : 0);
    // MapLibre would keep its whole Mercator square on screen, which is far taller than our map.
    this.map.setTransformConstrain(plane ? (center, zoom) => this.limit(plane, center, zoom) : limitGlobe);
  }

  private applyStatuses(): void {
    const planes = [PLANES.flat, ...(this.ocean ? [PLANES.ocean] : [])].map((p) => p.prefix);
    const sources = ['routes', ...planes.flatMap((p) => [`${p}routes`, `${p}dashes`])];
    for (const f of this.routes.features) {
      const id = Number(f.id);
      for (const source of sources) this.map.setFeatureState({ source, id }, { status: this.statusOf(id) });
    }
    // Names that are only transparent would still push the names of places away.
    const named = [...new Set(this.routes.features.filter((f) => this.statusOf(Number(f.id)) === 'normal').map((f) => f.properties.expedition))];
    for (const prefix of ['', ...planes]) {
      this.map.setFilter(`${prefix}direction`, ofExpedition(this.front));
      this.map.setFilter(`${prefix}names`, ['in', ['get', 'expedition'], ['literal', named]]);
    }
    this.map.triggerRepaint();
  }

  /** Keeps the free part of the screen filled with map, give or take room for names at the edges. */
  private limit({ height, wraps }: Plane, center: LngLat, zoom = this.map.getZoom()): { center: LngLat; zoom: number } {
    const [freeWidth, freeHeight] = this.freeSize();
    const limited = Math.max(zoom, wraps ? Math.max(0, Math.log2(freeWidth / 512)) : this.zoomForOcean());
    const within = (at: number, length: number, free: number) => {
      const spare = Math.max(0, length / 2 - (free / 2 - NAME_ROOM) / (512 * 2 ** limited));
      return Math.max(0.5 - spare, Math.min(0.5 + spare, at));
    };
    const { x, y } = MercatorCoordinate.fromLngLat(center);
    const [lng, lat] = toLngLat([wraps ? x : within(x, 1, freeWidth), within(y, height, freeHeight)]);
    return { center: new LngLat(lng, lat), zoom: limited };
  }
}
