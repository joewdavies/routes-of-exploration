import { describe, expect, it } from 'vitest';
import { placeLabels } from '../src/geo/labels.ts';

const area = { left: 0, top: 0, right: 400, bottom: 300 };
const at = (x: number, y: number) => ({ x, y, width: 80, height: 20 });

describe('placeLabels', () => {
  it('prefers the right, and turns away from an edge', () => {
    expect(placeLabels([at(100, 100), at(380, 100)], area, [])).toEqual(['right', 'left']);
  });
  it('drops a label that has no free side, never an earlier one', () => {
    const crowd = [at(200, 150), at(203, 153), at(206, 156), at(209, 159), at(212, 162), at(215, 165)];
    const sides = placeLabels(crowd, area, []);
    expect(sides[0]).toBeDefined();
    expect(sides).toContain(undefined);
  });
  it('keeps the previous side while it is free', () => {
    expect(placeLabels([at(200, 150)], area, ['above'])).toEqual(['above']);
  });
  it('skips points behind the horizon', () => {
    expect(placeLabels([undefined, at(100, 100)], area, [])).toEqual([undefined, 'right']);
  });
});
