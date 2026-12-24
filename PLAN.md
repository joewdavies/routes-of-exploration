# Plan

Single tracker for the project. Keep under a page; update at each handover.

## Status

| Task | Owner | Status |
|---|---|---|
| 1. Foundation: schema, pipeline, polar rendering, Ross, Amundsen, Cook | lead | done, reviewed |
| 2. Data: Franklin, Nansen, Lewis and Clark, Hōkūleʻa | data agents | done |
| 2. Data: Zheng He, Ibn Battuta, Xuanzang | data agent | in progress |
| 2. Visual design, search, filters, selection, playback | lead | built, in review |
| 2. **Stop for Joe** with screenshots of the sample | lead | next |
| 3. Scale to about 60 expeditions | - | waiting for Joe |
| 4. Release: accessibility, SEO, copy, credits, deploy. **Ask before publishing** | - | - |

## How it fits together

- `data/expeditions/*.json` -> `scripts/build-data.ts` (schema, checks, compile) -> `public/data` (not committed).
- `public/data/land.json` is committed; rebuild with `npm run basemap`.
- `src/geo` pure geometry. `src/map` all MapLibre code. `src/state` search, filters and URL. `src/ui` the interface.
  `src/data/types.ts` is the contract between build and app; `src/main.ts` joins everything.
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
- **Look: deep water.** One petrol hue for space, sea, land and panel, so only the routes have colour. Era runs from ember
  to ice (`src/data/eras.ts`); the five colours pass the colour-blind check in all pairs and 3:1 on sea, land and panel.
- **Wordmark**: the name underlined with a solid, a dashed and a dotted line, the map's own code for certainty.
- **Type**: Familjen Grotesk (OFL), one family, self-hosted. MapLibre draws its labels from the same files
  (`font-faces`), so there are no glyph PBFs to build.
- **Stop names are HTML** with their own placement (`src/geo/labels.ts`): symbol layers end at 85 degrees, so names on
  either side of the limit could not avoid each other. Names along routes still use MapLibre's collision handling.
- **Long routes** (over about 57 degrees across) are framed on the middle of their stops, not on the whole line.
- Lines run straight between sourced positions. Curving them would look smoother but suggest knowledge we lack.
- **Ocean crossings without an open track** may be joined end to end if marked approximate (Hōkūleʻa).
- TypeScript 6.0, because typescript-eslint does not support 7 yet.
- Browser tests use installed Chrome for real GPU timings. Playwright's full Chromium does not start on this machine.

## Open

- Amundsen's longitudes on the polar march are Framheim's meridian; the book prints only latitudes. Fram's course
  from Gough Island to 150 E is conjectural.
- Franklin: Stromness and Whalefish dates are weakly sourced. Nansen's spring 1895 longitudes are kept as printed, about
  6 degrees too far west. Lewis and Clark: straight lines between camps, not river bends.
- Ross and Amundsen were checked against OCR text, not page scans.
- MapLibre zoom rises with latitude, so the same zoom shows a far bigger globe at the poles: fit views by size.
