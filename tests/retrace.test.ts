import { describe, expect, it } from 'vitest';
import type { Certainty, Routes } from '../src/data/types.ts';
import { withoutRetraced } from '../src/geo/retrace.ts';

const leg = (id: number, certainty: Certainty, line: number[][], expedition = 0): Routes['features'][number] => ({
  type: 'Feature', id, properties: { expedition, leader: '', certainty, mode: 'sea', startYear: 1431, beyond: [] },
  geometry: { type: 'MultiLineString', coordinates: [line] },
});
const lines = (...features: Routes['features']) => withoutRetraced({ type: 'FeatureCollection', features }).features.map((f) => f.geometry.coordinates);

describe('withoutRetraced', () => {
  it('draws a way back by the same line once, and keeps what differs', () => {
    expect(lines(leg(0, 'approximate', [[0, 0], [1, 0], [2, 0]]), leg(1, 'approximate', [[3, 0], [2, 0], [1, 0], [1, 5]]))).toEqual([
      [[[0, 0], [1, 0], [2, 0]]],
      [[[3, 0], [2, 0]], [[1, 0], [1, 5]]],
    ]);
  });
  it('keeps the most certain version', () => {
    expect(lines(leg(0, 'conjectural', [[0, 0], [1, 0]]), leg(1, 'approximate', [[1, 0], [0, 0]]))).toEqual([[], [[[1, 0], [0, 0]]]]);
  });
  it('leaves other expeditions alone, and sees through the antimeridian', () => {
    expect(lines(leg(0, 'approximate', [[179, 0], [181, 0]]), leg(1, 'approximate', [[-179, 0], [179, 0]]))[1]).toEqual([]);
    expect(lines(leg(0, 'approximate', [[0, 0], [1, 0]]), leg(1, 'approximate', [[0, 0], [1, 0]], 1))[1]).toHaveLength(1);
  });
});
