import { eraOf } from '../data/eras.ts';
import { formatDate, uncertainty } from '../data/format.ts';
import { reportUrl } from '../data/report.ts';
import { stopsByParty } from '../data/stops.ts';
import type { Expedition, ExpeditionSummary } from '../data/types.ts';
import { ROOT, lang, t } from '../i18n.ts';
import { photoStrip } from './photo.ts';
import { byline, h, icon, swatch } from './dom.ts';

export interface DetailsActions {
  close: () => void;
  /** Starts, pauses or goes on. */
  play: () => void;
  stop: () => void;
  setSpeed: (speed: number) => void;
  goTo: (lon: number, lat: number) => void;
  retry: () => void;
}

const SPEEDS = [1, 2, 0.5];
const PLAY = 'M7 4v16l13-8z';
const PAUSE = 'M7 4h4v16H7zM14 4h4v16h-4z';

/** One expedition: story, stops and sources. */
export class Details {
  readonly element = h('section', { class: 'details', 'aria-labelledby': 'expedition-name' });
  private heading = h('h2');
  private readonly playLabel = h('span', { class: 'label' });
  private playButton = h('button');
  private readonly speedButton = h('button', { type: 'button', class: 'speed', onclick: () => this.nextSpeed() });
  /** Kept from one journey to the next. */
  speed = SPEEDS[0];
  /** Always the same element, so its size can be watched. */
  private readonly head = h('div', { class: 'head' });
  private hasMap = false;
  private body = h('div', { class: 'scroll' });
  private readonly caption = h('p', { class: 'caption', role: 'status' });

  constructor(private readonly actions: DetailsActions) {
    this.element.append(this.head, this.body);
    this.showSpeed();
  }

  get peekHeight(): number {
    return this.head.offsetHeight;
  }

  open(summary: ExpeditionSummary): void {
    this.heading = h('h2', { id: 'expedition-name', tabindex: '-1' }, summary.name);
    this.playButton = h('button', { type: 'button', class: 'button play', disabled: true, onclick: this.actions.play }, icon(PLAY), this.playLabel);
    this.body = h('div', { class: 'scroll' }, h('p', { class: 'quiet' }, t('Loading the story')));
    this.head.replaceChildren(
      h('button', { type: 'button', class: 'back', onclick: this.actions.close, 'aria-label': t('Back to all expeditions') }, icon('M15 4l-8 8 8 8')),
      h('button', { type: 'button', class: 'stop', onclick: () => this.stop(), 'aria-label': t('Stop') }, icon('M6 6h12v12H6z')),
      h('div', { class: 'title' },
        this.heading,
        h('p', { class: 'meta' }, swatch('documented', eraOf(summary.startYear).color), byline(summary)),
        this.caption),
      h('div', { class: 'controls' }, this.speedButton, this.playButton),
    );
    this.element.replaceChildren(this.head, this.body);
    this.setPlaying(undefined);
  }

  focus(): void {
    this.heading.focus({ preventScroll: true });
  }

  show(story: Expedition): void {
    this.playButton.setAttribute('data-needs-map', '');
    this.playButton.disabled = !this.hasMap;
    const note = uncertainty(story, t);
    this.body.replaceChildren(
      story.photo ? photoStrip(`${ROOT}photos/${story.id}.webp`, story.photo) : '',
      h('p', { class: 'story' }, story.summary),
      h('p', { class: 'story' }, story.outcome),
      note ? h('p', { class: 'quiet' }, note) : '',
      story.ships.length > 0 ? h('p', {}, h('strong', {}, story.ships.length > 1 ? t('Ships') : t('Ship')), ' ', story.ships.join(', ')) : '',
      h('h3', {}, t('Stops')),
      ...stopsByParty(story).flatMap(({ party, stops }) => [
        party ? h('h4', {}, party) : '',
        h('ol', { class: 'stops' }, ...stops.map((w) =>
          h('li', {},
            h('button', { type: 'button', 'data-needs-map': true, disabled: !this.hasMap, onclick: () => this.actions.goTo(w.lon, w.lat) },
              h('span', { class: 'place' }, w.place ?? t('At sea')),
              w.date && h('span', { class: 'date' }, formatDate(w.date, lang))),
            w.note && h('p', {}, w.note)))),
      ]),
      story.people.length > 0 ? h('h3', {}, t('People')) : '',
      story.people.length > 0 ? h('ul', { class: 'people' }, ...story.people.map((p) => h('li', {}, h('strong', {}, p.name), `, ${p.role}`))) : '',
      h('h3', {}, t('Sources')),
      h('ul', { class: 'sources' }, ...story.sources.map((s) =>
        h('li', {}, h('a', { href: s.url, target: '_blank', rel: 'noopener' }, s.title), [s.author && `, ${s.author}`, s.year && `, ${s.year}`, `. ${s.licence}.`].filter(Boolean).join('')))),
      h('a', { class: 'link page-link', href: `./expeditions/${story.id}/` }, t('Read this as a page')),
      h('a', { class: 'link page-link', href: reportUrl(story, t), target: '_blank', rel: 'noopener' }, t('Spotted a mistake? Report it on GitHub')),
    );
    this.body.scrollTop = 0;
  }

  fail(): void {
    this.body.replaceChildren(
      h('p', {}, t('The story did not load. Check your connection.')),
      h('button', { type: 'button', class: 'button', onclick: this.actions.retry }, t('Try again')));
  }

  /** Play and the stops act on the map, so they wait for it. */
  setMapReady(): void {
    this.hasMap = true;
    for (const button of this.element.querySelectorAll<HTMLButtonElement>('[data-needs-map]')) button.disabled = false;
  }

  /** Called on every frame of a journey, so it only touches what changes. */
  setPlaying(state: 'playing' | 'paused' | undefined, caption = ''): void {
    const label = state === 'playing' ? t('Pause') : state === 'paused' ? t('Resume') : t('Play journey');
    if (this.playLabel.textContent !== label) {
      this.playLabel.textContent = label;
      this.playButton.querySelector('path')!.setAttribute('d', state === 'playing' ? PAUSE : PLAY);
      this.head.classList.toggle('playing', state !== undefined);
    }
    if (this.caption.textContent !== caption) this.caption.textContent = caption;
  }

  private stop(): void {
    // The stop button goes away with the journey; the focus should not go with it.
    this.playButton.focus({ preventScroll: true });
    this.actions.stop();
  }

  private nextSpeed(): void {
    this.speed = SPEEDS[(SPEEDS.indexOf(this.speed) + 1) % SPEEDS.length];
    this.showSpeed();
    this.actions.setSpeed(this.speed);
  }

  private showSpeed(): void {
    const speed = `${this.speed.toLocaleString(lang)}×`;
    this.speedButton.textContent = speed;
    this.speedButton.setAttribute('aria-label', t('Speed: {speed}', { speed }));
  }
}
