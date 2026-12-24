# Plan

Single tracker for the project. Keep under a page; update at each handover.

## Status

| Task | Owner | Status |
|---|---|---|
| 1. Foundation: schema, pipeline, basemap, polar rendering spike | lead | done, in review |
| 1. Data: Ross, Amundsen, Cook's Endeavour | data agents | in progress |
| 2. Sample: 10 expeditions, visual design, search, filters, selection. **Stop for Joe** | - | next |
| 3. Scale to about 60 expeditions | - | waiting for Joe |
| 4. Release: accessibility, SEO, copy, credits, deploy. **Ask before publishing** | - | - |

## How it fits together

- `data/expeditions/*.json` -> `scripts/build-data.ts` (schema, checks, compile) -> `public/data` (not committed).
- `public/data/land.json` is committed; rebuild with `npm run basemap`.
- `src/geo` pure geometry. `src/map` all MapLibre code. `src/data/types.ts` the contract between build and app.
- `npm run dev`, `npm run check` (lint, tests, types, build), `npm run e2e` (needs a build first).

## Decisions

- **Who draws what.** Native layers draw solid routes to 85.05 degrees and everything on the flat map. On the globe
  `GlobeRoutes` (custom WebGL layer) draws the rest beyond 85.05 and *all* dashed and dotted legs. Native dashes are
  measured in Mercator units, so on the globe they shrink towards the poles (to a quarter at 78 degrees).
- **Style lives in one place**, `route-style.ts`, read by both renderers. The seam is tested pixel by pixel.
- **Picking** on the globe is done on the CPU against the drawn camera, for all routes; the flat map queries MapLibre.
- **Max zoom 9.** MapLibre's globe turns into Mercator at 11 to 12, and the data does not justify going closer.
- **Pole marker** is an HTML button on the flat map, one per expedition and pole.
- `basis` on every waypoint records how its coordinate was obtained; `shaping` points are never shown as stops.
- Glyphs and labels wait for milestone 2, because the font is a design choice. Colours are placeholders until then.
- TypeScript 6.0, because typescript-eslint does not support 7 yet.
- Browser tests use installed Chrome for real GPU timings. Playwright's full Chromium does not start on this machine.

## Open

- The Benford site shows "Atlas of Exploration" as its own on-page title. Joe to decide if we keep the name.
