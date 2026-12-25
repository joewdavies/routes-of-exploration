import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

const views: Record<string, (page: Page) => Promise<unknown>> = {
  list: (page) => page.goto('/'),
  filters: async (page) => {
    await page.goto('/?era=1800');
    await page.getByRole('button', { name: /Filters/ }).click();
  },
  'empty search': (page) => page.goto('/?q=zzzz'),
  story: async (page) => {
    await page.goto('/?expedition=ross-antarctic-1839');
    await page.getByRole('heading', { name: 'Sources' }).waitFor();
    await expect(page.getByRole('button', { name: 'Play journey' })).toBeEnabled();
  },
  key: async (page) => {
    await page.goto('/?map=flat');
    await page.getByText('Key', { exact: true }).click();
  },
  'map menu': async (page) => {
    await page.goto('/?map=ocean');
    await page.locator('.views > summary').click();
  },
  'about page': (page) => page.goto('/about/'),
  'list page': (page) => page.goto('/expeditions/'),
  'expedition page': (page) => page.goto('/expeditions/ross-antarctic-1839/'),
};

for (const [device, viewport] of Object.entries({ phone: { width: 360, height: 740 }, desktop: { width: 1280, height: 800 } })) {
  for (const [name, open] of Object.entries(views)) {
    test(`${name} on ${device} passes the automated WCAG 2.1 AA rules`, async ({ page }) => {
      await page.setViewportSize(viewport);
      await open(page);
      if (!name.endsWith('page')) {
        await page.locator('.list li, .stops li').first().waitFor({ state: 'attached' });
        await page.locator('.maplibregl-canvas').waitFor();
      }
      const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'best-practice']).analyze();
      expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).slice(0, 4).join(' | ')}`)).toEqual([]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    });
  }
}

test('every visible control can take keyboard focus', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  for (const path of ['/?map=flat', '/?expedition=kon-tiki-1947']) {
    await page.goto(`${path}#test`);
    await page.waitForFunction(() => window.atlas?.map.loaded());
    await page.getByText('Key', { exact: true }).click();
    const missed = await page.evaluate(() => {
      const controls = [...document.querySelectorAll<HTMLElement>('button, a[href], input, summary')];
      return controls.filter((c) => c.checkVisibility() && (c.tabIndex < 0 || (c as HTMLButtonElement).disabled)).map((c) => c.outerHTML.slice(0, 90));
    });
    expect(missed).toEqual([]);
  }
});

test('an expedition can be found, played and closed from the keyboard', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/');
  const focused = () => page.evaluate(() => document.activeElement?.textContent || document.activeElement?.id);
  await page.locator('#search').focus();
  await page.keyboard.type('erebus');
  await page.keyboard.press('Tab');
  expect(await focused()).toMatch(/^Filters/);
  await page.keyboard.press('Tab');
  expect(await focused()).toBe('Clear all');
  await page.keyboard.press('Tab');
  await page.keyboard.press('Enter');
  await expect(page.locator('.details h2')).toBeFocused();
  await expect(page.getByRole('button', { name: 'Play journey' })).toBeEnabled();
  await page.keyboard.press('Tab');
  expect(await focused()).toBe('Play journey');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('button', { name: 'Stop' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: 'Play journey' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('.details')).toBeHidden();
});
