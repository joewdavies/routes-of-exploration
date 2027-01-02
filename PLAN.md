# Plan

Single tracker for the project. Keep under a page; update at each handover.

## Status

| Task | Status |
|---|---|
| 1. Foundation: schema, pipeline, polar rendering | done, reviewed |
| 2. Sample of ten, visual design, search, filters, playback | done, approved by Joe |
| 3. Sixty expeditions, then 36 more | done, reviewed |
| 4. Release: accessibility, SEO pages, credits, deploy workflow | done, reviewed; live on GitHub Pages |

## How it fits together

- `data/expeditions/*.json` -> `scripts/build-data.ts` (schema, checks, compile) -> `public/data` (not committed).
- `public/data/land.json` and `land-ocean.json` are committed; rebuild with `npm run basemap`.
- Place names and relief are extras in the map menu, off by default and loaded on demand; the plain basemap stays the default (Joe). Rebuilding them: README.
- `src/geo` pure geometry. `src/map` all MapLibre code. `src/state` search, filters and URL. `src/ui` the interface.
  `src/data/types.ts` is the contract between build and app; `src/main.ts` joins everything.
- `npm run dev`, `npm run check` (lint, tests, types, build), `npm run e2e` (needs a build first).

## Decisions

- **Name: Routes of Exploration** (Joe). The Benford site already shows "Atlas of Exploration" on its page.
- **Who draws what.** Native layers draw solid routes to 85.05 degrees on the globe, and everything on the flat map. On the globe
  `GlobeRoutes` (custom WebGL layer) draws the rest beyond 85.05 and *all* dashed and dotted legs. Native dashes are
  measured in Mercator units, so on the globe they shrink towards the poles (to a quarter at 78 degrees).
- **Style lives in one place**, `route-style.ts`, read by both renderers. The seam is tested pixel by pixel.
- **Near the poles** (from 70 degrees) a drag rolls the globe freely, so it can cross the pole; elsewhere north stays up
  (`src/geo/roll.ts`).
- **Picking** is done on the CPU for both projections, nearest route first (`src/geo/pick.ts`).
- **Style setup runs on every `style.load`**, because MapLibre drops custom layers and feature state when a WebGL
  context is lost and restored. `setProjection` and `setStatuses` are safe to call at any time.
- **Shaping points** only round coasts. The checks reject them in open sea and cap how much longer they make a documented leg.
- **Max zoom 9.** MapLibre's globe turns into Mercator at 11 to 12, and the data does not justify going closer.
- **Flat map: equidistant cylindrical, not Mercator** (Joe). North-south distances are true, as are east-west ones along
  40 degrees. It shows both poles, so no route is cut and the "continues to the pole" marker is gone. MapLibre can only draw
  Mercator, so `src/geo/plane.ts` shifts our bundled coordinates; flat layers are copies prefixed `flat-`.
- **Ocean map: Spilhaus** (Joe). `src/geo/ocean.ts` follows PROJ and is tested against it. Routes are cut at the edge in the
  browser, land at build time; `land-ocean.json` and the `ocean-` layers load only when the map is first chosen.
  East-west distances still stretch towards the poles; the key says so, and the globe stays the default.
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
- **Retraced stretches are drawn once** (`src/geo/retrace.ts`); two overlapping dashed lines would look solid.
- **Unrecorded stretches** are joined end to end with a dotted leg, never given invented midpoints. `scripts/sea-route.ts`
  takes sea legs the shortest way round the land; run it after any change to one. Lines still touch land where a sourced
  point lies inside our simplified coast, as we never move those.
