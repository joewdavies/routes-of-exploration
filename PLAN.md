# Plan

Single tracker for the project. Keep under a page; update at each handover.

## Status

| Task | Owner | Status |
|---|---|---|
| 1. Foundation: schema, pipeline, polar rendering, Ross, Amundsen, Cook | lead | done, reviewed |
| 2. Data: Franklin, Nansen, Zheng He, Ibn Battuta, Xuanzang, Lewis and Clark, Hokule'a | data agents | in progress |
| 2. Sample: 10 expeditions, visual design, search, filters, selection. **Stop for Joe** | lead | next |
| 3. Scale to about 60 expeditions | - | waiting for Joe |
| 4. Release: accessibility, SEO, copy, credits, deploy. **Ask before publishing** | - | - |

## How it fits together

- `data/expeditions/*.json` -> `scripts/build-data.ts` (schema, checks, compile) -> `public/data` (not committed).
- `public/data/land.json` is committed; rebuild with `npm run basemap`.
- `src/geo` pure geometry. `src/map` all MapLibre code. `src/data/types.ts` the contract between build and app.
- `npm run dev`, `npm run check` (lint, tests, types, build), `npm run e2e` (needs a build first).

## Decisions

- **Working name: Routes of Exploration** (Joe). The Benford site already shows "Atlas of Exploration" on its page.
  The folder keeps its old name until the data agents finish; rename it before creating a remote.
- **Who draws what.** Native layers draw solid routes to 85.05 degrees and everything on the flat map. On the globe
  `GlobeRoutes` (custom WebGL layer) draws the rest beyond 85.05 and *all* dashed and dotted legs. Native dashes are
  measured in Mercator units, so on the globe they shrink towards the poles (to a quarter at 78 degrees).
- **Style lives in one place**, `route-style.ts`, read by both renderers. The seam is tested pixel by pixel.
- **Picking** is done on the CPU for both projections, nearest route first (`src/geo/pick.ts`).
- **Style setup runs on every `style.load`**, because MapLibre drops custom layers and feature state when a WebGL
  context is lost and restored. `setProjection` and `setStatuses` are safe to call at any time.
- **Shaping points** only round coasts. The checks reject them in open sea and cap their share of documented legs.
- **Max zoom 9.** MapLibre's globe turns into Mercator at 11 to 12, and the data does not justify going closer.
- **Pole marker** is an HTML button on the flat map, one per expedition and pole.
- `basis` on every waypoint records how its coordinate was obtained; `shaping` points are never shown as stops.
- Glyphs and labels wait for milestone 2, because the font is a design choice. Colours are placeholders until then.
- TypeScript 6.0, because typescript-eslint does not support 7 yet.
- Browser tests use installed Chrome for real GPU timings. Playwright's full Chromium does not start on this machine.

## Open

- Amundsen's longitudes on the polar march are Framheim's meridian; the book prints only latitudes. Fram's course
  from Gough Island to 150 E is conjectural.
- Ross and Amundsen were checked against OCR text, not page scans.
- MapLibre zoom rises with latitude, so the same zoom shows a far bigger globe at the poles: fit views by size.
