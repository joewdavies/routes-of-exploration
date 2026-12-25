import { expect, test } from '@playwright/test';
import { look, openWith, pixels, setAll } from './helpers.ts';
import { packPath, type PackedLeg } from '../src/data/routes.ts';

test.use({ viewport: { width: 600, height: 600 } });

const project = (page: import('@playwright/test').Page, point: [number, number]) => page.evaluate((p) => window.atlas.map.project(window.atlas.toMap(p)), point);

test('polar lines keep their width when the view is centred on the pole', async ({ page }) => {
  await openWith(page, [{ points: [[90, -75], [90, -90], [-90, -75]] }]);
  const widths: number[] = [];
  for (const lat of [-85, -87, -89, -90]) {
    await look(page, [90, lat], 0.5);
    const rows = await pixels(page, { x: 285, y: 290, width: 30, height: 20 });
    const [background] = rows[0];
    widths.push(rows.flat().reduce((sum, p) => sum + Math.abs(p[1] - background[1]), 0));
  }
  expect(Math.min(...widths)).toBeGreaterThan(0.94 * Math.max(...widths));
});

test('routes come back after the graphics context is lost', async ({ page }) => {
  await openWith(page, [
    { certainty: 'approximate', points: [[90, -70], [90, -90]] },
    { points: [[60, -70], [60, -90]] },
  ]);
  await look(page, [75, -80], 0);
  await page.locator('[data-id=route-0]').dispatchEvent('click');
  await look(page, [75, -80], 0);
  const box = { x: 100, y: 100, width: 400, height: 180 };
  const before = await pixels(page, box);
  await page.evaluate(async () => {
    const { map } = window.atlas;
    const context = map.getCanvas().getContext('webgl2')!.getExtension('WEBGL_lose_context')!;
    const settle = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
    context.loseContext();
    await settle(200);
    // Switching while the context is gone must be remembered, not lost.
    window.atlas.setProjection('flat');
    window.atlas.setProjection('globe');
    context.restoreContext();
    await settle(1500);
  });
  await look(page, [75, -80], 0);
  expect(await pixels(page, box)).toEqual(before);
  const { x, y } = await project(page, [90, -87]);
  expect(await page.evaluate(([x, y]) => window.atlas.pick(x, y)[0], [x, y])).toBe(0);
});

test('taps select the nearest route first, on every copy of the flat map', async ({ page }) => {
  await openWith(page, [{ points: [[0, -30], [0, 30]] }, { points: [[3, -30], [3, 30]] }]);
  for (const projection of ['flat', 'globe'] as const) {
    await look(page, [1.5, 0], 2, projection);
    for (const [lon, expected] of [[0, 0], [3, 1]]) {
      const { x, y } = await project(page, [lon, 0]);
      expect(await page.evaluate(([x, y]) => window.atlas.pick(x, y), [x, y]), projection).toEqual([expected, 1 - expected]);
    }
  }
  await look(page, [170, 0], 0, 'flat');
  const { x, y } = await project(page, [360, 0]);
  expect(await page.evaluate(([x, y]) => window.atlas.pick(x, y)[0], [x, y])).toBe(0);
});

test('a selected expedition keeps its solid line above its own casing', async ({ page }) => {
  await openWith(page, [{ certainty: 'approximate', points: [[10.4, -20], [10.4, 20]] }]);
  // Second leg of the same expedition, close enough for the casing to overlap.
  await page.route('**/data/routes.json', async (r) => {
    const line = (lon: number) => Array.from({ length: 41 }, (_, i) => [lon, i - 20]);
    const legs: PackedLeg[] = [
      { expedition: 0, certainty: 'documented', mode: 'sea', path: packPath(line(10)) },
      { expedition: 0, certainty: 'approximate', mode: 'sea', path: packPath(line(10.4)) },
    ];
    await r.fulfill({ json: legs });
  });
  await page.reload();
  await page.waitForFunction(() => window.atlas?.map.loaded());
  await setAll(page, 'selected');
  await look(page, [10, 0], 2.5);
  const rows = await pixels(page, { x: 299, y: 250, width: 2, height: 100 });
  // The casing is dark, the line light.
  for (const row of rows) expect(Math.min(...row.map((p) => p[1]))).toBeGreaterThan(150);
});

test('the ocean map draws and picks a route on both sides of its cut', async ({ page }) => {
  await openWith(page, [{ points: [[-75, 40], [-122, 40]] }, { certainty: 'approximate', points: [[-80, -10], [150, -20]] }]);
  await page.locator('.views > summary').click();
  await page.locator('.views').getByRole('button', { name: 'Ocean' }).click();
  await page.waitForFunction(() => window.atlas.projection === 'ocean' && window.atlas.map.loaded());
  for (const [place, expected] of [[[-76, 40.1], 0], [[-121, 40.1], 0], [[-81, -10.4], 1]] as const) {
    await look(page, [...place], 3, 'ocean');
    const { x, y } = await page.evaluate((p) => window.atlas.map.project(window.atlas.toMap([...p])), place);
    expect(await page.evaluate(([x, y]) => window.atlas.pick(x, y), [x, y])).toEqual([expected]);
    const seen = (await pixels(page, { x: x - 30, y: y - 30, width: 60, height: 60 })).flat();
    expect(seen.some(([r]) => r > 100)).toBe(true);
  }
});

test('the projection can be set straight after the map is created', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.addInitScript(() => {
    let atlas: Window['atlas'];
    Object.defineProperty(window, 'atlas', {
      get: () => atlas,
      set: (value: Window['atlas']) => {
        atlas = value;
        atlas.setProjection('flat');
      },
    });
  });
  await openWith(page, [{ points: [[0, 0], [10, 0]] }]);
  expect(errors).toEqual([]);
  expect(await page.evaluate(() => window.atlas.map.getProjection()?.type)).toBe('mercator');
});
