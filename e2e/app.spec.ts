import { expect, test, type Page } from '@playwright/test';

const PHONE = { width: 360, height: 740 };
const DESKTOP = { width: 1280, height: 800 };

async function visit(page: Page, query = ''): Promise<void> {
  await page.goto(`/${query}#test`);
  await page.waitForFunction(() => window.atlas?.map.loaded());
}
const titles = (page: Page) => page.locator('.list .title').allTextContents();

for (const [name, viewport] of [['phone', PHONE], ['desktop', DESKTOP]] as const) {
  test.describe(name, () => {
    test.use({ viewport });

    test('search, filter, empty state and reset, all kept in the URL', async ({ page }) => {
      await visit(page);
      const all = await titles(page);
      await page.getByRole('searchbox').fill('erebus');
      await expect(page.locator('.list li')).toHaveCount(2);
      await expect(page.locator('.reason').first()).toHaveText('Matches HMS Erebus');
      await expect(page).toHaveURL(/q=erebus/);
      await page.getByRole('button', { name: /^Filters/ }).click();
      await page.getByRole('button', { name: 'Antarctic', exact: true }).click();
      expect(await titles(page)).toEqual(["Ross's Antarctic Expedition"]);
      await page.reload();
      await expect(page.locator('.count')).toHaveText(`1 of ${all.length} expeditions`);
      await page.getByRole('searchbox').fill('zzz');
      await page.getByRole('button', { name: 'Show all expeditions' }).click();
      expect(await titles(page)).toEqual(all);
      expect(new URL(page.url()).search).toBe('');
    });

    test('selecting opens the story, and back returns to the list', async ({ page }) => {
      await visit(page);
      await page.getByRole('searchbox').focus();
      await page.getByRole('button', { name: /Ross's Antarctic/ }).click();
      await expect(page.getByRole('heading', { name: "Ross's Antarctic Expedition" })).toBeFocused();
      await expect(page.getByRole('heading', { name: 'Sources' })).toBeAttached();
      await expect(page).toHaveURL(/expedition=ross/);
      await expect(page).toHaveTitle(/^Ross's Antarctic Expedition/);
      await page.goBack();
      await expect(page.getByRole('searchbox')).toBeVisible();
      await page.goForward();
      await page.keyboard.press('Escape');
      await expect(page.getByRole('button', { name: /Ross's Antarctic/ })).toBeFocused();
    });

    test('the panel leaves most of the map free and nothing runs off the side', async ({ page }) => {
      await visit(page, '?expedition=ross-antarctic-1839');
      const box = (await page.locator('#panel').boundingBox())!;
      expect((box.width * box.height) / (viewport.width * viewport.height)).toBeLessThan(0.55);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(viewport.width);
      const wordmark = (await page.locator('.wordmark').boundingBox())!;
      const tools = (await page.locator('#tools').boundingBox())!;
      expect(wordmark.x + wordmark.width).toBeLessThan(tools.x);
    });

    test('every control is at least 44px high', async ({ page }) => {
      await visit(page);
      await page.getByRole('button', { name: /^Filters/ }).click();
      const small = () => page.evaluate(() =>
        [...document.querySelectorAll('button:not(.handle), input, summary')]
          .filter((e) => (e as HTMLElement).offsetParent && (e as HTMLElement).offsetHeight < 44)
          .map((e) => e.textContent));
      expect(await small()).toEqual([]);
      await page.getByRole('button', { name: /Ross's Antarctic/ }).click();
      await expect(page.getByRole('heading', { name: 'Stops' })).toBeAttached();
      expect(await small()).toEqual([]);
    });
  });
}

test.describe('map', () => {
  test.use({ viewport: DESKTOP });

  test('a tap where several routes meet offers a choice', async ({ page }) => {
    await visit(page);
    // The Thames estuary, where many of these voyages began.
    const { x, y } = await page.evaluate(() => window.atlas.map.project([1.4, 51.4]));
    await page.mouse.click(x, y);
    const choice = page.getByRole('group', { name: 'Several routes pass here' }).getByRole('button');
    expect(await choice.count()).toBeGreaterThan(1);
    await choice.filter({ hasText: 'Ross' }).click();
    await expect(page).toHaveURL(/expedition=ross/);
  });

  test('a journey plays, reports where it is and can be stopped', async ({ page }) => {
    await visit(page, '?expedition=amundsen-south-pole-1910');
    await page.getByRole('button', { name: 'Play journey' }).click();
    await expect(page.locator('.caption')).toHaveText(/1910/);
    await expect(page.locator('.journey-head')).toBeAttached();
    await page.getByRole('button', { name: 'Stop' }).click();
    await expect(page.locator('.journey-head')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Play journey' })).toBeVisible();
  });

  test('without WebGL the list still works', async ({ page }) => {
    await page.addInitScript(() => {
      const original = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, type: string, ...rest: unknown[]) {
        return type.startsWith('webgl') ? null : (original as (...args: unknown[]) => unknown).call(this, type, ...rest);
      } as typeof original;
    });
    await page.goto('/');
    await expect(page.locator('.map-message')).toContainText('cannot draw the map');
    await page.getByRole('button', { name: /Ross's Antarctic/ }).click();
    await expect(page.getByRole('heading', { name: 'Sources' })).toBeAttached();
  });
});
