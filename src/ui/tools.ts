import { ERAS } from '../data/eras.ts';
import { h, swatch } from './dom.ts';

/** Projection switch and the key to the lines. */
export function buildTools(container: HTMLElement, onProjection: () => void): { setFlat: (flat: boolean) => void } {
  const projection = h('button', { type: 'button', class: 'tool', onclick: onProjection });
  const key = h('details', { class: 'key' },
    h('summary', { class: 'tool' }, 'Key'),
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
      projection.textContent = flat ? 'Globe' : 'Flat map';
      flatNote.hidden = !flat;
    },
  };
}
