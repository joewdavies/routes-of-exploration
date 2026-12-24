/** Ember to ice. Checked for colour blindness and contrast against sea, land and panel; see PLAN.md. */
export const ERAS = [
  { id: 'before-1400', from: -Infinity, label: 'Before 1400', color: '#f4623f' },
  { id: '1400', from: 1400, label: '1400–1599', color: '#fba92c' },
  { id: '1600', from: 1600, label: '1600–1799', color: '#fff0a0' },
  { id: '1800', from: 1800, label: '1800–1899', color: '#7fd6dc' },
  { id: '1900', from: 1900, label: '1900 onwards', color: '#8d9bff' },
] as const;

export type Era = (typeof ERAS)[number];

export const eraOf = (year: number): Era => ERAS.findLast((e) => year >= e.from) ?? ERAS[0];
