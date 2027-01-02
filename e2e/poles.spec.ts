import { expect, test } from '@playwright/test';
import { angle, toVec } from '../src/geo/sphere.ts';
import { MERCATOR_LIMIT } from '../src/data/types.ts';
import { look, open, openWith, pixels, setAll } from './helpers.ts';

test.use({ viewport: { width: 600, height: 600 } });

const tap = (page: import('@playwright/test').Page, x: number, y: number) => page.evaluate(([x, y]) => window.atlas.pick(x, y), [x, y]);

for (const [deviceScaleFactor, hasTouch, zoom] of [[1, false, 1], [2, false, 1], [2, true, 1], [2, true, 2.5]] as const) {
  test.describe(`at ${deviceScaleFactor}x and zoom ${zoom}${hasTouch ? ' on a phone' : ''}`, () => {
    test.use({ deviceScaleFactor, hasTouch });

    test('native and polar sections of a solid line join without a seam', async ({ page }) => {
      await openWith(page, [{ points: [[90, -75], [90, -90]] }]);
      for (const status of ['normal', 'selected', 'faded'] as const) {
        await setAll(page, status);
        await look(page, [90, -MERCATOR_LIMIT], zoom);
        const rows = await pixels(page, { x: 285, y: 270, width: 30, height: 60 });
        const [background] = rows[0];
        // Ink per row, and where its centre lies; a gap, overlap, width change or offset would show in either.
        const ink = rows.map((row) => row.map((p) => p.reduce((sum, c, i) => sum + Math.abs(c - background[i]), 0)));
        const totals = ink.map((row) => row.reduce((a, b) => a + b, 0));
        const centres = ink.map((row, y) => row.reduce((sum, v, x) => sum + v * x, 0) / totals[y] / deviceScaleFactor);
        const mean = totals.reduce((a, b) => a + b, 0) / totals.length;
        expect(mean, status).toBeGreaterThan(20);
        for (const total of totals) expect(Math.abs(total - mean) / mean, status).toBeLessThan(0.06);
        expect(Math.max(...centres) - Math.min(...centres), status).toBeLessThan(0.35);
      }
    });
  });
}

for (const hasTouch of [false, true]) {
  test.describe(hasTouch ? 'on a phone' : 'on a computer', () => {
    test.use({ hasTouch, deviceScaleFactor: 2 });

    test(`routes are ${hasTouch ? 'quieter until the map is closer' : 'equally strong at every zoom'}`, async ({ page }) => {
      // A solid leg is drawn by MapLibre, a dashed one by our own layer.
      await openWith(page, [{ points: [[-10, 0], [10, 0]] }, { certainty: 'approximate', points: [[-10, -3], [10, -3]] }]);
      const strength = async (zoom: number, lat: number) => {
        await look(page, [0, lat], zoom);
        const rows = await pixels(page, { x: 280, y: 290, width: 40, height: 20 });
        return Math.max(...rows.flat().map((p) => p[0]));
      };
      for (const lat of [0, -3]) {
        const gained = (await strength(3.5, lat)) - (await strength(1.5, lat));
        if (hasTouch) expect(gained).toBeGreaterThan(15);
        else expect(Math.abs(gained)).toBeLessThan(8);
      }
    });
  });
}

test('land and sea around the poles have no gaps or spikes', async ({ page }) => {
  await openWith(page, [{ points: [[0, 0], [1, 0]] }]);
  const colours = async (lat: number) => {
    // The whole visible patch lies beyond about 86 degrees: all land in the south, all sea in the north.
    await look(page, [0, lat], 1);
    const y = await page.evaluate((lat) => window.atlas.map.project([0, lat]).y, Math.sign(lat) * 90);
    const rows = await pixels(page, { x: 270, y: Math.round(y) - 30, width: 60, height: 60 });
    return new Set(rows.flat().map((p) => p.join()));
  };
  expect([...(await colours(-87))]).toEqual(['26,71,81']);
  expect([...(await colours(87))]).toEqual(['18,58,67']);
});

