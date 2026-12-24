import { eraOf } from '../data/eras.ts';
import { formatDate } from '../data/format.ts';
import type { Expedition, ExpeditionSummary } from '../data/types.ts';
import { byline, h, swatch } from './dom.ts';

export interface DetailsActions {
  close: () => void;
  play: () => void;
  goTo: (lon: number, lat: number) => void;
  retry: () => void;
}

/** One expedition: story, stops and sources. */
export class Details {
  readonly element = h('section', { class: 'details', 'aria-labelledby': 'expedition-name' });
  private heading = h('h2');
  private playButton = h('button');
  private hasMap = false;
  private body = h('div', { class: 'scroll' });
  private readonly caption = h('p', { class: 'caption', role: 'status' });

  constructor(private readonly actions: DetailsActions) {}

  open(summary: ExpeditionSummary): void {
    this.heading = h('h2', { id: 'expedition-name', tabindex: '-1' }, summary.name);
    this.playButton = h('button', { type: 'button', class: 'button', disabled: true, onclick: this.actions.play }, 'Play journey');
    this.body = h('div', { class: 'scroll' }, h('p', { class: 'quiet' }, 'Loading the story'));
    this.element.replaceChildren(
      h('div', { class: 'title-row' },
        h('button', { type: 'button', class: 'back', onclick: this.actions.close, 'aria-label': 'Back to all expeditions' }, chevron()),
        h('div', {},
          this.heading,
          h('p', { class: 'meta' }, swatch('documented', eraOf(summary.startYear).color), byline(summary)))),
      h('div', { class: 'player' }, this.playButton, this.caption),
      this.body,
    );
    this.setPlaying(false);
  }

  focus(): void {
    this.heading.focus({ preventScroll: true });
  }

  show(story: Expedition): void {
    this.playButton.setAttribute('data-needs-map', '');
    this.playButton.disabled = !this.hasMap;
    const certainties = new Set(story.legs.map((l) => l.certainty));
    // Parties that split up start from the same stop; list it once.
    const listed = new Set<string>();
    const stops = story.legs.flatMap((l) => l.waypoints).filter((w) => {
      const key = `${w.place} ${w.date}`;
      return w.stop && !listed.has(key) && listed.add(key);
    });
    this.body.replaceChildren(
      h('p', { class: 'story' }, story.summary),
      h('p', { class: 'story' }, story.outcome),
      certainties.size > 1 || !certainties.has('documented')
        ? h('p', { class: 'quiet' }, uncertainty(certainties))
        : '',
      story.ships.length > 0 ? h('p', {}, h('strong', {}, story.ships.length > 1 ? 'Ships ' : 'Ship '), story.ships.join(', ')) : '',
      h('h3', {}, 'Stops'),
      h('ol', { class: 'stops' }, ...stops.map((w) =>
        h('li', {},
          h('button', { type: 'button', 'data-needs-map': true, disabled: !this.hasMap, onclick: () => this.actions.goTo(w.lon, w.lat) },
            h('span', { class: 'place' }, w.place ?? 'At sea'),
            w.date && h('span', { class: 'date' }, formatDate(w.date))),
          w.note && h('p', {}, w.note)))),
      story.people.length > 0 ? h('h3', {}, 'People') : '',
      story.people.length > 0 ? h('ul', { class: 'people' }, ...story.people.map((p) => h('li', {}, h('strong', {}, p.name), `, ${p.role}`))) : '',
      h('h3', {}, 'Sources'),
      h('ul', { class: 'sources' }, ...story.sources.map((s) =>
        h('li', {}, h('a', { href: s.url, target: '_blank', rel: 'noopener' }, s.title), [s.author && `, ${s.author}`, s.year && `, ${s.year}`, `. ${s.licence}.`].filter(Boolean).join('')))),
      h('a', { class: 'link page-link', href: `./expeditions/${story.id}/` }, 'Read this as a page'),
    );
    this.body.scrollTop = 0;
  }

  fail(): void {
    this.body.replaceChildren(
      h('p', {}, 'The story did not load. Check your connection.'),
      h('button', { type: 'button', class: 'button', onclick: this.actions.retry }, 'Try again'));
  }

  /** Play and the stops act on the map, so they wait for it. */
  setMapReady(): void {
    this.hasMap = true;
    for (const button of this.element.querySelectorAll<HTMLButtonElement>('[data-needs-map]')) button.disabled = false;
  }

  setPlaying(playing: boolean, caption = ''): void {
    this.playButton.textContent = playing ? 'Stop' : 'Play journey';
    if (this.caption.textContent !== caption) this.caption.textContent = caption;
  }
}

function uncertainty(certainties: Set<string>): string {
  const parts = [
    certainties.has('approximate') && 'Dashed parts are approximate.',
    certainties.has('conjectural') && 'Dotted parts are conjecture: our sources do not record the exact route.',
  ];
  return parts.filter(Boolean).join(' ');
}

function chevron(): SVGSVGElement {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  path.setAttribute('d', 'M15 4l-8 8 8 8');
  svg.append(path);
  return svg;
}
