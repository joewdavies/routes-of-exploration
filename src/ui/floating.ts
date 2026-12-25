import { eraOf } from '../data/eras.ts';
import { formatYears } from '../data/format.ts';
import type { ExpeditionSummary } from '../data/types.ts';
import { lang, t } from '../i18n.ts';
import { h, swatch } from './dom.ts';

/** Small boxes next to the pointer: a name on hover, and a choice when a tap hits several routes. */
export class Floating {
  private readonly tip = h('div', { class: 'tip', hidden: true, 'aria-hidden': 'true' });
  private menu: HTMLElement | undefined;

  constructor(private readonly container: HTMLElement) {
    container.append(this.tip);
  }

  name(expedition: ExpeditionSummary | undefined, x: number, y: number): void {
    this.tip.hidden = expedition === undefined || this.menu !== undefined;
    if (!expedition) return;
    this.tip.replaceChildren(h('strong', {}, expedition.name), ` ${formatYears(expedition, lang)}`);
    place(this.tip, x + 14, y + 14);
  }

  choose(expeditions: ExpeditionSummary[], x: number, y: number, onChoose: (id: string) => void): void {
    this.close();
    this.tip.hidden = true;
    const choose = (id: string) => {
      this.close();
      onChoose(id);
    };
    this.menu = h('div', { class: 'chooser', role: 'group', 'aria-label': t('Several routes pass here') },
      h('p', {}, t('Several routes pass here')),
      ...expeditions.map((e) =>
        h('button', { type: 'button', onclick: () => choose(e.id) }, swatch('documented', eraOf(e.startYear).color), h('span', {}, e.name, h('small', {}, formatYears(e, lang))))));
    this.container.append(this.menu);
    place(this.menu, x, y);
    this.menu.querySelector('button')!.focus({ preventScroll: true });
  }

  /** Returns whether there was anything to close. */
  close(): boolean {
    const wasOpen = this.menu !== undefined;
    this.menu?.remove();
    this.menu = undefined;
    return wasOpen;
  }
}

function place(element: HTMLElement, x: number, y: number): void {
  const margin = 8;
  const { offsetWidth, offsetHeight } = element;
  element.style.left = `${Math.max(margin, Math.min(x, window.innerWidth - offsetWidth - margin))}px`;
  element.style.top = `${Math.max(margin, Math.min(y, window.innerHeight - offsetHeight - margin))}px`;
}
