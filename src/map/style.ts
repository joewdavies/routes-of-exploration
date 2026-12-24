import type { FilterSpecification, LineLayerSpecification, StyleSpecification } from 'maplibre-gl';
import latin from '@fontsource-variable/familjen-grotesk/files/familjen-grotesk-latin-wght-normal.woff2?url';
import latinExtended from '@fontsource-variable/familjen-grotesk/files/familjen-grotesk-latin-ext-wght-normal.woff2?url';
import type { Feature, FeatureCollection, MultiLineString, Polygon } from 'geojson';
import type { Routes } from '../data/types.ts';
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

/** The part of every route that a Mercator source can hold. */
export const withoutPoles = (routes: Routes): Routes => ({
  ...routes,
  features: routes.features.map((f) => ({
    ...f,
    geometry: { ...f.geometry, coordinates: f.geometry.coordinates.filter((_, i) => !f.properties.beyond.includes(i)) },
  })),
});

export function buildStyle(file: LandFile, routes: Routes): StyleSpecification {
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
      // Dashed legs are native on the flat map only; GlobeRoutes explains why.
      visibility: kind === 'solid' ? 'visible' : 'none',
      ...(kind === 'broken' && { 'line-cap': ['match', ['get', 'certainty'], 'conjectural', 'round', 'butt'] }),
    },
    paint: { 'line-color': colorExpression, ...(kind === 'broken' && { 'line-dasharray': dashExpression }), ...paint },
  });
  const base = { 'line-width': byStatus({ ...WIDTH, playing: WIDTH.faded }), 'line-opacity': byStatus({ ...OPACITY, selected: 0, playing: OPACITY.faded }) };
  const selected = { 'line-width': WIDTH.selected, 'line-opacity': only({ selected: OPACITY.selected }) };

  return {
    version: 8,
    projection: { type: 'globe' },
    'font-faces': {
      [FONT[0]]: [
        { url: latin, 'unicode-range': ['U+0000-00FF', 'U+0131', 'U+0152-0153', 'U+02BB-02BC', 'U+02C6', 'U+02DA', 'U+02DC', 'U+2000-206F'] },
        { url: latinExtended, 'unicode-range': ['U+0100-0130', 'U+0132-0151', 'U+0154-02BA', 'U+1E00-1E9F', 'U+1EF2-1EFF'] },
      ],
    },
    sources: {
      land: { type: 'geojson', data: fills(file.land) },
      ice: { type: 'geojson', data: fills(file.iceShelves) },
      coast: { type: 'geojson', data: coast },
      routes: { type: 'geojson', data: withoutPoles(routes), tolerance: 0.1 },
    },
    layers: [
      { id: 'sea', type: 'background', paint: { 'background-color': COLOR.sea } },
      { id: 'land', type: 'fill', source: 'land', paint: { 'fill-color': COLOR.land, 'fill-antialias': false } },
      { id: 'ice', type: 'fill', source: 'ice', paint: { 'fill-color': COLOR.ice, 'fill-antialias': false } },
      { id: 'coast', type: 'line', source: 'coast', paint: { 'line-color': COLOR.coast, 'line-width': 0.6 } },
      line('routes-solid', 'solid', base),
      line('routes-broken', 'broken', base),
      {
        id: 'names',
        type: 'symbol',
        source: 'routes',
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
        id: 'selected-casing',
        type: 'line',
        source: 'routes',
        layout: { 'line-join': 'round' },
        paint: { 'line-color': CASING_COLOR, 'line-width': CASING_WIDTH, 'line-opacity': only({ selected: 1 }) },
      },
      line('selected-solid', 'solid', selected),
      line('selected-broken', 'broken', selected),
      {
        id: 'direction',
        type: 'symbol',
        source: 'routes',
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