test('routes can be tapped at both poles, but not through the globe', async ({ page }) => {
  await openWith(page, [
    { points: [[-163, -80], [-163, -90]] },
    { certainty: 'approximate', points: [[20, 80], [20, 90]] },
    { certainty: 'conjectural', points: [[90, -70], [90, -89]] },
  ]);
  const at = (point: [number, number]) => page.evaluate((point) => window.atlas.map.project(point), point);
  await look(page, [-163, -84], 0);
  const south = await at([-163, -89.5]);
  expect(await tap(page, south.x, south.y)).toContain(0);
  expect(await tap(page, south.x + 15, south.y)).toContain(0);
  await look(page, [20, 84], 0);
  const north = await at([20, 89.5]);
  expect(await tap(page, north.x, north.y)).toEqual([1]);

  await look(page, [0, 40], 0);
  const hits = await page.evaluate(() => {
    const found = new Set<number>();
    for (let x = 0; x < 600; x += 20) for (let y = 0; y < 600; y += 20) for (const e of window.atlas.pick(x, y)) found.add(e);
    return [...found];
  });
  expect(hits).toEqual([1]);
});

test('the far side of the globe is not drawn', async ({ page }) => {
  await openWith(page, [{ certainty: 'approximate', points: [[170, -60], [170, -90], [-170, -60]] }]);
  await look(page, [0, 30], 0);
  const box = { x: 0, y: 0, width: 600, height: 500 };
  const shown = await pixels(page, box);
  await setAll(page, 'hidden');
  expect(shown).toEqual(await pixels(page, box));
});

test('dashes keep their length from the equator to the pole', async ({ page }) => {
  await openWith(page, [{ certainty: 'approximate', points: [[90, 0], [90, -45], [90, -90]] }]);
  const dashes = async (lat: number, zoom: number) => {
    await look(page, [90, lat], zoom);
    const rows = await pixels(page, { x: 290, y: 190, width: 20, height: 150 });
    const [background] = rows[0];
    const on = rows.map((row) => row.some((p) => Math.abs(p[1] - background[1]) > 40));
    return on.filter((v, y) => v && !on[y - 1]).length;
  };
  // The same ground scale at three latitudes: zoom offsets cancel the Mercator scale factor.
  const counts = [await dashes(-45, 2.5), await dashes(-78, 0.73), await dashes(-85, -0.52)];
  expect(Math.max(...counts) - Math.min(...counts)).toBeLessThanOrEqual(2);
  expect(counts[0]).toBeGreaterThan(12);
});

for (const [pole, zoom] of [[-90, 0], [90, 0], [-90, 3]] as const) {
  test(`a drag at zoom ${zoom} goes on over the pole at ${pole}, with the grabbed place under the pointer`, async ({ page }) => {
    await page.setViewportSize({ width: 800, height: 700 });
    await openWith(page, [{ points: [[0, -60], [0, 60]] }]);
    await look(page, [30, pole * (zoom ? 0.995 : 0.9)], zoom);
    const state = (x: number, y: number) => page.evaluate(([x, y]) => {
      const { map } = window.atlas;
      const { lng, lat } = map.unproject([x, y]);
      return { place: [lng, lat] as [number, number], lat: map.getCenter().lat, bearing: map.getBearing() };
    }, [x, y]);
    const step = Math.sign(pole) * 7;
    let [x, y] = [430, 350 - step * 12];
    await page.mouse.move(x, y);
    await page.mouse.down();
    let grabbed: [number, number] | undefined;
    for (let i = 0; i < 26; i++) {
      await page.mouse.move((x += 2), (y += step));
      await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
      if (i === 2) grabbed = (await state(x, y)).place;
      if (grabbed) expect(angle(toVec((await state(x, y)).place), toVec(grabbed)) * (180 / Math.PI)).toBeLessThan(0.5);
    }
    const { lat, bearing } = await state(x, y);
    await page.mouse.up();
    expect(Math.abs(lat)).toBeLessThan(89);
    expect(Math.abs(bearing)).toBeGreaterThan(90);
  });
}

test('the flat map reaches both poles, true to distance along a meridian', async ({ page }) => {
  await openWith(page, [{ points: [[0, -60], [0, -90]] }, { certainty: 'approximate', points: [[20, 70], [20, 90]] }]);
  await look(page, [0, 0], 0, 'flat');
  const y = (lat: number) => page.evaluate((lat) => window.atlas.map.project(window.atlas.toMap([0, lat])).y, lat);
  const steps = [(await y(-90)) - (await y(-80)), (await y(0)) - (await y(10)), (await y(80)) - (await y(90))];
  for (const step of steps) expect(step).toBeCloseTo(steps[0], 3);
  const south = await page.evaluate(() => window.atlas.map.project(window.atlas.toMap([0, -89.5])));
  expect(await tap(page, south.x, south.y)).toEqual([0]);
  const north = await page.evaluate(() => window.atlas.map.project(window.atlas.toMap([20, 89.5])));
  expect(await tap(page, north.x, north.y)).toEqual([1]);
});

test('real routes load without errors', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await open(page);
  expect(errors).toEqual([]);
});
