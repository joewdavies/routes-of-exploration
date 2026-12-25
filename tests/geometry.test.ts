import { describe, expect, it } from 'vitest';
import { cameraOf, facing, roll, seen } from '../src/geo/roll.ts';
import { oceanLines, oceanPoint, tilt, untilt } from '../src/geo/ocean.ts';
import { flatToScreen, pick, toScreen, type GlobeView } from '../src/geo/pick.ts';
import { buildRibbon, FLOATS_PER_VERTEX } from '../src/geo/ribbon.ts';
import { coastline, decodeRing, encodeRing, simplify } from '../src/geo/rings.ts';
import { angle, distanceKm, greatCircle, splitAtLatitude, toLonLat, toVec, unwrap } from '../src/geo/sphere.ts';

describe('sphere', () => {
  it('round-trips coordinates', () => {
    const [lon, lat] = toLonLat(toVec([170.25, -77.5]));
    expect(lon).toBeCloseTo(170.25);
    expect(lat).toBeCloseTo(-77.5);
  });

  it('measures distance across the antimeridian', () => {
    expect(distanceKm([179.5, 0], [-179.5, 0])).toBeCloseTo(111.2, 1);
  });

  it('samples great circles with exact ends, including to the pole', () => {
    const path = greatCircle([-163, -85], [-163, -90], 0.5);
    expect(path[0]).toEqual([-163, -85]);
    expect(path.at(-1)).toEqual([-163, -90]);
    expect(path).toHaveLength(11);
    for (const [lon] of path) expect(lon).toBeCloseTo(-163);
  });

  it('handles a repeated point', () => {
    expect(greatCircle([5, 5], [5, 5], 1)).toEqual([[5, 5], [5, 5]]);
  });

  it('unwraps across the antimeridian in both directions', () => {
    const lons = unwrap([[170, 0], [-175, 0], [-160, 0], [175, 0]]).map((p) => p[0]);
    expect(lons).toEqual([170, 185, 200, 175]);
  });

  it('splits at a latitude, keeping order, ends and the shared cut point', () => {
    const pieces = splitAtLatitude([[0, 84], [10, 86], [20, 90], [30, 84]], 85);
    expect(pieces.map((p) => p.beyond)).toEqual([false, true, false]);
    expect(pieces[0].points).toEqual([[0, 84], [5, 85]]);
    expect(pieces[1].points[0]).toEqual([5, 85]);
    expect(pieces[1].points).toContainEqual([20, 90]);
    expect(pieces[2].points[0]).toEqual(pieces[1].points.at(-1));
    expect(pieces[2].points.at(-1)).toEqual([30, 84]);
  });
});

describe('rings', () => {
  it('encodes and decodes within the grid', () => {
    const ring = [[-179.996, 10.004], [12.34, -5.67], [12.34, -5.67], [0, 0]];
    expect(decodeRing(encodeRing(ring))).toEqual([[-180, 10], [12.34, -5.67], [0, 0]]);
  });

  it('simplifies away points on a line but keeps corners', () => {
    expect(simplify([[0, 0], [1, 0], [2, 0], [2, 2], [0, 0]], 0.01)).toEqual([[0, 0], [2, 0], [2, 2], [0, 0]]);
  });

  it('drops the edges that close Antarctica along the antimeridian and the pole', () => {
    const lines = coastline([[-180, -80], [0, -70], [180, -80], [180, -90], [-180, -90], [-180, -80]]);
    expect(lines).toEqual([[[-180, -80], [0, -70], [180, -80]]]);
  });
});

describe('ribbon', () => {
  const pairs = (vertices: number[]) => vertices.length / FLOATS_PER_VERTEX / 2;

  it('is continuous over the pole and carries distance', () => {
    const { vertices, indices } = buildRibbon([greatCircle([0, 88], [180, 88], 1)]);
    expect(pairs(vertices)).toBe(5);
    expect(indices).toHaveLength(4 * 6);
    expect(vertices.at(-1)).toBeCloseTo(angle(toVec([0, 88]), toVec([180, 88])));
    expect(vertices.every(Number.isFinite)).toBe(true);
  });

  it('starts a new strip at a hairpin instead of a spike', () => {
    const { vertices, indices } = buildRibbon([[[0, 0], [10, 0], [0, 0.1]]]);
    expect(pairs(vertices)).toBe(4);
    expect(indices).toHaveLength(2 * 6);
  });

  it('keeps an exact out-and-back finite', () => {
    const { vertices } = buildRibbon([[[0, 0], [10, 0], [0, 0]]]);
    expect(vertices.every(Number.isFinite)).toBe(true);
  });
});