- **Address** (Joe): keeps the place looked at (`at=lat,lon,zoom`) once the user has moved the map.
- **Points between waypoints every 2 degrees**: own code and data stay under the 200 KB budget (about 185 KB gzipped with 96 expeditions).
- **Static pages** come from a Vite plugin, `scripts/pages.ts`. The site address is set once, in `.env`.
- **Languages** (Joe): French, German and Spanish, each with its own pages (`/fr/` and so on), so search engines find them.
  English texts are the keys: `t('Filters')` in code, `data/translations/<lang>/*.json` for the rest. The build stops if a text
  has no translation; names of people, ships and places are listed only where they differ. Machine-translated, spot-checked.
  Route pictures and source titles stay in English.
- **Licences** (Joe): MIT for the code, CC BY 4.0 for the data, except the OpenStreetMap positions (`data/LICENSE.md`).
- **`party` on a leg** heads its stops where an expedition split up.
- TypeScript 6.0, because typescript-eslint does not support 7 yet.
- Browser tests use installed Chrome for real GPU timings. Playwright's full Chromium does not start on this machine.

## Open

- Amundsen's longitudes on the polar march are Framheim's meridian; the book prints only latitudes. Fram's course
  from Gough Island to 150 E is conjectural.
- Franklin: Stromness and Whalefish dates are weakly sourced. Nansen's spring 1895 longitudes are kept as printed, about
  6 degrees too far west. Mackenzie overland and Bellingshausen in the ice are rough.
- Several medieval
  place names are only partly matched to modern ones. Zheng He's detached squadrons rest on Dreyer as cited by Wikipedia.
- Weakest routes: Hanno, Nearchus and Leif Erikson (places disputed); Ibn Fadlan, Hasekura, Shirase, Norge (Wikipedia
  only); Magellan's and Quirós's ocean longitudes are our dead reckoning from the pilots' logs; Peary's and Scott's ice marches use an assumed meridian.
- Pytheas is mostly conjecture (rival theories drawn side by side); Hedin's 1896 Tibet crossing has no locatable points;
  Stanley's printed longitudes near Lake Tanganyika are moved 0.47 degrees west, by his error at Ujiji. David-Néel left out: her book is
  in EU copyright and free sources give no itinerary.
- Last 12 (Joe asked for more): Coronado's plains route is debated; Nansen's Greenland longitudes, Kingsley's Agonjo and most of Leichhardt's
  longitudes are estimates; Kinthup recalled his journey two years later; Przhevalsky has gaps of 1,000 km.
- No physical phone or screen reader tested.
- Gaps are left open where a source names no stations (Dunhuang to Chang'an, Ibn Battuta's Sumatra to China).
- Ross and Amundsen were checked against OCR text, not page scans.
- MapLibre zoom rises with latitude, so the same zoom shows a far bigger globe at the poles: fit views by size.

## Route detail
`routes.json` holds only real points and the browser curves them. 14 expeditions follow transcribed daily logs (Open Government
Licence), river legs follow Natural Earth (`scripts/river-route.ts`), the rest printed journals. Sourced positions, rivers aside: 6455 in the first 60 in December 2026, more since.
- **Checked December 2026:** every route compared with its sources. Worst errors fixed: Bellingshausen (misread digits, 2,200 km),
  Amundsen's *Fram* cruise (555 km), Cook 2 (one log a day ahead), La Pérouse (wrong longitude column, 350 km).
- **Limits of that check:** where a book prints no position, it shows the traveller was there, not that the modern place is right.
- **Ancient and medieval places** (13 routes, 685 places) compared with scholarly gazetteers: 3 were wrong and are moved, 22 are
  contested, and the main rival locations are named in the notes; 93 could not be checked.
