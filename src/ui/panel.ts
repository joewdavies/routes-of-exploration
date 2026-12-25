import { t } from '../i18n.ts';
import type { Browse } from './browse.ts';
import type { Details } from './details.ts';
import { h } from './dom.ts';

/** Matches the breakpoint in style.css. */
const WIDE = matchMedia('(min-width: 800px)');

/** Closed, sharing the screen with the map, or tall for reading. */
const SIZES = ['peek', 'half', 'full'] as const;
type Size = (typeof SIZES)[number];

/** Faster than this, in pixels per millisecond, a drag is a flick to the next size. */
const FLICK = 0.4;

/** Side panel on wide screens, bottom sheet on narrow ones. */
export class Panel {
  onResize: () => void = () => {};
  private readonly handle: HTMLButtonElement;
  private readonly tools: HTMLElement;
  private size: Size = 'peek';
  /** A mouse drag ends in a click on the handle, which is then not a tap. */
  private dragged = false;

  constructor(
    private readonly element: HTMLElement,
    private readonly browse: Browse,
    private readonly details: Details,
  ) {
    this.tools = document.getElementById('tools')!;
    this.handle = h('button', { type: 'button', class: 'handle', onclick: () => this.dragged || this.setSize(SIZES[(SIZES.indexOf(this.size) + 1) % SIZES.length]) });
    element.append(this.handle, browse.element, details.element);
    this.setSize('peek');
    this.show('browse');
    this.listenForDrags();
    browse.onFiltersShown = () => this.setOpen(true);
    // The keyboard covers the lower half, where the results would be.
    browse.element.querySelector('input')!.addEventListener('focus', () => {
      // At once: a phone would otherwise move the whole page up, to keep the box where it was clear of the keyboard.
      element.style.transition = 'none';
      this.setSize('full');
      element.getBoundingClientRect();
      element.style.transition = '';
    });
    browse.isCollapsed = () => !WIDE.matches && !this.isOpen;
    const observer = new ResizeObserver(() => this.measure());
    for (const head of element.querySelectorAll('.search, .summary, .head')) observer.observe(head);
  }

  get isOpen(): boolean {
    return this.size !== 'peek';
  }

  setOpen(open: boolean): void {
    if (open !== this.isOpen) this.setSize(open ? 'half' : 'peek');
  }

  /** Brings the map back when the sheet has been pulled over it. */
  revealMap(): void {
    if (this.size === 'full') this.setSize('half');
  }

  setSize(size: Size): void {
    const changed = this.isOpen !== (size !== 'peek');
    this.size = size;
    this.element.classList.toggle('open', this.isOpen);
    this.element.classList.toggle('full', size === 'full');
    this.handle.setAttribute('aria-expanded', String(this.isOpen));
    this.handle.setAttribute('aria-label', size === 'full' ? t('Close the panel') : t('Make the panel larger'));
    // The map stays framed for the half sheet while a taller one covers it.
    if (changed) this.onResize();
  }

  show(view: 'browse' | 'details'): void {
    this.browse.element.hidden = view !== 'browse';
    this.details.element.hidden = view !== 'details';
    this.measure();
  }

  /** Screen space the interface covers, for the map to keep clear. */
  get padding() {
    if (WIDE.matches) return { top: 0, right: 0, bottom: 0, left: this.element.offsetWidth };
    return { top: this.tools.getBoundingClientRect().bottom, right: 0, bottom: this.heights[this.isOpen ? 'half' : 'peek'], left: 0 };
  }

  /** Read from the style, because the sheet may still be moving. */
  private get heights(): Record<Size, number> {
    const style = getComputedStyle(this.element);
    const pixels = (name: string) => {
      const value = style.getPropertyValue(name).trim();
      return value.endsWith('px') ? parseFloat(value) : (parseFloat(value) / 100) * window.innerHeight;
    };
    return { peek: pixels('--peek'), half: pixels('--half'), full: window.innerHeight - pixels('--strip') };
  }

  /** A closed sheet is exactly as tall as what it has to show. */
  private measure(): void {
    const view = this.browse.element.hidden ? this.details : this.browse;
    const peek = `${this.handle.offsetHeight + view.peekHeight}px`;
    if (this.element.style.getPropertyValue('--peek') === peek) return;
    this.element.style.setProperty('--peek', peek);
    if (!this.isOpen) this.onResize();
  }

  /**
   * A finger can pull the sheet by anything above the text. The text itself only scrolls,
   * so it can be read with the map in view.
   */
  private listenForDrags(): void {
    let start: { x: number; y: number } | undefined;
    let drag: ((y: number, time: number) => void) | undefined;
    this.element.addEventListener('touchstart', (e) => {
      const [{ clientX: x, clientY: y, target }] = e.touches;
      start = e.touches.length === 1 && !WIDE.matches && !(target as Element).closest('.scroll') ? { x, y } : undefined;
    }, { passive: true });
    this.element.addEventListener('touchmove', (e) => {
      const { clientX, clientY } = e.touches[0];
      if (start) {
        if (Math.abs(clientY - start.y) > Math.abs(clientX - start.x)) drag = this.startDrag(start.y);
        start = undefined;
      }
      if (!drag) return;
      e.preventDefault();
      drag(clientY, e.timeStamp);
    }, { passive: false });
    const end = () => {
      start = drag = undefined;
      this.endDrag();
    };
    this.element.addEventListener('touchend', end);
    this.element.addEventListener('touchcancel', end);

    this.handle.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'touch') return;
      this.handle.setPointerCapture(e.pointerId);
      const move = this.startDrag(e.clientY);
      const from = e.clientY;
      const onMove = (m: PointerEvent) => {
        if (Math.abs(m.clientY - from) > 4) this.dragged = true;
        if (this.dragged) move(m.clientY, m.timeStamp);
      };
      this.handle.addEventListener('pointermove', onMove);
      this.handle.addEventListener('lostpointercapture', () => {
        this.handle.removeEventListener('pointermove', onMove);
        this.endDrag();
        setTimeout(() => (this.dragged = false));
      }, { once: true });
    });
  }

  private endDrag: () => void = () => {};

  private startDrag(startY: number): (y: number, time: number) => void {
    const heights = this.heights;
    const startHeight = this.element.offsetHeight;
    let last = { y: startY, time: 0 };
    let height = startHeight;
    let speed = 0;
    this.endDrag = () => {
      this.endDrag = () => {};
      this.element.classList.remove('dragging');
      this.element.style.height = '';
      if (height === startHeight) return;
      const nearest = SIZES.reduce((a, b) => (Math.abs(heights[b] - height) < Math.abs(heights[a] - height) ? b : a));
      const flicked = speed > 0 ? SIZES.find((s) => heights[s] > height) : SIZES.findLast((s) => heights[s] < height);
      this.setSize((Math.abs(speed) > FLICK && flicked) || nearest);
    };
    return (y, time) => {
      height = Math.max(heights.peek, Math.min(heights.full, startHeight + startY - y));
      if (time > last.time) speed = last.time === 0 ? 0 : (last.y - y) / (time - last.time);
      last = { y, time };
      this.element.classList.add('dragging');
      this.element.style.height = `${height}px`;
    };
  }
}
