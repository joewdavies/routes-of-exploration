import type { FilterSpecification, LayerSpecification, LineLayerSpecification, StyleSpecification } from 'maplibre-gl';
import latin from '@fontsource-variable/familjen-grotesk/files/familjen-grotesk-latin-wght-normal.woff2?url';
import latinExtended from '@fontsource-variable/familjen-grotesk/files/familjen-grotesk-latin-ext-wght-normal.woff2?url';
import type { Feature, FeatureCollection, MultiLineString, Polygon, Position } from 'geojson';
import type { Routes } from '../data/types.ts';
import { shiftForFlat } from '../geo/flat.ts';
import { withoutRetraced } from '../geo/retrace.ts';
import { coastline, decodeRing } from '../geo/rings.ts';
import { byStatus, CASING_COLOR, CASING_WIDTH, colorExpression, dashExpression, OPACITY, WIDTH, type Status } from './route-style.ts';

export interface LandFile {
  land: number[][][];
  iceShelves: number[][][];
}

export const COLOR = { sea: '#123a43', land: '#1a4751', ice: '#17424c', coast: '#34707b', text: '#eaf4f3' };
const FONT = ['Familjen Grotesk'];

const only = (values: Partial<Record<Status, number>>) => byStatus({ normal: 0, selected: 0, faded: 0, hidden: 0, playing: 0, ...values });

export const ofExpedition = (expedition: number | undefined): FilterSpecification => ['==', ['get', 'expedition'], expedition ?? -1];

/** The part of every route that MapLibre can draw on its globe. */
const withoutPoles = (routes: Routes): Routes => ({
  ...routes,
  features: routes.features.map((f) => ({
    ...f,
    geometry: { ...f.geometry, coordinates: f.geometry.coordinates.filter((_, i) => !f.properties.beyond.includes(i)) },
  })),
});

/** Every route as single lines, so that dashes do not start afresh where the globe hands over to the polar layer. */
const inOnePiece = (routes: Routes): Routes => ({
  ...routes,
  features: routes.features.map((f) => ({
    ...f,
    geometry: { ...f.geometry, coordinates: [f.geometry.coordinates.flatMap((line, i) => (i === 0 ? line : line.slice(1)))] },
  })),
});

/** The flat map has its own copy of every source and layer, because its coordinates differ; see geo/flat.ts. */
export const FLAT = 'flat-';
/** Dashed legs of the flat map without the stretches that repeat an earlier one. */
export const DASHES = `${FLAT}dashes`;

export function buildStyle(file: LandFile, routes: Routes): StyleSpecification {
  const globe = buildMap(file, withoutPoles(routes), '', (p) => p);
  const flat = buildMap(file, inOnePiece(routes), FLAT, shiftForFlat);
  return {
    version: 8,
    projection: { type: 'globe' },
    'font-faces': {
      [FONT[0]]: [
        { url: latin, 'unicode-range': ['U+0000-00FF', 'U+0131', 'U+0152-0153', 'U+02BB-02BC', 'U+02C6', 'U+02DA', 'U+02DC', 'U+2000-206F'] },
        { url: latinExtended, 'unicode-range': ['U+0100-0130', 'U+0132-0151', 'U+0154-02BA', 'U+1E00-1E9F', 'U+1EF2-1EFF'] },
      ],
    },
    sources: { ...globe.sources, ...flat.sources },
    layers: [
      { id: 'sea', type: 'background', paint: { 'background-color': COLOR.sea } },
      ...globe.layers,
      ...flat.layers.map((layer) => ({ ...layer, layout: { ...layer.layout, visibility: 'none' } }) as LayerSpecification),
    ],
  };
}

