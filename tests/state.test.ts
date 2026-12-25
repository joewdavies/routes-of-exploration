import { describe, expect, it } from 'vitest';
import { eraOf } from '../src/data/eras.ts';
import { formatDate, formatYears } from '../src/data/format.ts';
import type { ExpeditionSummary } from '../src/data/types.ts';
import { boundingCap, globeRadius, zoomForGlobeRadius } from '../src/geo/cap.ts';
import { FLAT_HEIGHT, flatPoint } from '../src/geo/flat.ts';
import { PLANES, toLngLat } from '../src/geo/plane.ts';
import { buildJourney } from '../src/geo/journey.ts';
import { search } from '../src/state/search.ts';
import { EMPTY, fromUrl, toUrl, type State } from '../src/state/state.ts';

const make = (id: string, extra: Partial<ExpeditionSummary>): ExpeditionSummary => ({
  id, name: id, leader: '', people: [], ships: [], startYear: 1800, endYear: 1801, regions: [], modes: ['sea'], places: [], focus: [0, 0], ...extra,
});
const index = [
  make('ross', { name: "Ross's Antarctic expedition", leader: 'James Clark Ross', ships: ['HMS Erebus', 'HMS Terror'], startYear: 1839, regions: ['antarctic'] }),
  make('franklin', { leader: 'John Franklin', ships: ['HMS Erebus', 'HMS Terror'], startYear: 1845, regions: ['arctic'], modes: ['sea', 'ice'] }),
  make('hokulea', { name: 'Hōkūleʻa', leader: 'Mau Piailug', startYear: 1976, regions: ['pacific'], places: ['Papeʻete'] }),
  make('xuanzang', { leader: 'Xuánzàng', startYear: 629, regions: ['asia'], modes: ['land'] }),
];
const ids = (patch: Partial<State>) => search(index, { ...EMPTY, ...patch }).map((r) => r.expedition.id);

describe('search', () => {
  it('returns everything, oldest first, without filters', () => {
    expect(ids({})).toEqual(['xuanzang', 'ross', 'franklin', 'hokulea']);
  });
  it('finds explorers, ships and places, ignoring accents and case', () => {
    expect(ids({ query: 'EREBUS' })).toEqual(['ross', 'franklin']);
    expect(ids({ query: 'hokulea' })).toEqual(['hokulea']);
    expect(ids({ query: 'xuanzang' })).toEqual(['xuanzang']);
    expect(ids({ query: 'papeete' })).toEqual(['hokulea']);
  });
  it('needs every word, across fields', () => {
    expect(ids({ query: 'ross terror' })).toEqual(['ross']);
    expect(ids({ query: 'ross papeete' })).toEqual([]);
    expect(ids({ query: 'Ross, James & Clark' })).toEqual(['ross']);
  });
  it('puts expeditions named after the search before those that only pass a place of that name', () => {
    const voyages = [
      make('tasman', { startYear: 1642, places: ['Cook Strait'] }),
      make('columbus', { name: 'Across the Atlantic', startYear: 1492 }),
      ...index,
      make('cook', { leader: 'James Cook', startYear: 1768 }),
    ];
    const first = (query: string) => search(voyages, { ...EMPTY, query }).map((r) => r.expedition.id);
    expect(first('cook')).toEqual(['cook', 'tasman']);
    expect(first('ross')).toEqual(['ross', 'columbus']);
  });
  it('forgives typing mistakes, but only if the search matches nothing as typed', () => {
    expect(ids({ query: 'frsnklin' })).toEqual(['franklin']);
    expect(ids({ query: 'xaunzang' })).toEqual(['xuanzang']);
    expect(ids({ query: 'erbus' })).toEqual(['ross', 'franklin']);
    expect(ids({ query: 'frsnk' })).toEqual(['franklin']);
    expect(ids({ query: 'james erebuss' })).toEqual(['ross']);
    expect(ids({ query: 'zzzzz' })).toEqual([]);
    const polo = [make('polo', { leader: 'Marco Polo' }), make('other', { places: ['Markovo'] })];
    expect(search(polo, { ...EMPTY, query: 'marko polo' }).map((r) => r.expedition.id)).toEqual(['polo']);
    expect(ids({ query: 'franklin', regions: ['asia'] })).toEqual([]);
  });
  it('explains matches that the title does not show', () => {
    const [ross] = search(index, { ...EMPTY, query: 'terror' });
    expect(ross.reason).toBe('HMS Terror');
    expect(search(index, { ...EMPTY, query: 'ross' })[0].reason).toBeUndefined();
  });
  it('combines filters: any within one, all across several', () => {
    expect(ids({ eras: ['1800'] })).toEqual(['ross', 'franklin']);
    expect(ids({ regions: ['arctic', 'asia'] })).toEqual(['xuanzang', 'franklin']);
    expect(ids({ eras: ['1800'], modes: ['ice'] })).toEqual(['franklin']);
  });
});

