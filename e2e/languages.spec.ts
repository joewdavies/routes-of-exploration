import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { LANGUAGES, TRANSLATED, folder, type Lang } from '../src/data/languages.ts';
import { readMessages } from '../scripts/translate.ts';

test.use({ viewport: { width: 360, height: 740 } });

for (const lang of TRANSLATED) {
  test(`the map, a story and its page work in ${LANGUAGES[lang]}`, async ({ page }) => {
    const t = readMessages(lang);
    const failed: string[] = [];
    page.on('response', (r) => { if (r.status() >= 400) failed.push(r.url()); });
    await page.goto(`/${folder(lang)}#test`);
    await page.waitForFunction(() => window.atlas?.map.loaded());
    await expect(page.locator('html')).toHaveAttribute('lang', lang);

    // Long words must not push anything off a small phone, or over the name of the site.
    const fits = () => page.evaluate(() => {
      const [name, tools] = ['.wordmark h1', '.tools'].map((s) => document.querySelector(s)!.getBoundingClientRect());
      return document.documentElement.scrollWidth <= innerWidth && name.right <= tools.left;
    });
    expect(await fits()).toBe(true);
    await page.locator('.filters-button').click();
    await expect(page.getByText(t['Indian Ocean'], { exact: true })).toBeVisible();
    expect(await fits()).toBe(true);

    await page.goto(`/${folder(lang)}?expedition=ross-antarctic-1839`);
    await expect(page.getByRole('heading', { name: t.Stops })).toBeVisible();
    await expect(page.getByRole('button', { name: t['Play journey'] })).toBeEnabled();
    const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'best-practice']).analyze();
    expect(violations.map((v) => v.id)).toEqual([]);
    expect(await fits()).toBe(true);

    await page.locator('.page-link').first().click();
    await expect(page.locator('main h1')).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('lang', lang);
    expect(await page.locator('main a img').evaluate((i: HTMLImageElement) => i.decode().then(() => i.naturalWidth))).toBe(1200);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.locator('main .button').click();
    await expect(page).toHaveURL(new RegExp(`/${lang}/\\?expedition=ross-antarctic-1839$`));
    expect(failed).toEqual([]);
  });
}

test('changing language keeps the view, but not the search', async ({ page }) => {
  await page.goto('/?expedition=ross-antarctic-1839&q=erebus&era=1400,1800&map=flat');
  const choose = async (lang: Lang) => {
    await page.locator('.languages summary').click();
    await page.locator('.languages').getByRole('link', { name: LANGUAGES[lang] }).click();
  };
  await choose('de');
  await expect(page).toHaveURL(/\/de\/\?expedition=ross-antarctic-1839&era=1400,1800&map=flat$/);
  await choose('en');
  await expect(page).toHaveURL(/[^e]\/\?expedition=ross-antarctic-1839&era=1400,1800&map=flat$/);
  await expect(page.getByRole('heading', { name: 'Stops' })).toBeVisible();
});
