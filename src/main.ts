import '@fontsource-variable/familjen-grotesk';
import './style.css';
import { countOpened, countVisit } from './count.ts';
import { formatDate } from './data/format.ts';
import { folder } from './data/languages.ts';
import { unpackRoutes, type PackedLeg } from './data/routes.ts';
import type { Expedition, ExpeditionSummary } from './data/types.ts';
import { unpackPlaces, type PackedPlaces } from './data/places.ts';
import type { AtlasMap } from './map/atlas-map.ts';
import type { LandFile } from './map/style.ts';
import { ROOT, lang, t } from './i18n.ts';
import { search } from './state/search.ts';
import { EMPTY, fromUrl, toUrl, type State } from './state/state.ts';
import { Browse } from './ui/browse.ts';
import { Details } from './ui/details.ts';
import { h } from './ui/dom.ts';
import { Floating } from './ui/floating.ts';
import { Panel } from './ui/panel.ts';
import { playJourney, type Player } from './ui/player.ts';
import { buildTools, buildView } from './ui/tools.ts';

const byId = (id: string) => document.getElementById(id)!;

async function load<T>(name: string): Promise<T> {
  const response = await fetch(`${ROOT}data/${name}.json`);
  if (!response.ok) throw new Error(`Could not load ${name}: HTTP ${response.status}`);
  return response.json();
}

function explain(message: string): void {
  byId('map').replaceChildren(h('p', { class: 'map-message' }, message));
}

