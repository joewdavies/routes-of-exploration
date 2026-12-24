import { expect, test } from '@playwright/test';
import { open, openWith, type TestRoute } from './helpers.ts';

const BYTES_PER_SECOND_4G = (9 * 1024 * 1024) / 8;

/** As many routes as the finished atlas should have, wandering over the whole globe. */
const wanderings: TestRoute[] = Array.from({ length: 60 }, (_, i) => ({
  certainty: (['documented', 'documented', 'approximate', 'conjectural'] as const)[i % 4],
  points: Array.from({ length: 100 }, (_, j) => {
    const lon = ((i * 47 + j * 3.1 + 540) % 360) - 180;
    return [lon, 78 * Math.sin(i + j / (9 + (i % 7)))] as [number, number];
  }),
}));

test('panning stays smooth with 60 routes and a 4x slower CPU', async ({ page }, info) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openWith(page, wanderings);
  const gpu = await page.evaluate(() => {
    const gl = document.createElement('canvas').getContext('webgl2')!;
    return String(gl.getParameter(gl.getExtension('WEBGL_debug_renderer_info')!.UNMASKED_RENDERER_WEBGL));
  });
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  await page.evaluate(() => {
    const times: number[] = [];
    Object.assign(window, { times });
    const tick = (t: number) => {
      times.push(t);
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  for (let sweep = 0; sweep < 4; sweep++) {
    await page.mouse.move(60, 300);
    await page.mouse.down();
    await page.mouse.move(330, 500, { steps: 40 });
    await page.mouse.up();
  }
  const frames = await page.evaluate(() => {
    const { times } = window as unknown as { times: number[] };
    return times.slice(1).map((t, i) => t - times[i]).sort((a, b) => a - b);
  });
  const at = (q: number) => frames[Math.floor(frames.length * q)].toFixed(1);
  const result = `${gpu}: ${frames.length} frames, median ${at(0.5)} ms, p95 ${at(0.95)} ms, worst ${at(0.999)} ms`;
  info.annotations.push({ type: 'frames', description: result });
  console.log(result);
  // Software rendering says nothing about real devices.
  test.skip(/SwiftShader|llvmpipe|Basic Render/i.test(gpu), 'no GPU');
  expect(Number(at(0.95))).toBeLessThan(34);
});

test('usable within 4 seconds on simulated 4G', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Network.enable');
  await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 170, downloadThroughput: BYTES_PER_SECOND_4G, uploadThroughput: BYTES_PER_SECOND_4G });
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  const start = Date.now();
  await open(page);
  const elapsed = Date.now() - start;
  console.log(`usable after ${elapsed} ms`);
  expect(elapsed).toBeLessThan(4000);
});
