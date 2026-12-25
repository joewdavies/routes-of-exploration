import { ERAS } from '../data/eras.ts';
import { h, icon, swatch } from './dom.ts';

const GLOBE = 'M3 12a9 9 0 1 0 18 0a9 9 0 1 0-18 0M3 12h18M12 3c-5 5-5 13 0 18M12 3c5 5 5 13 0 18';
const FOLDED_MAP = 'M3 6l6-2 6 2 6-2v14l-6 2-6-2-6 2zM9 4v14M15 6v14';
/** The three line styles the key explains. */
const LINE_STYLES = 'M3 5h18M3 12h4M10 12h4M17 12h4M3 19h.01M9 19h.01M15 19h.01M21 19h.01';

/** The way to zoom without a pinch or a wheel, and back to the opening view. */
export function buildView(container: HTMLElement, zoom: (levels: number) => void, home: () => void): void {
  const button = (label: string, d: string, onclick: () => void) => h('button', { type: 'button', 'aria-label': label, title: label, onclick }, icon(d));
  container.append(
    button('Zoom in', 'M12 5v14M5 12h14', () => zoom(1)),
    button('Zoom out', 'M5 12h14', () => zoom(-1)),
    button('Show the whole map', 'M4 11l8-7 8 7M6 10v10h12V10M10 20v-6h4v6', home),
  );
}

/** Projection switch and the key to the lines. */
export function buildTools(container: HTMLElement, onProjection: () => void): { setFlat: (flat: boolean) => void } {
  const projection = h('button', { type: 'button', class: 'tool', onclick: onProjection });
  const key = h('details', { class: 'key' },
    h('summary', { class: 'tool' }, icon(LINE_STYLES), 'Key'),
    h('div', {},
      h('p', {}, 'Colour shows when the journey began'),
      h('ul', {}, ...ERAS.map((e) => h('li', {}, swatch('documented', e.color), e.label))),
      h('p', {}, 'Line shows how well we know the route'),
      h('ul', {},
        h('li', {}, swatch('documented'), 'Documented'),
        h('li', {}, swatch('approximate'), 'Approximate'),
        h('li', {}, swatch('conjectural'), 'Conjectural'))));
  const flatNote = h('p', { class: 'note' }, 'On this flat map, north–south distances are true. East–west distances stretch towards the poles.');
  key.querySelector('div')!.append(flatNote, h('a', { class: 'link', href: './about/' }, 'About, sources and credits'));
  container.append(projection, key);
  return {
    setFlat: (flat) => {
      projection.replaceChildren(icon(flat ? GLOBE : FOLDED_MAP), flat ? 'Globe' : 'Flat map');
      flatNote.hidden = !flat;
    },
  };
}
