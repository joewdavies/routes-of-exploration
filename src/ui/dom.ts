import { formatYears } from '../data/format.ts';
import { lang } from '../i18n.ts';
import type { ExpeditionSummary } from '../data/types.ts';

type Child = Node | string | undefined | false;
type Props = Record<string, string | boolean | undefined | ((event: Event) => unknown)>;

/** Creates an element. `on…` props become listeners; `true` sets an empty attribute; `false` and undefined are skipped. */
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, props: Props = {}, ...children: Child[]): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  for (const [name, value] of Object.entries(props)) {
    if (typeof value === 'function') element.addEventListener(name.slice(2), value);
    else if (value !== undefined && value !== false) element.setAttribute(name, value === true ? '' : value);
  }
  element.append(...children.filter((c): c is Node | string => c !== undefined && c !== false));
  return element;
}

/** A short piece of route, in an era's colour or as a sample of a line style. */
export function swatch(kind: 'documented' | 'approximate' | 'conjectural', color?: string): HTMLElement {
  const span = h('span', { class: `swatch ${kind}`, 'aria-hidden': 'true' });
  if (color) span.style.color = color;
  return span;
}

/** A line drawing on a 24 by 24 grid, in the colour of the text beside it. */
export function icon(d: string): SVGSVGElement {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('class', 'icon');
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  path.setAttribute('d', d);
  svg.append(path);
  return svg;
}

/** "James Cook, 1768–1771", with the years kept on one line. */
export const byline = (e: ExpeditionSummary): HTMLElement => h('span', {}, `${e.leader}, `, h('span', { class: 'years' }, formatYears(e, lang)));