- **Way check:** 245 long undocumented stretches compared with the travellers' own words: wrong mode or road in 14 routes, now corrected
  (worst: Ibn Battuta's boats, La Salle across Lake Michigan). Not placeable: De Soto west, Hedin's Arka-tagh, Polo's Pamir and Tebet.
- **Sea check:** 324 long passages on 37 voyages read again for calls and printed positions: 335 points added. Worst errors fixed: Rasmussen's ship
  drawn north of Greenland, Cook 2 without Ascension and Fernando de Noronha, Niebuhr without Iceland, Drake and Beagle round Tierra del Fuego
  (the Narrows are closed on our coast; their shaping points are set by hand, so do not remove them). Islands only sighted from afar are left out.
  Then Bougainville and Bellingshausen were read in full (he went up New Ireland's east coast, not the west; Pentecost was only seen), and
  Malaspina's tables to Sydney and home were typed in from the page images, which are clear where the text layer is not.
  His whole table is now in. Vancouver (inside passages, Cook Inlet; early-1795 log longitudes were dead reckoning, moved to the chronometer),
  D'Urville and Cook's third voyage (log longitudes off Ireland moved to fit the landfall) were searched by keyword, not read page by page.
  Every logged voyage (18) was then tested for longitude drift where it meets dated land. Stretches of Flinders, Vancouver, La Pérouse
  and the Beagle were moved to fit printed positions or sightings; drift under about 100 km would not show up in that test.
- **Land journeys:** Barth, Hedin, Kawaguchi, Park, Hearne and Rasmussen compared with their books again: about 215 places added. Worst gaps fixed:
  Park's march to Dali was missing, and Hedin's second trip to Fort Pamir. Barth, Hedin and Rasmussen were partly searched by keyword, not read whole.
  Hedin's last lake before the 1895 desert crossing is an estimate (see its note).
- **Second land check:** Leichhardt (late 1844 was 60-80 km too far west), Przhevalsky (Dulan, Dengkou, Nomokhun and both Koko Nor points moved; Gobi now follows his latitude table)
  and Burton and Speke (Speke's lake crossing was missing; printed longitudes shifted by up to 0.34 degrees to fit places that keep their names). Burton's volume 1 was not read whole.
- **Printed positions (2026-12-29):** the other land routes' printed longitudes were compared with places and rivers that keep their names. Corrected Stanley's two lakes, Livingstone in Angola, Rae, Nain Singh and Rondon. Mackenzie (Wapiti instead of Parsnip), Pfeiffer (Hooghly instead of Sundarbans) and Niebuhr (Nile instead of the coast to Rosetta) had been sent along the wrong water by `river-route.ts`; all river legs were scanned for detours.
- **River check (2026-12-29):** every river leg compared with the river its source names. Wrong water fixed on Cartier (Jacques-Cartier and Richelieu rivers), La Condamine (across Marajó) and Orellana (up the Rio Negro and back); Stanley's first Lualaba points moved onto the river; about 40 straight stretches on 16 routes now follow OpenStreetMap river lines. `river-route.ts` can pick a wrong river: name the river under each point before trusting it.
- **Support check (2027-01-02):** looked for solid lines resting on few points. Ross gained about 145 dated positions from the tables in Sabine's Contributions to Terrestrial Magnetism III, V and VI (Phil. Trans. 1842-44), read from page images; no table covers his voyage home, now dashed. Also dashed: Kotzebue's first Atlantic and Pacific legs, *Fram* across the Ross Sea, Cook's second voyage from St Helena home, Humboldt's Trujillo-Lima road. Pfeiffer's India now names 20 more of her halts. Same-name and detour scans found no wrong town.
- **Still thin, no usable fuller source:** Hōkūleʻa, Przhevalsky (Urga to Kalgan names no place), Bougainville, Amundsen's march (no printed longitudes), Hanno, Dias, Leif Erikson,
  Nearchus, Zhang Qian, Hasekura. Scott's sledge positions are printed in Simpson 1923, in UK copyright until 2035: not used.

## Pictures
One per expedition where a free one exists, in `public/photos`, credited under `photo` in the data: 25 photographs, 37 older pictures.
Older pictures are by someone on the voyage or of its time, never later imaginings; the caption says if the artist was not there.
None used for Coronado, Ibn Jubayr, Kinthup, Quirós, Pytheas, Evliya Çelebi, Dezhnev, Livingstone (only later portraits), Hōkūleʻa and Nain Singh (no free one found).
