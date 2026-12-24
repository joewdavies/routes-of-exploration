import type { Position } from 'geojson';

/**
 * The flat map is an equidistant cylindrical projection: distances are true along every meridian and
 * along 40 degrees north and south, and both poles are on the map. (Mercator is true at the equator
 * only, swells the polar regions and never reaches the poles.) East-west distances still stretch
 * towards the poles, which are lines rather than points; only a globe avoids that.
 *
 * MapLibre can draw flat maps in Mercator only. All our data is bundled, so we shift every latitude to
 * the one that Mercator draws at the height we want.
 */
const TRUE_LATITUDE = 40;
const STRETCH = 1 / Math.cos((TRUE_LATITUDE * Math.PI) / 180);

/** Height of the whole map, pole to pole, for a width of 1. */
export const FLAT_HEIGHT = STRETCH / 2;

/** Position on the map, as a fraction of its width; the equator is at 0.5. */
export const flatPoint = ([lon, lat]: Position): [number, number] => [(lon + 180) / 360, 0.5 - (lat * STRETCH) / 360];

/** The longitude and latitude to give MapLibre for a place on the flat map. */
export const shiftForFlat = ([lon, lat]: Position): [number, number] => [
  lon,
  (Math.atan(Math.sinh((lat * STRETCH * Math.PI) / 180)) * 180) / Math.PI,
];
