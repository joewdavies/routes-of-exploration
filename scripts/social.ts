/** Draws public/social.png, the preview picture for shared links, from the running dev server. */
import { chromium } from '@playwright/test';
import type { AtlasMap } from '../src/map/atlas-map.ts';

const browser = await chromium.launch({ channel: 'chrome' });
const page = await browser.newPage({ viewport: { width: 1200, height: 630 } });
await page.goto(`${process.argv[2] ?? 'http://localhost:5173'}/#test`);
await page.addStyleTag({
  content: `.panel, .tools, #floating, .maplibregl-control-container { display: none !important }
    .wordmark { top: 236px !important; left: 64px !important }
    .wordmark h1 { width: min-content; font-size: 76px !important; line-height: 1 !important }
    .wordmark svg { margin-top: 18px }
    .wordmark .byline { top: calc(100% + 44px) !important; font-size: 46px !important }`,
});
await page.waitForFunction(() => 'atlas' in window && (window.atlas as AtlasMap).map.loaded());
await page.evaluate(async () => {
  const { map } = window.atlas as AtlasMap;
  const idle = new Promise((resolve) => map.once('idle', resolve));
  map.jumpTo({ center: [-28, 18], zoom: 2.05, padding: { left: 520, top: 0, right: 0, bottom: 0 } });
  await idle;
});
await page.screenshot({ path: 'public/social.png' });
await browser.close();