function buildMap(file: LandFile, routes: Routes, prefix: '' | typeof FLAT, place: (p: Position) => Position): Pick<StyleSpecification, 'sources' | 'layers'> {
  const isFlat = prefix === FLAT;
  const ring = (encoded: number[]) => decodeRing(encoded).map(place);
  const fills = (polygons: Position[][][]): FeatureCollection<Polygon> => ({
    type: 'FeatureCollection',
    features: polygons.map((coordinates) => ({ type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates } })),
  });
  const coast: Feature<MultiLineString> = {
    type: 'Feature',
    properties: {},
    geometry: { type: 'MultiLineString', coordinates: file.land.flat().flatMap((r) => coastline(decodeRing(r))).map((line) => line.map(place)) },
  };
  const placed = (all: Routes): Routes => ({
    ...all,
    features: all.features.map((f) => ({ ...f, geometry: { ...f.geometry, coordinates: f.geometry.coordinates.map((line) => line.map(place)) } })),
  });
  const world = [[-180, -90], [180, -90], [180, 90], [-180, 90], [-180, -90]].map(place);

  const source = `${prefix}routes`;
  const line = (id: string, kind: 'solid' | 'broken', paint: LineLayerSpecification['paint']): LineLayerSpecification => ({
    id: prefix + id,
    type: 'line',
    source: kind === 'broken' ? DASHES : source,
    filter: [kind === 'solid' ? '==' : '!=', ['get', 'certainty'], 'documented'],
    layout: { 'line-join': 'round', ...(kind === 'broken' && { 'line-cap': ['match', ['get', 'certainty'], 'conjectural', 'round', 'butt'] }) },
    paint: { 'line-color': colorExpression, ...(kind === 'broken' && { 'line-dasharray': dashExpression }), ...paint },
  });
  const base = { 'line-width': byStatus({ ...WIDTH, playing: WIDTH.faded }), 'line-opacity': byStatus({ ...OPACITY, selected: 0, playing: OPACITY.faded }) };
  const selected = { 'line-width': WIDTH.selected, 'line-opacity': only({ selected: OPACITY.selected }) };

  return {
    sources: {
      ...(isFlat && { [`${prefix}sea`]: { type: 'geojson', data: fills([[world]]) } }),
      [`${prefix}land`]: { type: 'geojson', data: fills(file.land.map((p) => p.map(ring))) },
      [`${prefix}ice`]: { type: 'geojson', data: fills(file.iceShelves.map((p) => p.map(ring))) },
      [`${prefix}coast`]: { type: 'geojson', data: coast },
      [source]: { type: 'geojson', data: placed(routes), tolerance: 0.1 },
      ...(isFlat && { [DASHES]: { type: 'geojson', data: placed(withoutRetraced(routes)), tolerance: 0.1 } }),
    },
    layers: [
      ...(isFlat ? [{ id: `${prefix}sea`, type: 'fill', source: `${prefix}sea`, paint: { 'fill-color': COLOR.sea, 'fill-antialias': false } } as const] : []),
      { id: `${prefix}land`, type: 'fill', source: `${prefix}land`, paint: { 'fill-color': COLOR.land, 'fill-antialias': false } },
      { id: `${prefix}ice`, type: 'fill', source: `${prefix}ice`, paint: { 'fill-color': COLOR.ice, 'fill-antialias': false } },
      { id: `${prefix}coast`, type: 'line', source: `${prefix}coast`, paint: { 'line-color': COLOR.coast, 'line-width': 0.6 } },
      line('routes-solid', 'solid', base),
      // Dashed legs are native on the flat map only; GlobeRoutes explains why.
      ...(isFlat ? [line('routes-broken', 'broken', base)] : []),
      {
        id: `${prefix}names`,
        type: 'symbol',
        source,
        minzoom: 2.2,
        layout: {
          'symbol-placement': 'line',
          'symbol-spacing': 420,
          'text-field': ['get', 'leader'],
          'text-font': FONT,
          'text-size': 13,
          'text-offset': [0, -0.9],
        },
        paint: { 'text-color': COLOR.text, 'text-halo-color': COLOR.sea, 'text-halo-width': 1.6, 'text-opacity': only({ normal: 1 }) },
      },
      {
        id: `${prefix}selected-casing`,
        type: 'line',
        source,
        layout: { 'line-join': 'round' },
        paint: { 'line-color': CASING_COLOR, 'line-width': CASING_WIDTH, 'line-opacity': only({ selected: 1 }) },
      },
      line('selected-solid', 'solid', selected),
      ...(isFlat ? [line('selected-broken', 'broken', selected)] : []),
      {
        id: `${prefix}direction`,
        type: 'symbol',
        source,
        filter: ofExpedition(undefined),
        layout: { 'symbol-placement': 'line', 'symbol-spacing': 110, 'icon-image': 'arrow', 'icon-allow-overlap': true, 'icon-ignore-placement': true },
        paint: { 'icon-opacity': only({ selected: 1 }) },
      },
    ],
  };
}

/** Drawn here rather than shipped as a sprite: one shape does not justify one. */
export function drawArrow(): ImageData {
  const size = 32;
  const canvas = Object.assign(document.createElement('canvas'), { width: size, height: size });
  const c = canvas.getContext('2d')!;
  c.lineWidth = 4;
  c.strokeStyle = CASING_COLOR;
  c.fillStyle = COLOR.text;
  c.lineJoin = 'round';
  c.beginPath();
  c.moveTo(10, 7);
  c.lineTo(25, 16);
  c.lineTo(10, 25);
  c.closePath();
  c.stroke();
  c.fill();
  return c.getImageData(0, 0, size, size);
}
