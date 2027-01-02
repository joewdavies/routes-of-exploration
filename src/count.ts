/** The parts of GoatCounter's count.js used here; index.html loads it. */
interface GoatCounter {
  /** Why this visit should not be counted, such as running on localhost. */
  filter: () => string | false;
  url: (hit: Hit) => string | undefined;
}
interface Hit {
  path?: string;
  title?: string;
  event?: boolean;
}

/** The utm_ tags of a shared link, read at the start because the map soon rewrites the address. */
const campaign = new URLSearchParams([...new URLSearchParams(location.search)].filter(([name]) => name.startsWith('utm_')));

/** Counts a page view or an event. GoatCounter's own count() would send the address too, with its searches and filters. */
function count(hit: Hit): void {
  const { goatcounter } = window as { goatcounter?: Partial<GoatCounter> };
  if (!goatcounter?.url || !goatcounter.filter) {
    // Not here yet. If a blocker stops it, it never loads and nothing is counted.
    document.querySelector('script[data-goatcounter]')?.addEventListener('load', () => count(hit), { once: true });
    return;
  }
  const address = goatcounter.filter() ? undefined : goatcounter.url(hit);
  if (!address) return;
  const url = new URL(address);
  url.searchParams.delete('q');
  if (campaign.size) url.searchParams.set('q', `?${campaign}`);
  navigator.sendBeacon(url);
}

export const countVisit = () => count({ path: location.pathname });
export const countOpened = (id: string, name: string) => count({ path: `open-${id}`, title: name, event: true });
