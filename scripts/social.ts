/** Draws the preview pictures for shared links from the running dev server: public/social.png, and a route map per expedition, or only for the ids given after the address. */
import { mkdirSync, readdirSync, readFileSync } from 'node:fs';
import { chromium, type Page } from '@playwright/test';
import { boundingCap } from '../src/geo/cap.ts';
import { oceanLines } from '../src/geo/ocean.ts';
import type { AtlasMap } from '../src/map/atlas-map.ts';
import type { Expedition } from './schema.ts';

const server = process.argv[2] ?? 'http://localhost:5173';
const browser = await chromium.launch({ channel: 'chrome' });

async function open(query: string, css: string): Promise<Page> {
  const page = await browser.newPage({ viewport: { width: 1200, height: 630 } });
  await page.goto(`${server}/${query}#test`);
  await page.addStyleTag({ content: `.panel, .tools, .view, #floating, .maplibregl-control-container { display: none !important } ${css}` });
  await page.waitForFunction(() => 'atlas' in window && (window.atlas as AtlasMap).map.loaded());
  return page;
}

const social = await open('', `
  .wordmark { top: 236px !important; left: 64px !important }
  .wordmark h1 { width: min-content; font-size: 76px !important; line-height: 1 !important }
  .wordmark svg { margin-top: 18px }
  .wordmark .byline { top: calc(100% + 44px) !important; font-size: 46px !important }`);
await social.evaluate(async () => {
  const { map } = window.atlas as AtlasMap;
  const idle = new Promise((resolve) => map.once('idle', resolve));
  map.jumpTo({ center: [-28, 18], zoom: 2.05, padding: { left: 520, top: 0, right: 0, bottom: 0 } });
  await idle;
});
await social.screenshot({ path: 'public/social.png' });

/** Voyages too long for one side of the globe fit on the ocean map, unless its edge would cut them. */
function mapFor(id: string): string {
  const { legs }: Expedition = JSON.parse(readFileSync(`data/expeditions/${id}.json`, 'utf8'));
  const paths = legs.map((leg) => leg.waypoints.map((w) => [w.lon, w.lat]));
  return boundingCap(paths.flat()).radius > 1 && paths.every((p) => oceanLines(p).length === 1) ? '&map=ocean' : '';
}

mkdirSync('public/maps', { recursive: true });
const named = process.argv.slice(3);
const ids = named.length ? named : readdirSync('data/expeditions').map((f) => f.replace('.json', ''));
await Promise.all(Array.from({ length: 4 }, async () => {
  for (let id = ids.pop(); id; id = ids.pop()) {
    const page = await open(`?expedition=${id}${mapFor(id)}`, '.wordmark { top: auto !important; bottom: 56px }');
    // Makes the map frame the route again, now that no panel covers it.
    await page.setViewportSize({ width: 1200, height: 629 });
    await page.setViewportSize({ width: 1200, height: 630 });
    // Longer than any camera move or fade.
    await page.waitForTimeout(1500);
    await page.screenshot({ path: `public/maps/${id}.jpg`, type: 'jpeg', quality: 82 });
    await page.close();
  }
}));
await browser.close();
