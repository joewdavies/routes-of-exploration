import { ERAS, eraOf } from '../data/eras.ts';
import type { ExpeditionSummary } from '../data/types.ts';
import type { Result } from '../state/search.ts';
import { filterCount, isFiltered, type Facet, type State } from '../state/state.ts';
import { lang, t } from '../i18n.ts';
import { byline, h, swatch } from './dom.ts';
import { MODE, REGION } from './labels.ts';

export interface BrowseActions {
  change: (patch: Partial<State>) => void;
  open: (id: string) => void;
  hint: (id: string | undefined) => void;
}

/** Search, filters and the list of expeditions, which doubles as the text alternative to the map. */
export class Browse {
  readonly element: HTMLElement;
  private readonly input: HTMLInputElement;
  private readonly filtersButton: HTMLButtonElement;
  private readonly filters: HTMLElement;
  private readonly chips: { facet: Facet; value: string; button: HTMLButtonElement }[] = [];
  private readonly count = h('p', { class: 'count', role: 'status', tabindex: '-1' });
  private readonly clear: HTMLButtonElement;
  private readonly summary = h('div', { class: 'summary' });
  private readonly list = h('ul', { class: 'list' });
  private state!: State;
  private restoringFocus = false;

  constructor(
    private readonly index: ExpeditionSummary[],
    private readonly actions: BrowseActions,
  ) {
    this.input = h('input', {
      type: 'search', id: 'search', placeholder: t('Explorer, ship or place'), autocomplete: 'off', enterkeyhint: 'search',
      oninput: () => actions.change({ query: this.input.value }),
    });
    this.filtersButton = h('button', { type: 'button', class: 'filters-button', 'aria-controls': 'filters', onclick: () => this.showFilters(this.filters.hidden !== false || this.isCollapsed()) }, t('Filters'));
    this.clear = h('button', { type: 'button', class: 'link', onclick: () => this.reset() }, t('Clear all'));
    const used = (values: string[]) => [...new Set(values)];
    this.filters = h('div', { id: 'filters', class: 'filters' },
      this.group(t('Era'), 'eras', ERAS.map((e) => [e.id, t(e.label), e.color])),
      this.group(t('Travelled'), 'modes', used(index.flatMap((e) => e.modes)).map((m) => [m, MODE[m]])),
      this.group(t('Region'), 'regions', used(index.flatMap((e) => e.regions)).map((r): [string, string] => [r, REGION[r]]).sort((a, b) => a[1].localeCompare(b[1], lang))),
    );
    this.element = h('section', { class: 'browse', 'aria-label': t('Find an expedition') },
      h('form', { class: 'search', role: 'search', onsubmit: (e) => { e.preventDefault(); this.input.blur(); } },
        h('label', { for: 'search', class: 'visually-hidden' }, t('Search by explorer, expedition, ship or place')),
        this.input, this.filtersButton),
      this.summary,
      h('div', { class: 'scroll' }, this.filters, this.list, h('a', { class: 'link pages-link', href: './expeditions/' }, t('All expeditions as pages'))),
    );
    this.summary.append(this.count, this.clear);
    this.showFilters(false);
  }

  onFiltersShown: () => void = () => {};
  /** Whether the list and filters are out of sight, in a closed sheet. */
  isCollapsed: () => boolean = () => false;

  render(state: State, results: Result[]): void {
    this.state = state;
    if (this.input.value !== state.query) this.input.value = state.query;
    for (const { facet, value, button } of this.chips) button.setAttribute('aria-pressed', String(state[facet].includes(value)));
    const active = filterCount(state);
    this.filtersButton.textContent = active > 0 ? `${t('Filters')} (${active})` : t('Filters');
    this.count.textContent = isFiltered(state) ? t('{n} of {total} expeditions', { n: results.length, total: this.index.length }) : t('{total} expeditions, oldest first', { total: this.index.length });
    this.clear.hidden = !isFiltered(state);
    this.summary.classList.toggle('idle', !isFiltered(state));
    this.list.replaceChildren(...(results.length > 0 ? results.map((r) => this.item(r)) : [this.nothing()]));
  }

  focus(id?: string): void {
    const target = id && this.list.querySelector<HTMLElement>(`[data-id="${id}"]`);
    // Coming back to an item is not a wish to see its route again.
    this.restoringFocus = true;
    (target && !this.isCollapsed() ? target : this.count).focus();
    this.restoringFocus = false;
  }

  /** What a closed sheet shows: the search, and what it found. */
  get peekHeight(): number {
    return this.input.form!.offsetHeight + (this.clear.hidden ? 0 : this.summary.offsetHeight);
  }

  private showFilters(show: boolean): void {
    this.filters.hidden = !show;
    this.filtersButton.setAttribute('aria-expanded', String(show));
    if (show) this.onFiltersShown();
  }

  private reset(): void {
    this.actions.change({ query: '', eras: [], regions: [], modes: [] });
    // The button pressed is about to vanish. Focusing the search box instead would pop up a phone's keyboard.
    this.count.focus({ preventScroll: true });
  }

  private group(title: string, facet: Facet, options: (readonly [string, string, string?])[]): HTMLElement {
    const buttons = options.map(([value, label, color]) => {
      const button = h('button', { type: 'button', class: 'chip', 'aria-pressed': 'false', onclick: () => this.toggle(facet, value) }, color ? swatch('documented', color) : undefined, label);
      this.chips.push({ facet, value, button });
      return button;
    });
    return h('fieldset', {}, h('legend', {}, title), h('div', { class: 'chips' }, ...buttons));
  }

  private toggle(facet: Facet, value: string): void {
    const current = this.state[facet];
    this.actions.change({ [facet]: current.includes(value) ? current.filter((v) => v !== value) : [...current, value] });
  }

  private item({ expedition: e, reason }: Result): HTMLElement {
    // On mousemove, not mouseenter: the list may also appear under a mouse that is not moving.
    const hint = () => this.restoringFocus || this.actions.hint(e.id);
    const unhint = () => this.actions.hint(undefined);
    return h('li', {},
      h('button', { type: 'button', 'data-id': e.id, onclick: () => this.actions.open(e.id), onmousemove: hint, onmouseleave: unhint, onfocus: hint, onblur: unhint },
        swatch('documented', eraOf(e.startYear).color),
        h('span', { class: 'title' }, e.name),
        h('span', { class: 'meta' }, byline(e)),
        reason && h('span', { class: 'reason' }, t('Matches {reason}', { reason }))));
  }

  private nothing(): HTMLElement {
    return h('li', { class: 'nothing' },
      h('p', {}, t('No expedition fits that search.')),
      h('p', {}, t('Try a ship, such as Erebus, or a place, such as Tahiti.')),
      h('button', { type: 'button', class: 'button', onclick: () => this.reset() }, t('Show all expeditions')));
  }
}
