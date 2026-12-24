import { expect, it } from 'vitest';
import { alongRiver, riverMap, simplify } from '../scripts/river-route.ts';

// A main river running east with a bend, and a tributary whose mapped end stops just short of it.
const main = [[0, 0], [1, 0.5], [2, 0], [3, 0]];
const tributary = [[2, 1], [2, 0.03]];
const rivers = riverMap([main, tributary]);

it('follows the river between two places near it, in either direction', () => {
  expect(alongRiver(rivers, [0.05, 0.05], [3, 0.1])).toEqual(main);
  expect(alongRiver(rivers, [3, 0.1], [0.05, 0.05])).toEqual(main.toReversed());
});

it('crosses the small gap at a confluence', () => {
  expect(alongRiver(rivers, [2, 1], [3, 0])).toEqual([[2, 1], [2, 0.03], [2, 0], [3, 0]]);
});

it('gives up when no river passes near', () => {
  expect(alongRiver(rivers, [0, 0], [3, 5])).toBeUndefined();
});

it('drops only the points that do not bend the line', () => {
  expect(simplify([[0, 0], [0.5, 0.001], [1, 0], [1, 1]], 1)).toEqual([[0, 0], [1, 0], [1, 1]]);
});
