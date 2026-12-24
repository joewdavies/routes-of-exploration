import type { Browse } from './browse.ts';
import type { Details } from './details.ts';
import { h } from './dom.ts';

/** Matches the breakpoint in style.css. */
const WIDE = matchMedia('(min-width: 800px)');

/** Side panel on wide screens, bottom sheet on narrow ones. The sheet never covers more than about half the map. */
export class Panel {
  onResize: () => void = () => {};
  private readonly handle: HTMLButtonElement;
  private readonly tools: HTMLElement;
  /** A mouse drag ends in a click, a touch drag does not; either way it is not a tap. */
  private dragged = false;

  constructor(
    private readonly element: HTMLElement,
    private readonly browse: Browse,
    private readonly details: Details,
  ) {
    this.tools = document.getElementById('tools')!;
    this.handle = h('button', { type: 'button', class: 'handle', onclick: () => this.dragged || this.setOpen(!this.isOpen) });
    element.append(this.handle, browse.element, details.element);
    this.dragToOpen();
    this.setOpen(false);
    this.show('browse');
    browse.onFiltersShown = () => this.setOpen(true);
    browse.element.querySelector('input')!.addEventListener('focus', () => this.setOpen(true));
    browse.isCollapsed = () => !WIDE.matches && !this.isOpen;
  }

  get isOpen(): boolean {
    return this.element.classList.contains('open');
  }

  setOpen(open: boolean): void {
    const changed = open !== this.isOpen;
    this.element.classList.toggle('open', open);
    this.handle.setAttribute('aria-expanded', String(open));
    this.handle.setAttribute('aria-label', open ? 'Make the panel smaller' : 'Make the panel larger');
    if (changed) this.onResize();
  }

  show(view: 'browse' | 'details'): void {
    this.browse.element.hidden = view !== 'browse';
    this.details.element.hidden = view !== 'details';
  }

  /** Screen space the interface covers, for the map to keep clear. */
  get padding() {
    if (WIDE.matches) return { top: 0, right: 0, bottom: 0, left: this.element.offsetWidth };
    // Read from the style, because the sheet may still be sliding.
    const height = getComputedStyle(this.element).getPropertyValue(this.isOpen ? '--open' : '--peek');
    const bottom = height.trim().endsWith('px') ? parseFloat(height) : (parseFloat(height) / 100) * window.innerHeight;
    return { top: this.tools.getBoundingClientRect().bottom, right: 0, bottom, left: 0 };
  }

  private dragToOpen(): void {
    let start: number | undefined;
    this.handle.addEventListener('pointerdown', (e) => {
      start = e.clientY;
      this.dragged = false;
      this.handle.setPointerCapture(e.pointerId);
    });
    this.handle.addEventListener('pointerup', (e) => {
      const moved = start === undefined ? 0 : e.clientY - start;
      start = undefined;
      // A tap is left to the click event.
      if (Math.abs(moved) < 12) return;
      this.dragged = true;
      setTimeout(() => (this.dragged = false));
      this.setOpen(moved < 0);
    });
  }
}