describe('picking', () => {
  // Orthographic look at 0N 0E: x and y pass straight through, z > 0 is the near side.
  const view: GlobeView = {
    matrix: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1],
    clippingPlane: [0, 0, 1, 0],
    width: 200,
    height: 200,
  };
  const line = (id: number, ...points: [number, number][]) => ({ id, lines: [points.map(toVec)] });

  it('projects to pixels and hides the far side', () => {
    expect(toScreen(view, toVec([0, 0]))).toEqual([100, 100]);
    expect(toScreen(view, toVec([180, 0]))).toBeUndefined();
  });

  it('returns near-side hits, nearest first', () => {
    const near = line(1, [-10, 1], [10, 1]);
    const nearer = line(2, [-10, 0], [10, 0]);
    const far = line(3, [170, 0], [-170, 0]);
    expect(pick((p) => toScreen(view, p), [near, nearer, far], [100, 100], 22)).toEqual([2, 1]);
  });

  it('rotates the flat map with its bearing', () => {
    // Bearing 90 puts east at the top.
    const [x, y] = flatToScreen({ centre: [0.5, 0.5], origin: [100, 100], worldSize: 1000, bearing: 90 }, [0.51, 0.5]);
    expect(x).toBeCloseTo(100);
    expect(y).toBeCloseTo(90);
  });
});

describe('ocean map', () => {
  it('agrees with PROJ', () => {
    // +proj=spilhaus +R=1 in PROJ 9.8.1, whose square runs from -1.8540747 to 1.8540747.
    const reference = [[0, 0, -0.620558, 0.318451], [151.2, -33.9, 0.494594, -0.256251], [-70, -52, -0.356354, -0.748395], [-100, 40, -1.801882, 1.172418], [180, 65, -0.67402, 1.853154], [0, -90, -0.018572, -0.369255], [0, 90, -0.720297, 1.413059], [112, 35, 0.543087, 1.539538]];
    for (const [lon, lat, x, y] of reference) {
      const [u, v] = oceanPoint([lon, lat]);
      expect(u).toBeCloseTo(0.5 + x / 3.7081494, 5);
      expect(v).toBeCloseTo(0.5 - y / 3.7081494, 5);
    }
  });
  it('keeps a crossing of the Pacific whole', () => {
    expect(oceanLines([[-80, -5], [-120, -10], [-160, -15], [170, -20], [150, -25]])).toHaveLength(1);
  });
  it('cuts a line across America at the edges of the square, without a jump', () => {
    const lines = oceanLines([[-75, 40], [-100, 40], [-122, 40]]);
    expect(lines).toHaveLength(2);
    for (const [x, y] of [lines[0].at(-1)!, lines[1][0]]) expect(Math.min(x, y, 1 - x, 1 - y)).toBeCloseTo(0, 6);
    for (const line of lines) for (let i = 1; i < line.length; i++) expect(Math.hypot(line[i][0] - line[i - 1][0], line[i][1] - line[i - 1][1])).toBeLessThan(0.2);
  });
});

describe('rolling the globe', () => {
  it('goes from centre and bearing to axes and back', () => {
    const { center, bearing } = cameraOf(facing([-150, -72], 35));
    expect(center[0]).toBeCloseTo(-150);
    expect(center[1]).toBeCloseTo(-72);
    expect(bearing).toBeCloseTo(35);
  });
  it('keeps the grabbed place under the pointer', () => {
    const axes = facing([20, -80], 0);
    const place = toVec([60, -75]);
    const to = seen(axes, toVec([-100, -78]));
    seen(roll(axes, seen(axes, place), to), place).forEach((n, i) => expect(n).toBeCloseTo(to[i]));
  });
  it('comes out on the far side of the pole, turned round', () => {
    const axes = facing([20, -80], 0);
    const { center, bearing } = cameraOf(roll(axes, seen(axes, toVec([-160, -80])), [0, 0, 1]));
    expect(center[0]).toBeCloseTo(-160);
    expect(center[1]).toBeCloseTo(-80);
    expect(Math.abs(bearing)).toBeCloseTo(180);
  });
});

it('finds the way back from the tilted globe of the ocean map', () => {
  for (const p of [[0, 0], [-157, 21], [178, -41], [30, 89.9], [-68, -55]]) {
    untilt(tilt(p)).forEach((n, i) => expect(n).toBeCloseTo(toVec(p)[i], 9));
  }
});