describe('URL', () => {
  it('round-trips the whole state', () => {
    const state: State = { selected: 'ross', query: 'erebus & terror', eras: ['1800', '1900'], regions: ['arctic'], modes: ['ice'], view: 'ocean', names: true, relief: true, at: { lat: -77.5, lon: 166.25, zoom: 3.5, bearing: -90 } };
    expect(fromUrl(toUrl(state), index)).toEqual(state);
    expect(toUrl(EMPTY)).toBe('');
  });
  it('keeps the place looked at short, and ignores one that makes no sense', () => {
    expect(toUrl({ ...EMPTY, at: { lat: 51.47751, lon: -0.0004, zoom: 4.25678, bearing: 0.2 } })).toBe('?at=51.478,0,4.26');
    for (const at of ['', '1', '1,2', 'a,b,c', '95,0,3', '0,0,99', '0,0,3,x']) expect(fromUrl(`?at=${at}`, index).at).toBeUndefined();
  });
  it('ignores values it does not know', () => {
    expect(fromUrl('?expedition=nope&era=1800,x&region=moon&mode=&map=cube', index)).toEqual({ ...EMPTY, eras: ['1800'] });
  });
});

describe('labels', () => {
  it('formats partial dates and BCE years', () => {
    expect(formatDate('1911-12-14', 'en')).toBe('14 December 1911');
    expect(formatDate('1911-12', 'en')).toBe('December 1911');
    expect(formatDate('-0325', 'en')).toBe('325 BCE');
    expect(formatYears({ startYear: 1839, endYear: 1843 }, 'en')).toBe('1839–1843');
    expect(formatYears({ startYear: -326, endYear: -324 }, 'en')).toBe('326–324 BCE');
    expect(formatYears({ startYear: 1976, endYear: 1976 }, 'en')).toBe('1976');
  });
  it('writes dates the way each language does', () => {
    expect(formatDate('1911-12-01', 'fr')).toBe('1er décembre 1911');
    expect(formatDate('1911-12-14', 'de')).toBe('14. Dezember 1911');
    expect(formatDate('1911-12-14', 'es')).toBe('14 de diciembre de 1911');
    expect(formatDate('1700-02-29', 'fr')).toBe('29 février 1700');
    expect(formatYears({ startYear: -326, endYear: -324 }, 'de')).toBe('326–324 v.\u00a0Chr.');
  });
  it('puts years in eras', () => {
    expect([-325, 1399, 1400, 1799, 1911].map((y) => eraOf(y).id)).toEqual(['before-1400', 'before-1400', '1400', '1600', '1900']);
  });
});

describe('boundingCap', () => {
  it('centres routes across the antimeridian and over a pole', () => {
    const pacific = boundingCap([[170, 0], [-170, 0]]);
    expect(Math.abs(pacific.center[0])).toBeGreaterThan(179);
    expect(pacific.radius).toBeCloseTo((10 * Math.PI) / 180, 2);
    const pole = boundingCap([[0, -80], [90, -80], [180, -80], [-90, -80]]);
    expect(pole.center[1]).toBeLessThan(-89);
  });
  it('gives the zoom for a globe size', () => {
    expect(zoomForGlobeRadius(512 / (2 * Math.PI), 0, 85)).toBeCloseTo(0);
    expect(zoomForGlobeRadius(100, 90, 85)).toBe(zoomForGlobeRadius(100, 85, 85));
  });
});

