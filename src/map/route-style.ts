import type { ExpressionSpecification } from 'maplibre-gl';
import type { Certainty } from '../data/types.ts';

/**
 * One definition of how routes look, used by both the native line layers (as expressions) and the
 * polar WebGL layer (as numbers). Keeping them together is what keeps the seam invisible.
 */
export type Status = 'normal' | 'selected' | 'faded' | 'hidden';

export const WIDTH: Record<Status, number> = { normal: 1.6, selected: 3, faded: 1.2, hidden: 0 };
export const OPACITY: Record<Status, number> = { normal: 0.7, selected: 1, faded: 0.18, hidden: 0 };
export const CASING_WIDTH = 7;
export const CASING_COLOR = '#fbfaf7';

/** On and off lengths in line widths. A zero-length dash with a round cap is a dot. */
export const DASH: Record<Certainty, [number, number]> = { documented: [1, 0], approximate: [3, 2], conjectural: [0, 2.2] };

/** First year of each era and its colour, oldest first. Placeholder palette until the design milestone. */
export const ERAS: { from: number; color: string }[] = [
  { from: -5000, color: '#c98a00' },
  { from: 1400, color: '#c9502b' },
  { from: 1600, color: '#a82a6d' },
  { from: 1800, color: '#5b3a9e' },
  { from: 1900, color: '#123a6b' },
];

export const eraColor = (year: number): string => ERAS.findLast((e) => year >= e.from)?.color ?? ERAS[0].color;

export const colorExpression: ExpressionSpecification = [
  'step', ['get', 'startYear'], ERAS[0].color, ...ERAS.slice(1).flatMap((e) => [e.from, e.color]),
] as unknown as ExpressionSpecification;

export const dashExpression: ExpressionSpecification = [
  'match', ['get', 'certainty'], 'conjectural', ['literal', DASH.conjectural], ['literal', DASH.approximate],
];

export const byStatus = (values: Record<Status, number>): ExpressionSpecification => [
  'match', ['coalesce', ['feature-state', 'status'], 'normal'],
  'selected', values.selected, 'faded', values.faded, 'hidden', values.hidden, values.normal,
];
