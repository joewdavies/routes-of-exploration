import { ERAS } from '../data/eras.ts';
import { LANGS, LANGUAGES, folder } from '../data/languages.ts';
import type { State } from '../state/state.ts';
import type { Projection } from '../geo/plane.ts';
import { ROOT, lang, t } from '../i18n.ts';
import { h, icon, swatch } from './dom.ts';

const GLOBE = 'M3 12a9 9 0 1 0 18 0a9 9 0 1 0-18 0M3 12h18M12 3c-5 5-5 13 0 18M12 3c5 5 5 13 0 18';
const FOLDED_MAP = 'M3 6l6-2 6 2 6-2v14l-6 2-6-2-6 2zM9 4v14M15 6v14';
const WAVES = 'M2 7q2.5-3 5 0t5 0t5 0t5 0M2 13q2.5-3 5 0t5 0t5 0t5 0M2 19q2.5-3 5 0t5 0t5 0t5 0';
/** The three line styles the key explains. */
const LINE_STYLES = 'M3 5h18M3 12h4M10 12h4M17 12h4M3 19h.01M9 19h.01M15 19h.01M21 19h.01';

/** The way to zoom without a pinch or a wheel, and back to the opening view. */
export function buildView(container: HTMLElement, zoom: (levels: number) => void, home: () => void): void {
  const button = (label: string, d: string, onclick: () => void) => h('button', { type: 'button', 'aria-label': label, title: label, onclick }, icon(d));
  container.append(
    button(t('Zoom in'), 'M12 5v14M5 12h14', () => zoom(1)),
    button(t('Zoom out'), 'M5 12h14', () => zoom(-1)),
    button(t('Show the whole map'), 'M4 11l8-7 8 7M6 10v10h12V10M10 20v-6h4v6', home),
  );
}

const EXTRAS = [
  { name: t('Place names'), about: t('Today’s countries, seas and towns'), of: 'names' },
  { name: t('Relief'), about: t('Mountains and sea floor'), of: 'relief' },
] as const;

const VIEWS: Record<Projection, { name: string; about: string; note?: string; drawing: string }> = {
  globe: { name: t('Globe'), about: t('One side at a time'), drawing: GLOBE },
  flat: {
    name: t('Flat'), about: t('Everything at once'), drawing: FOLDED_MAP,
    note: t('On this flat map, north–south distances are true. East–west distances stretch towards the poles.'),
  },
  ocean: {
    name: t('Ocean'), about: t('The seas in one piece'), drawing: WAVES,
    note: t('This map, the Spilhaus projection, keeps the seas in one piece. It is cut through Asia and the Americas, so a route can leave by one edge and return by another. Sizes stretch towards the edges.'),
  },
};

/** The choice of map, and the key to the lines. */
export function buildTools(container: HTMLElement, change: (patch: Partial<State>) => void) {
  const current = h('summary', { class: 'tool' });
  const options = (Object.keys(VIEWS) as Projection[]).map((view) => {
    const { name, about, drawing } = VIEWS[view];
    const pick = () => {
      views.open = false;
      current.focus();
      change({ view });
    };
    return { view, button: h('button', { type: 'button', onclick: pick }, icon(drawing), h('span', {}, name, h('small', {}, about))) };
  });
  // The menu stays open, to see what each of these does.
  const extras = EXTRAS.map(({ name, about, of }) => {
    const button: HTMLElement = h('button', { type: 'button', role: 'switch', onclick: () => change({ [of]: button.getAttribute('aria-checked') !== 'true' }) }, h('span', {}, name, h('small', {}, about)));
    return { of, button };
  });
  const failure = h('p', { class: 'note', role: 'status', hidden: true });
  // Sharing a name makes the browser close one when the other opens.
  const views = h('details', { class: 'views', name: 'tools' }, current, h('div', {}, ...options.map((o) => o.button), h('hr', {}), ...extras.map((e) => e.button), failure));

  const key = h('details', { class: 'key', name: 'tools' },
    h('summary', { class: 'tool' }, icon(LINE_STYLES), h('span', { class: 'label' }, t('Key'))),
    h('div', {},
      h('p', {}, t('Colour shows when the journey began')),
      h('ul', {}, ...ERAS.map((e) => h('li', {}, swatch('documented', e.color), t(e.label)))),
      h('p', {}, t('Line shows how well we know the route')),
      h('ul', {},
        h('li', {}, swatch('documented'), t('Documented')),
        h('li', {}, swatch('approximate'), t('Approximate')),
        h('li', {}, swatch('conjectural'), t('Conjectural')))));
  const note = h('p', { class: 'note' });
  key.querySelector('div')!.append(note, h('a', { class: 'link', href: './about/' }, t('About, sources and credits')));

  const languages = h('details', { class: 'languages', name: 'tools' },
    h('summary', { class: 'tool', 'aria-label': `${lang.toUpperCase()}, ${t('Language')}: ${LANGUAGES[lang]}` }, lang.toUpperCase()),
    h('div', {}, ...LANGS.map((l) => h('a', { lang: l, hreflang: l, href: `${ROOT}${folder(l)}`, 'aria-current': l === lang && 'true' }, LANGUAGES[l]))));
  // The same view in the other language, but without the search, whose words may mean nothing there.
  languages.addEventListener('toggle', () => {
    const query = new URLSearchParams(location.search);
    query.delete('q');
    for (const link of languages.querySelectorAll('a')) link.search = query.toString().replaceAll('%2C', ',');
  });

  const menus = [views, languages];
  for (const menu of menus) {
    menu.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape' || !menu.open) return;
      e.stopPropagation();
      menu.open = false;
      menu.querySelector('summary')!.focus();
    });
  }
  let dismissed = false;
  document.addEventListener('pointerdown', (e) => {
    const left = menus.filter((menu) => menu.open && !menu.contains(e.target as Node));
    dismissed = left.length > 0;
    for (const menu of left) menu.open = false;
  });
  container.append(views, key, languages);
  return {
    /** The latest press closed a menu, so it is not also meant for the map under it. */
    get dismissed() {
      return dismissed;
    },
    show: (state: State) => {
      const { view } = state;
      const { name, note: text, drawing } = VIEWS[view];
      current.replaceChildren(icon(drawing), h('span', { class: 'label' }, name));
      current.setAttribute('aria-label', `${t('Map')}: ${name}`);
      for (const o of options) o.button.setAttribute('aria-pressed', String(o.view === view));
      for (const e of extras) e.button.setAttribute('aria-checked', String(state[e.of]));
      failure.hidden = true;
      note.textContent = text ?? '';
      note.hidden = !text;
    },
    explain: (message: string) => {
      failure.textContent = message;
      failure.hidden = false;
      views.open = true;
    },
  };
}