async function start(): Promise<void> {
  const mapFiles = Promise.all([import('./map/atlas-map.ts'), load<LandFile>('land'), load<PackedLeg[]>('routes')]);
  // Awaited below, after the list is usable; this only keeps an early failure from being reported as unhandled.
  mapFiles.catch(() => {});
  const index: ExpeditionSummary[] = (await load<Omit<ExpeditionSummary, 'places'>[]>(`${folder(lang)}index`)).map((e) => ({ ...e, places: [] }));
  const position = new Map(index.map((e, i) => [e.id, i]));
  let state = EMPTY;
  let map: AtlasMap | undefined = undefined;
  let hinted: string | undefined;
  let player: Player | undefined;
  /** The user has moved the map since it was last framed, so leave the view alone. */
  let roaming = false;

  const change = (patch: Partial<State>) => update({ ...state, ...patch });
  const select = (id: string | undefined) => change({ selected: id });

  const browse = new Browse(index, {
    change,
    open: (id) => select(id),
    hint: (id) => {
      if (id === hinted) return;
      hinted = id;
      showStatuses();
    },
  });
  const details = new Details({
    close: () => select(undefined),
    play: () => (player ? player.toggle() : play()),
    stop: () => player?.stop(),
    setSpeed: (speed) => player?.setSpeed(speed),
    goTo: (lon, lat) => {
      player?.stop();
      roaming = true;
      panel.revealMap();
      map?.flyTo([lon, lat]);
    },
    retry: () => void showStory(state.selected!),
  });
  const panel = new Panel(byId('panel'), browse, details);
  const floating = new Floating(byId('floating'));
  const tools = buildTools(byId('tools'), change);
  buildView(byId('view'), (levels) => {
    roaming = true;
    if (player) player.zoomBy(levels);
    else map?.zoomBy(levels);
  }, () => {
    player?.stop();
    // Otherwise the next change of the panel would go back to the open expedition.
    roaming = state.selected !== undefined;
    keepCamera(undefined);
    map?.setPadding(panel.padding);
    map?.showAll();
  });

  function showStatuses(playing = false): void {
    const shown = new Set(search(index, state).map((r) => position.get(r.expedition.id)));
    const front = state.selected ?? hinted;
    const selected = front === undefined ? undefined : position.get(front);
    map?.setStatuses((e) => {
      if (e === selected) return playing ? 'playing' : 'selected';
      if (!shown.has(e)) return 'hidden';
      return selected === undefined ? 'normal' : 'faded';
    });
  }

  let places: Promise<void> | undefined;
  /** Lets the search find places too. If that fails, the next letter typed tries again. */
  function loadPlaces(): void {
    places ??= load<string[][]>(`${folder(lang)}search-places`).then(
      (names) => {
        names.forEach((list, i) => (index[i].places = list));
        if (!state.query) return;
        browse.render(state, search(index, state));
        showStatuses();
      },
      () => { places = undefined; },
    );
  }

  const stories = new Map<string, Expedition>();
  async function showStory(id: string): Promise<void> {
    try {
      const story = stories.get(id) ?? (await load<Expedition>(`${folder(lang)}stories/${id}`));
      stories.set(id, story);
      if (state.selected !== id) return;
      details.show(story);
      showStops(story);
    } catch {
      if (state.selected === id) details.fail();
    }
  }

  function showStops(story: Expedition): void {
    const seen = new Set<string>();
    const stops = story.legs.flatMap((l) => l.waypoints).filter((w) => w.stop && w.place && !seen.has(w.place) && seen.add(w.place));
    map?.setStops(stops.map((w) => ({ lon: w.lon, lat: w.lat, place: w.place!, date: w.date ? formatDate(w.date, lang) : '' })));
  }

  function play(): void {
    const story = state.selected && stories.get(state.selected);
    if (!story || !map) return;
    // Partly drawn routes exist only in the globe renderer.
    if (state.view !== 'globe') change({ view: 'globe' });
    keepCamera(undefined);
    panel.setOpen(false);
    showStatuses(true);
    player = playJourney(map, position.get(story.id)!, story, details.speed, {
      onChange: (paused, caption) => details.setPlaying(paused ? 'paused' : 'playing', caption),
      onEnd: () => {
        player = undefined;
        details.setPlaying(undefined);
        showStatuses();
        if (state.selected === story.id) frame();
      },
    });
  }

  function writeUrl(history: 'push' | 'replace'): void {
    window.history[`${history}State`](null, '', `${location.pathname}${toUrl(state)}${location.hash}`);
  }

  function keepCamera(at: State['at']): void {
    state = { ...state, at };
    writeUrl('replace');
  }

  function update(next: State, history: 'push' | 'replace' | 'none' = next.selected === state.selected ? 'replace' : 'push'): void {
    const previous = state;
    if (next.selected !== previous.selected || next.view !== previous.view) player?.stop();
    // The place looked at belongs to the old selection or map, unless the address brings its own.
    const isMoving = next.selected !== previous.selected || next.view !== previous.view;
    state = isMoving && history !== 'none' ? { ...next, at: undefined } : next;
    // A list item that disappears never reports that the mouse has left it.
    hinted = undefined;
    if (history !== 'none') writeUrl(history);
    floating.close();
    if (state.query) loadPlaces();
    browse.render(state, search(index, state));
    tools.show(state);
    void project();
    void drawBackground();
    if (state.selected !== previous.selected) {
      const summary = index.find((e) => e.id === state.selected);
      document.title = summary ? `${summary.name} | Routes of Exploration` : TITLE;
      map?.setStops([]);
      panel.show(summary ? 'details' : 'browse');
      if (summary) {
        countOpened(summary.id, summary.name);
        details.open(summary);
        panel.setSize('half');
        details.focus();
        void showStory(summary.id);
      } else {
        browse.focus(previous.selected);
      }
      frame();
    } else if (state.view !== previous.view) {
      frame();
    }
    showStatuses();
  }

  /** Shows the chosen map, first loading the land of the ocean map if it is not here yet. */
  async function project(): Promise<void> {
    if (!map) return;
    if (state.view === 'ocean' && !map.hasOcean) {
      try {
        map.addOcean(await load<LandFile>('land-ocean'));
      } catch {
        if (state.view === 'ocean') change({ view: 'globe' });
        return tools.explain(t('The ocean map did not load. Check your connection and try again.'));
      }
      if (state.view !== 'ocean' || map.projection === 'ocean') return;
      map.setProjection('ocean');
      return frame(false);
    }
    map.setProjection(state.view);
  }

  /** Shows the chosen extras, first loading the picture of the relief if it is not here yet. */
  async function drawBackground(): Promise<void> {
    if (!map) return;
    map.showPlaceNames(state.names);
    if (state.relief && !map.hasRelief) {
      try {
        const response = await fetch(`${ROOT}data/relief.webp`);
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        await map.addReliefPicture(await response.blob());
      } catch {
        if (state.relief) change({ relief: false });
        return tools.explain(t('The relief did not load. Check your connection and try again.'));
      }
    }
    map.showRelief(state.relief);
  }

  /** Points the map where the address says, or at whatever is selected, or at everything. */
  function frame(animate = true): void {
    roaming = state.at !== undefined;
    map?.setPadding(panel.padding);
    if (state.at) return map?.show(state.at, animate);
    const selected = index.find((e) => e.id === state.selected);
    if (selected) map?.fit(position.get(selected.id)!, selected.focus, animate);
    else map?.showAll(animate);
  }

  const TITLE = document.title;
  countVisit();
  const initial = fromUrl(location.search, index);
  update(initial, 'none');
  window.addEventListener('popstate', () => update(fromUrl(location.search, index), 'none'));
  document.addEventListener('keydown', (e) => {
    // An open photo closes itself.
    if (e.key !== 'Escape' || document.querySelector('dialog[open]')) return;
    if (player) player.stop();
    else if (floating.close()) map?.focus();
    else if (state.selected) select(undefined);
  });
  panel.onResize = () => {
    if (!player && !roaming) return frame();
    map?.setPadding(panel.padding);
    if (!player) map?.recentre();
  };

  if (!document.createElement('canvas').getContext('webgl2')) {
    byId('tools').hidden = byId('view').hidden = true;
    explain(t('This browser cannot draw the map, because WebGL is switched off or not supported. Every expedition is still in the list.'));
    return;
  }
  const [{ AtlasMap: Atlas }, land, routes] = await mapFiles;
  map = new Atlas(byId('map'), land, unpackRoutes(routes, index), async (set) => unpackPlaces(await load<PackedPlaces>(`places-${set === 'main' ? lang : set}`)));
  map.onProjection = (projection) => {
    if (state.view !== projection) change({ view: projection });
  };
  map.onGrab = () => {
    roaming = true;
    floating.close();
  };
  // MapLibre does not say that the first notch of a wheel came from the user.
  byId('map').addEventListener('wheel', () => (roaming = true), { passive: true });
  // A tap on the map itself is for onPick, which closes the choice without dropping the selection.
  document.addEventListener('pointerdown', (e) => {
    if (!(e.target as Element).closest('#map, #floating')) floating.close();
  });
  map.onResize = () => panel.onResize();
  let settled = 0;
  map.onMoved = () => {
    clearTimeout(settled);
    // Rolling over a pole ends a move on every frame, and Safari refuses an address that changes that often.
    settled = window.setTimeout(() => {
      // The ocean map may still be loading, with the globe in its place.
      if (map && roaming && !player && map.projection === state.view) keepCamera(map.camera);
    }, 300);
  };
  map.onHover = (expedition, x, y) => floating.name(expedition === undefined ? undefined : index[expedition], x, y);
  map.onPick = (hits, x, y) => {
    if (player || tools.dismissed) return;
    const [first] = hits;
    if (hits.length > 1) floating.choose(hits.map((e) => index[e]), x, y, select);
    else if (first !== undefined) select(index[first].id);
    else if (!floating.close()) select(undefined);
  };
  void project();
  void drawBackground();
  showStatuses();
  frame(false);
  details.setMapReady();
  loadPlaces();
  // Its story may have come in first, and may already be being read.
  const story = state.selected && stories.get(state.selected);
  if (story) showStops(story);

  // Lets the browser tests move the camera; not part of the app.
  if (location.hash === '#test') Object.assign(window, { atlas: map });
}

start().catch((error) => {
  console.error(error);
  explain(t('The map did not load. Check your connection and reload the page.'));
});
