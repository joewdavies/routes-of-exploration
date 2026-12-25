import type { Page } from '@playwright/test';
import { compile } from '../scripts/compile.ts';
import type { Expedition } from '../scripts/schema.ts';
import type { Projection } from '../src/geo/plane.ts';
import type { AtlasMap } from '../src/map/atlas-map.ts';
import type { Status } from '../src/map/route-style.ts';

declare global {
  interface Window {
    atlas: AtlasMap;
  }
}

export type TestRoute = { certainty?: 'documented' | 'approximate' | 'conjectural'; points: [number, number][] };

/** Opens the app with made-up routes, so rendering tests do not depend on real expeditions. */
export async function openWith(page: Page, routes: TestRoute[]): Promise<void> {
  const { routes: collection, index, places } = compile(routes.map(expedition));
  await page.route('**/data/routes.json', (r) => r.fulfill({ json: collection }));
  await page.route('**/data/index.json', (r) => r.fulfill({ json: index }));
  await page.route('**/data/search-places.json', (r) => r.fulfill({ json: places }));
  await open(page);
}

export async function open(page: Page): Promise<void> {
  await page.goto('/#test');
  await page.waitForFunction(() => window.atlas?.map.loaded());
}

export async function look(page: Page, center: [number, number], zoom: number, projection: Projection = 'globe'): Promise<void> {
  await page.evaluate(
    async ([center, zoom, projection]) => {
      const { atlas } = window;
      if (atlas.projection !== projection) atlas.setProjection(projection);
      const idle = new Promise((resolve) => atlas.map.once('idle', resolve));
      // Without the space kept for the panel, so the centre is the middle of the page.
      atlas.map.jumpTo({ center: atlas.toMap(center), zoom, padding: { top: 0, right: 0, bottom: 0, left: 0 } });
      atlas.map.triggerRepaint();
      await idle;
    },
    [center, zoom, projection] as const,
  );
}

export async function setAll(page: Page, status: Status): Promise<void> {
  await page.evaluate(async (status) => {
    const { atlas } = window;
    const idle = new Promise((resolve) => atlas.map.once('idle', resolve));
    atlas.setStatuses(() => status);
    await idle;
  }, status);
}

/** Pixels of a rectangle of the page as rows of [r, g, b]. */
export async function pixels(page: Page, clip: { x: number; y: number; width: number; height: number }): Promise<number[][][]> {
  const png = (await page.screenshot({ clip })).toString('base64');
  return page.evaluate(async (png) => {
    const bitmap = await createImageBitmap(await (await fetch(`data:image/png;base64,${png}`)).blob());
    const canvas = Object.assign(document.createElement('canvas'), { width: bitmap.width, height: bitmap.height });
    const context = canvas.getContext('2d')!;
    context.drawImage(bitmap, 0, 0);
    const { data, width, height } = context.getImageData(0, 0, bitmap.width, bitmap.height);
    return Array.from({ length: height }, (_, y) => Array.from({ length: width }, (_, x) => [...data.slice((y * width + x) * 4, (y * width + x) * 4 + 3)]));
  }, png);
}

const expedition = ({ certainty = 'documented', points }: TestRoute, i: number): Expedition => ({
  id: `route-${i}`, name: `Route ${i}`, leader: 'Test', people: [], ships: [], startYear: 1850, endYear: 1850,
  regions: ['antarctic'], summary: '', outcome: '', sources: [],
  legs: [{ id: 'leg', mode: 'ice', certainty, source: 'none', waypoints: points.map(([lon, lat]) => ({ lon, lat, basis: 'logged' })) }],
});
