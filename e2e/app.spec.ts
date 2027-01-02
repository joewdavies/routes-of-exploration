import AxeBuilder from '@axe-core/playwright';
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
      expect(await titles(page)).toEqual(["Ross's Antarctic expedition"]);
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
      await expect(page.getByRole('heading', { name: "Ross's Antarctic expedition" })).toBeFocused();
      await expect(page.getByRole('heading', { name: 'Sources' })).toBeAttached();
      await expect(page).toHaveURL(/expedition=ross/);
      await expect(page).toHaveTitle(/^Ross's Antarctic expedition/);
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

  test('a mouse shows the name of a route and takes it away again', async ({ page }) => {
    await visit(page);
    const { x, y } = await page.evaluate(() => window.atlas.map.project([1.4, 51.4]));
    await page.mouse.move(x, y);
    await expect(page.locator('.tip')).toBeVisible();
    await page.getByRole('searchbox').hover();
    await expect(page.locator('.tip')).toBeHidden();
  });

  test('the address keeps the place looked at, for reloading, going back and sharing', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    const camera = () => page.evaluate(() => { const { lat, lon, zoom } = window.atlas.camera; return [lat, lon, zoom]; });
    const drag = async () => {
      const before = page.url();
      await page.mouse.move(800, 400);
      await page.mouse.down();
      await page.mouse.move(900, 460, { steps: 6 });
      await page.waitForTimeout(150);
      await page.mouse.up();
      await expect(page).not.toHaveURL(before);
      await isAt(() => new URL(page.url()).searchParams.get('at')!.split(',').map(Number));
    };
    const isAt = async (wanted: () => number[]) => {
      await expect.poll(async () => {
        const seen = await camera();
        return Math.max(...wanted().map((n, i) => Math.abs(n - (seen[i] ?? 0))));
      }).toBeLessThan(0.02);
    };
    for (const map of ['', 'map=flat', 'map=ocean']) {
      await page.goto(`/?${map}#test`);
      await page.waitForFunction(() => window.atlas?.map.loaded());
      await page.waitForFunction((map) => window.atlas.projection === (map.slice(4) || 'globe'), map);
      expect(page.url()).not.toContain('at=');
      await page.getByRole('button', { name: 'Zoom in' }).click();
      await expect(page).toHaveURL(/at=/);
      await drag();
      const seen = await camera();
      await page.reload();
      await page.waitForFunction(() => window.atlas?.map.loaded());
      await isAt(() => seen);

      await page.getByRole('button', { name: /^Ross's Antarctic expedition/ }).click();
      await expect(page).toHaveURL(/expedition=ross/);
      expect(page.url()).not.toContain('at=');
      await page.goBack();
      await isAt(() => seen);
    }
    await page.locator('.languages > summary').click();
    await expect(page.getByRole('link', { name: 'Français' })).toHaveAttribute('href', /map=ocean&at=/);
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Show the whole map' }).click();
    await expect(page).not.toHaveURL(/at=/);
  });

  test('a photo opens in full and closes again, leaving the story open', async ({ page }) => {
    await page.setViewportSize(PHONE);
    await visit(page, '?expedition=peary-henson-north-pole-1908');
    const strip = page.getByRole('button', { name: /^Show the picture: Ooqueah, Ootah, Matthew Henson/ });
    await strip.click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByRole('link', { name: 'Public domain' })).toBeInViewport({ ratio: 1 });
    const { violations } = await new AxeBuilder({ page }).analyze();
    expect(violations.map((v) => v.id)).toEqual([]);
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await expect(page.locator('.details h2')).toBeVisible();
    await strip.click();
    await dialog.getByRole('button', { name: 'Close' }).click();
    await expect(dialog).toHaveCount(0);

    await visit(page, '?expedition=hokulea-tahiti-1976');
    await expect(page.getByRole('heading', { name: 'Sources' })).toBeAttached();
    await expect(page.locator('.photo')).toHaveCount(0);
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

  test('a journey can be paused, looked around in, resumed and sped up', async ({ page }) => {
    await visit(page, '?expedition=amundsen-south-pole-1910');
    const centre = () => page.evaluate(() => window.atlas.map.getCenter().toArray());
    const button = (name: string) => page.getByRole('button', { name, exact: true });
    await button('Play journey').click();
    await button('Speed: 1×').click();
    await expect(button('Speed: 2×')).toBeVisible();
    await expect(page.locator('.caption')).toHaveText(/Madeira|1910/);
    await page.waitForTimeout(1500);
    await button('Pause').click();
    const paused = await centre();
    const caption = await page.locator('.caption').textContent();
    await page.waitForTimeout(400);
    expect(await centre()).toEqual(paused);

    await page.mouse.move(800, 400);
    await page.mouse.down();
    await page.mouse.move(1000, 400, { steps: 5 });
    await page.mouse.up();
    await page.waitForTimeout(600);
    expect(Math.abs((await centre())[0] - paused[0])).toBeGreaterThan(5);
    await expect(page.locator('.caption')).toHaveText(caption!);
    await expect(page.locator('.journey-head')).toBeAttached();

    await button('Resume').click();
    await expect.poll(async () => Math.abs((await centre())[1] - paused[1])).toBeGreaterThan(3);
    await button('Stop').click();
    await expect(button('Play journey')).toBeFocused();
  });

  /** How far the traveller is from the middle of the view, in pixels, and the zoom. */
  const following = (page: Page) => page.evaluate(() => {
    const { map } = window.atlas;
    const middle = map.project(map.getCenter());
    const { x, y, width, height } = document.querySelector('.journey-head')!.getBoundingClientRect();
    return { off: Math.hypot(x + width / 2 - middle.x, y + height / 2 - middle.y), zoom: map.getZoom() };
  });

  test('scrolling zooms a playing journey without letting go of the traveller', async ({ page }) => {
    await visit(page, '?expedition=magellan-elcano-1519');
    await page.getByRole('button', { name: 'Play journey' }).click();
    await page.waitForTimeout(1500);
    const { zoom } = await following(page);
    await page.mouse.move(1000, 250);
    for (let i = 0; i < 6; i++) await page.mouse.wheel(0, -120);
    await expect.poll(async () => (await following(page)).zoom).toBeGreaterThan(zoom + 0.5);
    await expect.poll(async () => (await following(page)).off).toBeLessThan(8);
  });

  test('a phone gets zoom buttons only while a journey plays, and they follow the traveller', async ({ page }) => {
    await page.setViewportSize(PHONE);
    await visit(page, '?expedition=magellan-elcano-1519');
    const buttons = page.locator('.view');
    await expect(buttons).toHaveCSS('opacity', '0');
    await page.getByRole('button', { name: 'Play journey' }).click();
    await expect(buttons).toHaveCSS('opacity', '1');
    await expect(page.getByRole('button', { name: 'Show the whole map' })).toBeHidden();
    await page.waitForTimeout(1500);
    const { zoom } = await following(page);
    await page.getByRole('button', { name: 'Zoom in' }).click();
    await page.getByRole('button', { name: 'Zoom in' }).click();
    await expect.poll(async () => (await following(page)).zoom).toBeGreaterThan(zoom + 1.5);
    await expect.poll(async () => (await following(page)).off).toBeLessThan(8);
    await page.getByRole('button', { name: 'Stop' }).click();
    await expect(buttons).toHaveCSS('opacity', '0');
  });

  test('the view never leaps while a journey plays', async ({ page }) => {
    // Gaps of 8,700 km and more between its parties.
    await visit(page, '?expedition=shackleton-endurance-1914');
    await page.evaluate(() => {
      const steps: number[] = [];
      let before = window.atlas.map.getCenter();
      window.atlas.map.on('move', () => {
        const now = window.atlas.map.getCenter();
        steps.push(before.distanceTo(now) / 1000);
        before = now;
      });
      Object.assign(window, { steps });
    });
    await page.getByRole('button', { name: 'Play journey' }).click();
    await page.getByRole('button', { name: 'Speed: 1×' }).click();
    await expect(page.getByRole('button', { name: 'Play journey' })).toBeVisible({ timeout: 40_000 });
    const steps = await page.evaluate(() => (window as unknown as { steps: number[] }).steps);
    expect(steps.length).toBeGreaterThan(200);
    expect(Math.max(...steps)).toBeLessThan(1500);
  });

  test('the zoom buttons leave the map free on a phone, except for keyboard users', async ({ page }) => {
    await page.setViewportSize(PHONE);
    await visit(page);
    const buttons = page.locator('.view');
    await expect(buttons).toHaveCSS('opacity', '0');
    const { x, y, width, height } = (await buttons.boundingBox())!;
    expect(await page.evaluate(([x, y]) => document.elementFromPoint(x, y)?.closest('.view'), [x + width / 2, y + height / 2])).toBeNull();
    await page.getByRole('button', { name: 'Zoom in' }).focus();
    await expect(buttons).toHaveCSS('opacity', '1');
  });

  test('the buttons zoom, and bring back the whole map without closing the story', async ({ page }) => {
    await visit(page);
    const view = () => page.evaluate(() => [window.atlas.map.getZoom(), window.atlas.map.getCenter().lat]);
    const settled = () => page.waitForFunction(() => !window.atlas.map.isMoving());
    const [zoom, latitude] = await view();
    await page.getByRole('button', { name: 'Zoom in' }).click();
    await expect.poll(async () => (await view())[0]).toBeCloseTo(zoom + 1, 3);
    await page.getByRole('button', { name: 'Zoom out' }).click();
    await expect.poll(async () => (await view())[0]).toBeCloseTo(zoom, 3);
    await page.getByRole('button', { name: /Ross's Antarctic/ }).click();
    await expect.poll(async () => (await view())[1]).toBeLessThan(-30);
    await settled();
    await page.getByRole('button', { name: 'Show the whole map' }).click();
    await expect.poll(async () => (await view())[1]).toBeCloseTo(latitude, 3);
    await expect(page.locator('.details h2')).toBeVisible();
  });

  test('links lead from the map to a page with a picture for every expedition', async ({ page, request }) => {
    await visit(page);
    const count = (await titles(page)).length;
    await page.getByRole('link', { name: 'All expeditions as pages' }).click();
    const links = await page.locator('.index a').evaluateAll((all) => all.map((a) => (a as HTMLAnchorElement).href));
    expect(links).toHaveLength(count);
    await page.goto(links[0]);
    const picture = await page.locator('main img').getAttribute('src');
    expect((await request.get(new URL(picture!, links[0]).href)).headers()['content-type']).toBe('image/jpeg');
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

test.describe('phone details', () => {
  test.use({ viewport: PHONE });
  const handle = (page: Page) => page.locator('.handle');
  const centre = (page: Page) => page.evaluate(() => window.atlas.map.getCenter().toArray());

  for (const viewport of [PHONE, { width: 740, height: 360 }]) {
    test(`the whole player shows while playing at ${viewport.width}px`, async ({ page }) => {
      await page.setViewportSize(viewport);
      for (const id of ['amundsen-south-pole-1910', 'lewis-clark-1804', 'hokulea-tahiti-1976']) {
        await visit(page, `?expedition=${id}`);
        await page.getByRole('button', { name: 'Play journey' }).click();
        await expect(page.locator('#panel')).not.toHaveClass(/open/);
        await expect.poll(async () => {
          const box = (await page.getByRole('button', { name: 'Stop' }).boundingBox())!;
          return box.y + box.height;
        }, id).toBeLessThanOrEqual(viewport.height);
      }
    });
  }

  test('going to a stop survives closing the sheet', async ({ page }) => {
    await visit(page, '?expedition=ross-antarctic-1839');
    await page.getByRole('button', { name: /^Port Louis/ }).click();
    await expect.poll(async () => Math.round((await centre(page))[1])).toBe(-52);
    await handle(page).click();
    await handle(page).click();
    await page.waitForTimeout(600);
    expect(Math.round((await centre(page))[1])).toBe(-52);
  });

  test('turning the phone fits the map to the new space', async ({ page }) => {
    await visit(page, '?expedition=ross-antarctic-1839');
    await page.setViewportSize({ width: 740, height: 360 });
    await expect.poll(async () => page.evaluate(() => {
      const covered = window.innerHeight - document.querySelector('#panel')!.getBoundingClientRect().top;
      return Math.abs(window.atlas.map.getPadding().bottom! - covered);
    })).toBeLessThan(2);
  });

  test('the handle can be dragged with a mouse, and pressed to step through the sizes', async ({ page }) => {
    await visit(page);
    const panel = page.locator('#panel');
    const box = (await handle(page).boundingBox())!;
    await page.mouse.move(180, box.y + 8);
    await page.mouse.down();
    await page.mouse.move(180, 360, { steps: 5 });
    await page.waitForTimeout(150);
    await page.mouse.move(180, 359);
    await page.mouse.up();
    await expect(panel).toHaveClass('panel open');
    await page.waitForTimeout(400);
    await handle(page).click();
    await expect(panel).toHaveClass(/full/);
    await handle(page).click();
    await expect(panel).not.toHaveClass(/open/);
  });

  test('the flat map shows a polar expedition clear of the sheet', async ({ page }) => {
    await visit(page, '?map=flat&expedition=amundsen-south-pole-1910');
    const [pole, sheet] = await page.evaluate(() => [
      window.atlas.map.project(window.atlas.toMap([-163.6, -90])).y,
      document.querySelector('#panel')!.getBoundingClientRect().top,
    ]);
    expect(pole).toBeLessThan(sheet);
  });
});

test.describe('state', () => {
  test.use({ viewport: DESKTOP });

  test('switching to the flat map ends playback', async ({ page }) => {
    await visit(page, '?expedition=ross-antarctic-1839');
    await page.getByRole('button', { name: 'Play journey' }).click();
    await page.getByText('Globe', { exact: true }).click();
    await page.locator('.views').getByRole('button', { name: 'Flat' }).click();
    await expect(page.getByRole('button', { name: 'Play journey' })).toBeVisible();
    await expect(page.locator('.journey-head')).toHaveCount(0);
  });

  test('the ocean map is chosen from the menu, by keyboard too, and shared by its address', async ({ page }) => {
    await visit(page);
    const menu = page.locator('.views > summary');
    await menu.click();
    await page.keyboard.press('Escape');
    await expect(page.locator('.views').getByRole('button', { name: 'Ocean' })).toBeHidden();
    await expect(menu).toBeFocused();
    await page.keyboard.press('Enter');
    await page.locator('.views').getByRole('button', { name: 'Ocean' }).click();
    await expect(page).toHaveURL(/map=ocean/);
    await page.waitForFunction(() => window.atlas.projection === 'ocean' && window.atlas.map.loaded());
    await page.reload();
    await page.waitForFunction(() => window.atlas?.projection === 'ocean');
    await expect(menu).toHaveAccessibleName('Map: Ocean');
  });

  test('says so when the ocean map cannot be downloaded, and keeps the globe', async ({ page }) => {
    await page.route('**/land-ocean.json', (r) => r.abort());
    await visit(page, '?map=ocean');
    await expect(page.getByText('The ocean map did not load.')).toBeVisible();
    await expect(page).not.toHaveURL(/map=ocean/);
    expect(await page.evaluate(() => window.atlas.projection)).toBe('globe');
  });

  test('place names show even on the whole globe, and neither extra moves the map', async ({ page }) => {
    await visit(page);
    const names = () => page.evaluate(() => window.atlas.map.queryRenderedFeatures(undefined, { layers: ['places-main'] }).map((f) => f.properties.name));
    const camera = () => page.evaluate(() => Object.values(window.atlas.camera));
    const flip = async (name: string) => {
      const before = await camera();
      await page.getByRole('switch', { name }).click();
      await page.waitForTimeout(600);
      expect(await camera()).toEqual(before);
    };
    await page.locator('.views > summary').click();
    await flip('Place names');
    await expect.poll(names).toContain('Brazil');
    await page.evaluate(() => window.atlas.map.jumpTo({ center: [80, 20], zoom: 4 }));
    for (const name of ['Relief', 'Place names', 'Relief']) await flip(name);
  });

  test('a map zoomed by one notch of the wheel stays there when the window changes', async ({ page }) => {
    await visit(page, '?expedition=shackleton-endurance-1914');
    await page.waitForTimeout(1300);
    await page.mouse.move(850, 400);
    await page.mouse.wheel(0, -120);
    await expect(page).toHaveURL(/at=/);
    const zoom = () => page.evaluate(() => window.atlas.camera.zoom);
    const before = await zoom();
    await page.setViewportSize({ ...DESKTOP, height: DESKTOP.height - 60 });
    await page.waitForTimeout(1300);
    expect(await zoom()).toBeCloseTo(before, 2);
  });

  test('place names and relief are extras: off and not downloaded until asked for', async ({ page }) => {
    const asked: string[] = [];
    page.on('request', (r) => /places-|relief/.test(r.url()) && asked.push(r.url().replace(/.*data\//, '')));
    const names = () => page.evaluate(() => window.atlas.map.queryRenderedFeatures(undefined, { layers: ['places-main', 'places-towns'] }).map((f) => f.properties.name));
    const zoomTo = (center: [number, number], zoom: number) => page.evaluate(([center, zoom]) => {
      window.atlas.map.jumpTo({ center: window.atlas.toMap(center), zoom });
    }, [center, zoom] as const);
    await visit(page);
    await zoomTo([-3.2, 55.9], 9);
    await page.waitForFunction(() => window.atlas.map.loaded());
    expect(await names()).toEqual([]);
    expect(asked).toEqual([]);

    await page.locator('.views > summary').click();
    const [places, relief] = [page.getByRole('switch', { name: 'Place names' }), page.getByRole('switch', { name: 'Relief' })];
    await expect(places).not.toBeChecked();
    await places.click();
    await expect(places).toBeChecked();
    await expect.poll(names).toContain('Edinburgh');
    await expect.poll(names).toContain('Penicuik');
    await relief.click();
    await expect(page).toHaveURL(/names=on&relief=on/);
    await page.waitForFunction(() => window.atlas.hasRelief);
    expect(asked.sort()).toEqual(['places-en.json', 'places-towns.json', 'relief.webp']);

    // Both come back after the browser has dropped the graphics context.
    await page.waitForFunction(() => window.atlas.map.loaded());
    // A map that has loaded may still be fading in.
    let before: Buffer = Buffer.alloc(0);
    await expect.poll(async () => {
      const last = before;
      before = await page.locator('#map canvas').screenshot();
      return before.equals(last);
    }).toBe(true);
    await page.evaluate(async () => {
      const context = window.atlas.map.getCanvas().getContext('webgl2')!.getExtension('WEBGL_lose_context')!;
      context.loseContext();
      await new Promise((resolve) => setTimeout(resolve, 200));
      context.restoreContext();
      await new Promise((resolve) => setTimeout(resolve, 1000));
    });
    await zoomTo([-3.2, 55.9], 9);
    await expect.poll(names).toContain('Penicuik');
    await expect.poll(async () => (await page.locator('#map canvas').screenshot()).equals(before)).toBe(true);

    for (const view of ['flat', 'ocean']) {
      await page.goto(`/?names=on&map=${view}#test`);
      await page.reload();
      await page.waitForFunction((view) => window.atlas?.projection === view && window.atlas.map.loaded(), view);
      await zoomTo([-3.2, 55.9], 7);
      await expect.poll(names).toContain('Edinburgh');
    }
    await page.locator('.views > summary').click();
    await places.click();
    await expect.poll(names).toEqual([]);
    await expect(page).not.toHaveURL(/names/);
  });

  test('a route is still highlighted when the graphics come back without room for the relief', async ({ page }) => {
    await page.goto('/?relief=on#test');
    await page.waitForFunction(() => window.atlas?.map.getLayer('relief') && window.atlas.map.loaded());
    await page.evaluate(async () => {
      const real = WebGL2RenderingContext.prototype.getProgramParameter;
      WebGL2RenderingContext.prototype.getProgramParameter = function (program, name) {
        return this.getUniformLocation(program, 'u_strength') ? false : real.call(this, program, name);
      };
      const context = window.atlas.map.getCanvas().getContext('webgl2')!.getExtension('WEBGL_lose_context')!;
      context.loseContext();
      await new Promise((resolve) => setTimeout(resolve, 200));
      context.restoreContext();
    });
    await page.waitForTimeout(1500);
    await page.locator('.list button', { hasText: 'Challenger' }).click();
    await expect.poll(() => page.evaluate(() => window.atlas.map.queryRenderedFeatures({ layers: ['selected-solid'] }).some((f) => f.state.status === 'selected'))).toBe(true);
  });

  test('says so when the relief cannot be downloaded', async ({ page }) => {
    await page.route('**/relief.webp', (r) => r.abort());
    await visit(page, '?relief=on');
    await expect(page.getByText('The relief did not load.')).toBeVisible();
    await expect(page.getByRole('switch', { name: 'Relief' })).not.toBeChecked();
  });

  test('counts the visit, its campaign and each expedition opened, but no searches or filters', async ({ page }) => {
    // The real script, told to count on localhost too, with the hits caught before they leave.
    await page.addInitScript(() => Object.assign(window, { goatcounter: { allow_local: true } }));
    const hits: URLSearchParams[] = [];
    await page.route('**/routes-of-exploration.goatcounter.com/**', (r) => {
      hits.push(new URL(r.request().url()).searchParams);
      return r.fulfill({ status: 200 });
    });
    await visit(page, '?q=erebus&utm_source=bluesky&era=1800&utm_campaign=shackleton');
    await page.getByRole('searchbox').fill('terror');
    await page.getByRole('button', { name: /Ross's Antarctic/ }).click();
    await expect.poll(() => hits.length).toBe(2);
    expect(hits.map((h) => [h.get('p'), h.get('e')])).toEqual([['/', null], ['open-ross-antarctic-1839', 'true']]);
    expect(hits.map((h) => h.get('q'))).toEqual(Array(2).fill('?utm_source=bluesky&utm_campaign=shackleton'));
    expect(hits.join()).not.toMatch(/erebus|terror|1800/);
  });

  test('places can be searched as soon as they arrive, and a failed download is tried again', async ({ page }) => {
    let tries = 0;
    let release = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    await page.route('**/data/search-places.json', async (r) => {
      if (++tries === 1) return r.abort();
      await held;
      return r.continue();
    });
    await visit(page, '?q=kealakeku');
    await expect.poll(() => tries).toBeGreaterThan(0);
    await page.getByRole('searchbox').fill('kealakekua');
    await expect.poll(() => tries).toBe(2);
    await expect(page.locator('.reason')).toHaveCount(0);
    release();
    await expect(page.locator('.reason').first()).toHaveText(/^Matches .*Kealakekua/);
    await expect(page).toHaveURL(/q=kealakekua/);
  });

  test('no route stays highlighted after going back or filtering it out', async ({ page }) => {
    const legData = await (await page.request.get('/data/routes.json')).json();
    const names = (await (await page.request.get('/data/index.json')).json()).map((e: { name: string }) => e.name);
    const highlighted = async () => (await legs()).map((id) => names[legData[id].expedition]);
    const legs = () => page.evaluate((count) =>
      [...Array(count).keys()].filter((id) => window.atlas.map.getFeatureState({ source: 'routes', id })?.status === 'selected'), legData.length);
    await visit(page);
    await page.getByRole('button', { name: /Ross's Antarctic/ }).click();
    expect(await highlighted()).not.toEqual([]);
    await page.keyboard.press('Escape');
    expect(await highlighted()).toEqual([]);
    await page.getByRole('searchbox').focus();
    await page.getByRole('button', { name: /Amundsen's South Pole/ }).hover();
    await page.keyboard.type('erebus');
    await expect(page.locator('.list li')).toHaveCount(2);
    // The shorter list may have moved a match under the mouse, which is then rightly shown.
    expect(await highlighted()).not.toContain("Amundsen's South Pole expedition");
  });

  test('the story is not reloaded when the map arrives after it', async ({ page }) => {
    let release = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    await page.route('**/data/routes.json', async (r) => { await held; await r.continue(); });
    await page.goto('/?expedition=ross-antarctic-1839#test');
    await expect(page.getByRole('heading', { name: 'Sources' })).toBeAttached();
    await expect(page.getByRole('button', { name: 'Play journey' })).toBeDisabled();
    await page.locator('.sources a').first().focus();
    release();
    await expect(page.getByRole('button', { name: 'Play journey' })).toBeEnabled();
    await expect(page.locator('.sources a').first()).toBeFocused();
  });
});

test.describe('touch', () => {
  // Without isMobile the browser also claims to support hover, as some phones do.
  test.use({ viewport: PHONE, hasTouch: true });

  const tapThames = async (page: Page) => {
    const { x, y } = await page.evaluate(() => window.atlas.map.project([1.4, 51.4]));
    await page.touchscreen.tap(x, y);
  };
  const choice = (page: Page) => page.getByRole('group', { name: 'Several routes pass here' });

  test('a tap that closes the map menu neither drops the route nor opens another', async ({ page }) => {
    await visit(page, '?expedition=shackleton-endurance-1914&at=-50,-25,3');
    const before = await page.evaluate(() => window.atlas.camera);
    const spot = (hit: boolean) => page.evaluate((hit) => {
      for (let y = 330; y > 90; y -= 8) {
        for (let x = 20; x < 300; x += 8) {
          if (document.elementFromPoint(x, y)?.tagName === 'CANVAS' && window.atlas.pick(x, y).length > 0 === hit) return [x, y] as const;
        }
      }
      throw new Error('No such spot');
    }, hit);
    for (const hit of [true, false]) {
      await page.locator('.views > summary').tap();
      await page.getByRole('switch', { name: 'Place names' }).tap();
      await page.touchscreen.tap(...(await spot(hit)));
      await expect(page.getByRole('switch', { name: 'Place names' })).toBeHidden();
      await page.waitForTimeout(600);
      await expect(page).toHaveURL(/expedition=shackleton/);
      expect(await page.evaluate(() => window.atlas.camera)).toEqual(before);
      await expect(page.locator('.chooser')).toHaveCount(0);
    }
    // The next tap is for the map again.
    await page.touchscreen.tap(...(await spot(false)));
    await expect(page).not.toHaveURL(/expedition=/);
  });

  test('nothing is left floating after a tap', async ({ page }) => {
    await visit(page);
    await tapThames(page);
    await expect(choice(page)).toBeVisible();
    await choice(page).getByRole('button', { name: /Ross/ }).tap();
    await expect(page).toHaveURL(/expedition=ross/);
    await expect(choice(page)).toHaveCount(0);
    await expect(page.locator('.tip')).toBeHidden();
  });

  for (const next of ['#search', '.key summary']) {
    test(`the choice of routes makes way for ${next}`, async ({ page }) => {
      await visit(page);
      await tapThames(page);
      await expect(choice(page)).toBeVisible();
      await page.locator(next).tap();
      await expect(choice(page)).toHaveCount(0);
    });
  }

  test('the choice of routes closes when the map is moved', async ({ page }) => {
    await visit(page);
    await tapThames(page);
    await expect(choice(page)).toBeVisible();
    await page.mouse.move(180, 150);
    await page.mouse.down();
    await page.mouse.move(120, 200, { steps: 4 });
    await expect(choice(page)).toHaveCount(0);
    await page.mouse.up();
  });

  test('nothing pushes the top of the panel out of sight', async ({ page }) => {
    await page.setViewportSize(PHONE);
    await page.goto('/?expedition=challenger-expedition-1872');
    const panel = page.locator('#panel');
    await expect(panel).toHaveClass('panel open');
    await page.locator('.handle').click();
    await page.locator('.handle').click();
    await expect(panel).toHaveClass('panel');
    // Going back puts the focus on a line below the edge of the closed panel.
    await page.locator('.back').click();
    await expect(page.locator('.count')).toBeFocused();
    expect(await panel.evaluate((e) => [e.scrollTop, (e.scrollTop = 20, e.scrollTop)])).toEqual([0, 0]);
    // The search box has to be at the top before the keyboard comes.
    expect(await page.locator('#search').evaluate((e) => (e.focus(), document.querySelector('#panel')!.getBoundingClientRect().top))).toBe(46);
  });

  test('the text scrolls with the map in view, and only the top of the panel resizes it', async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', 'only Chrome can be sent real touches');
    await visit(page, '?expedition=ross-antarctic-1839');
    await expect(page.getByRole('heading', { name: 'Stops' })).toBeAttached();
    const client = await page.context().newCDPSession(page);
    const swipe = async (from: number, to: number) => {
      const send = (type: 'touchStart' | 'touchMove' | 'touchEnd', y?: number) => client.send('Input.dispatchTouchEvent', { type, touchPoints: y === undefined ? [] : [{ x: 180, y }] });
      await send('touchStart', from);
      for (let i = 1; i <= 8; i++) await send('touchMove', from + ((to - from) * i) / 8);
      await send('touchEnd');
      await page.waitForTimeout(500);
    };
    const sheet = () => page.evaluate(() => {
      const panel = document.querySelector<HTMLElement>('#panel')!;
      return { size: panel.className, height: panel.offsetHeight, scrolled: document.querySelector('.details .scroll')!.scrollTop > 0 };
    });
    expect(await sheet()).toMatchObject({ size: 'panel open', scrolled: false });
    await swipe(650, 500);
    expect(await sheet()).toMatchObject({ size: 'panel open', scrolled: true });
    // More than the way back: at the top of the text a further pull must not move the panel.
    await swipe(450, 720);
    await swipe(450, 720);
    expect(await sheet()).toMatchObject({ size: 'panel open', scrolled: false });
    await swipe(400, 100);
    expect(await sheet()).toEqual({ size: 'panel open full', height: PHONE.height - 46, scrolled: false });
    await swipe(600, 450);
    expect(await sheet()).toMatchObject({ size: 'panel open full', scrolled: true });
    await swipe(90, 380);
    expect((await sheet()).size).toBe('panel open');
    await swipe(400, 720);
    expect((await sheet()).size).toBe('panel');
  });

  test('choosing a stop from the tall panel brings the map back', async ({ page }) => {
    await visit(page, '?expedition=ross-antarctic-1839');
    await page.locator('.handle').tap();
    await expect(page.locator('#panel')).toHaveClass(/full/);
    await page.getByRole('button', { name: /^Hobart/ }).first().tap();
    await expect(page.locator('#panel')).toHaveClass('panel open');
  });

  test('a closed panel is only as tall as what it shows', async ({ page }) => {
    await visit(page);
    const height = () => page.evaluate(() => document.querySelector<HTMLElement>('#panel')!.offsetHeight);
    expect(await height()).toBeLessThan(80);
    await visit(page, '?region=arctic');
    const button = (await page.locator('.summary').boundingBox())!;
    expect(button.y + button.height).toBeLessThanOrEqual(PHONE.height + 1);
  });
});
