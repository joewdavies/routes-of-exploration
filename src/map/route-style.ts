import type { ExpressionSpecification } from 'maplibre-gl';
import { ERAS } from '../data/eras.ts';
import type { Certainty } from '../data/types.ts';

/**
 * One definition of how routes look, used by both the native line layers (as expressions) and the
 * polar WebGL layer (as numbers). Keeping them together is what keeps the seam invisible.
 */
export type Status = 'normal' | 'selected' | 'faded' | 'hidden' | 'playing';

export const WIDTH: Record<Status, number> = { normal: 1.7, selected: 3.2, faded: 1.2, hidden: 0, playing: 3.2 };
export const OPACITY: Record<Status, number> = { normal: 0.8, selected: 1, faded: 0.2, hidden: 0, playing: 1 };

/** Lengthwise or sideways. */
const PHONE = matchMedia('(pointer: coarse) and (max-width: 799px), (pointer: coarse) and (max-height: 500px)').matches;
/** On a phone, every route at once is a bright tangle. They are thinner and fainter until the view is closer. */
const QUIET = { width: 1.4, opacity: 0.6 };
/**
 * Zooms between which they regain their strength. Whole, because MapLibre only works these out at whole zooms.
 * shortcut: the same globe has a lower zoom near a pole, so routes stay quiet for longer there; use its size if that shows.
 */
const [QUIET_UNTIL, FULL_FROM] = [2, 3];

/** How the polar layer draws a route at this zoom. */
export function strokeOf(status: Status, zoom: number): { width: number; opacity: number } {
  const [width, opacity] = [WIDTH[status], OPACITY[status]];
  if (!PHONE || status !== 'normal') return { width, opacity };
  const t = Math.max(0, Math.min(1, (zoom - QUIET_UNTIL) / (FULL_FROM - QUIET_UNTIL)));
  return { width: QUIET.width + (width - QUIET.width) * t, opacity: QUIET.opacity + (opacity - QUIET.opacity) * t };
}

export const CASING_WIDTH = 7.5;
export const CASING_COLOR = '#0d2e36';

/** On and off lengths in line widths. A zero-length dash with a round cap is a dot. */
export const DASH: Record<Certainty, [number, number]> = { documented: [1, 0], approximate: [3, 2], conjectural: [0, 2.2] };

export const colorExpression = [
  'step', ['get', 'startYear'], ERAS[0].color, ...ERAS.slice(1).flatMap((e) => [e.from, e.color]),
] as unknown as ExpressionSpecification;

export const dashExpression: ExpressionSpecification = [
  'match', ['get', 'certainty'], 'conjectural', ['literal', DASH.conjectural], ['literal', DASH.approximate],
];

export const byStatus = (values: Record<Status, number>): ExpressionSpecification => [
  'match', ['coalesce', ['feature-state', 'status'], 'normal'],
  'selected', values.selected, 'faded', values.faded, 'hidden', values.hidden, 'playing', values.playing, values.normal,
];

/** The same for the native layers. */
export const byStatusAndZoom = (values: Record<Status, number>, of: keyof typeof QUIET): ExpressionSpecification =>
  PHONE ? ['interpolate', ['linear'], ['zoom'], QUIET_UNTIL, byStatus({ ...values, normal: QUIET[of] }), FULL_FROM, byStatus(values)] : byStatus(values);
