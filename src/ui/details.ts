import { eraOf } from '../data/eras.ts';
import { formatDate, uncertainty } from '../data/format.ts';
import { stopsByParty } from '../data/stops.ts';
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
  private readonly playLabel = h('span', { class: 'label' });
  private playButton = h('button');
  /** Always the same element, so its size can be watched. */
  private readonly head = h('div', { class: 'head' });
  private hasMap = false;
  private body = h('div', { class: 'scroll' });
  private readonly caption = h('p', { class: 'caption', role: 'status' });

  constructor(private readonly actions: DetailsActions) {
    this.element.append(this.head, this.body);
  }

  get peekHeight(): number {
    return this.head.offsetHeight;
  }

  open(summary: ExpeditionSummary): void {
    this.heading = h('h2', { id: 'expedition-name', tabindex: '-1' }, summary.name);
    this.playButton = h('button', { type: 'button', class: 'button play', disabled: true, onclick: this.actions.play }, h('span', { class: 'icon', 'aria-hidden': 'true' }), this.playLabel);
    this.body = h('div', { class: 'scroll' }, h('p', { class: 'quiet' }, 'Loading the story'));
    this.head.replaceChildren(
      h('button', { type: 'button', class: 'back', onclick: this.actions.close, 'aria-label': 'Back to all expeditions' }, chevron()),
      h('div', { class: 'title' },
        this.heading,
        h('p', { class: 'meta' }, swatch('documented', eraOf(summary.startYear).color), byline(summary)),
        this.caption),
      this.playButton,
    );
    this.element.replaceChildren(this.head, this.body);
    this.setPlaying(false);
  }

  focus(): void {
    this.heading.focus({ preventScroll: true });
  }

  show(story: Expedition): void {
    this.playButton.setAttribute('data-needs-map', '');
    this.playButton.disabled = !this.hasMap;
    const note = uncertainty(story);
    this.body.replaceChildren(
      h('p', { class: 'story' }, story.summary),
      h('p', { class: 'story' }, story.outcome),
      note ? h('p', { class: 'quiet' }, note) : '',
      story.ships.length > 0 ? h('p', {}, h('strong', {}, story.ships.length > 1 ? 'Ships ' : 'Ship '), story.ships.join(', ')) : '',
      h('h3', {}, 'Stops'),
      ...stopsByParty(story).flatMap(({ party, stops }) => [
        party ? h('h4', {}, party) : '',
        h('ol', { class: 'stops' }, ...stops.map((w) =>
          h('li', {},
            h('button', { type: 'button', 'data-needs-map': true, disabled: !this.hasMap, onclick: () => this.actions.goTo(w.lon, w.lat) },
              h('span', { class: 'place' }, w.place ?? 'At sea'),
              w.date && h('span', { class: 'date' }, formatDate(w.date))),
            w.note && h('p', {}, w.note)))),
      ]),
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
    this.playLabel.textContent = playing ? 'Stop' : 'Play journey';
    this.head.classList.toggle('playing', playing);
    if (this.caption.textContent !== caption) this.caption.textContent = caption;
  }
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