describe('flat map', () => {
  it('spaces latitudes evenly, poles included', () => {
    const y = (lat: number) => flatPoint([0, lat])[1];
    expect(y(0) - y(10)).toBeCloseTo(y(80) - y(90));
    expect(y(-90) - y(90)).toBeCloseTo(FLAT_HEIGHT);
  });
  it('is true to scale along 40 degrees', () => {
    const [x0, y0] = flatPoint([0, 40]);
    const [x1, y1] = flatPoint([1, 41]);
    expect((x1 - x0) / (y0 - y1)).toBeCloseTo(Math.cos((40 * Math.PI) / 180));
  });
  it('hands Mercator the place it draws at that height', () => {
    const [, lat] = toLngLat(PLANES.flat.point([0, -78]));
    const mercatorY = 0.5 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / (2 * Math.PI);
    expect(mercatorY).toBeCloseTo(flatPoint([0, -78])[1]);
  });
});

describe('globeRadius', () => {
  const [size, distance] = [200, 1200];
  it('fits the whole globe by its visible edge', () => {
    const radius = globeRadius(size, distance, Math.PI);
    expect((distance * radius) / Math.sqrt((distance + radius) ** 2 - radius ** 2)).toBeCloseTo(size);
  });
  it('fits a small cap by its projected edge', () => {
    const radius = globeRadius(size, distance, 0.2);
    expect((distance * radius * Math.sin(0.2)) / (distance + radius * (1 - Math.cos(0.2)))).toBeCloseTo(size);
    expect(radius).toBeGreaterThan(globeRadius(size, distance, 0.5));
  });
});

describe('journey', () => {
  const journey = buildJourney([
    [{ lon: 0, lat: 0, stop: true }, { lon: 10, lat: 0 }],
    [{ lon: 10, lat: 0 }, { lon: 40, lat: 0, stop: true }],
  ]);
  it('starts and ends at the ends', () => {
    expect(journey.moment(0)).toMatchObject({ head: [0, 0], stop: 0, travelled: [0, 0] });
    expect(journey.moment(journey.seconds)).toMatchObject({ head: [40, 0], stop: 1 });
  });
  it('gives an arrival its own moment before following another party', () => {
    const start = { lon: 0, lat: 0, stop: true };
    const split = buildJourney([[start, { lon: 10, lat: 0, stop: true }], [start, { lon: -10, lat: 0, stop: true }]]);
    const [, arrival, restart] = split.stops;
    expect(restart.at).toBeGreaterThan(arrival.at);
    expect(split.moment(arrival.at)).toMatchObject({ head: [10, 0], stop: 1 });
    expect(split.moment(split.seconds)).toMatchObject({ head: [-10, 0], stop: 3 });
  });
  it('moves the view across a gap without a leap, and shows nobody travelling there', () => {
    const gap = buildJourney([[{ lon: 160, lat: 0, stop: true }, { lon: 170, lat: 0, stop: true }], [{ lon: -100, lat: 60, stop: true }, { lon: -90, lat: 60, stop: true }]]);
    const [, arrival, restart] = gap.stops;
    const crossing = Array.from({ length: 101 }, (_, i) => gap.moment(arrival.at + ((restart.at - arrival.at) * i) / 100));
    expect(crossing[60]).toMatchObject({ head: undefined, stop: 1 });
    crossing.slice(1).forEach(({ view }, i) => {
      // The short way, over the antimeridian.
      const east = (view[0] - crossing[i].view[0] + 360) % 360;
      expect(east).toBeLessThan(3);
      expect(view[1]).toBeGreaterThanOrEqual(crossing[i].view[1]);
    });
    expect(gap.moment(restart.at)).toMatchObject({ head: [-100, 60], stop: 2 });
  });
  it('moves by distance, leg by leg', () => {
    const half = journey.moment(journey.seconds / 2);
    expect(half.head![0]).toBeCloseTo(20, 0);
    expect(half.travelled[0]).toBeCloseTo((10 * Math.PI) / 180);
    expect(half.travelled[1]).toBeCloseTo((10 * Math.PI) / 180);
    expect(half.stop).toBe(0);
  });
});
