# Routes of Exploration

An interactive map of explorers' journeys: https://joewdavies.github.io/routes-of-exploration/

All routes show at once. Search, filter or tap one to follow it, with its story, stops, dates and sources. Colour shows
the era; a solid, dashed or dotted line shows how well the route is known.

## Run it

Needs Node 24.

```
npm install
npm run dev
```

| Command | What it does |
|---|---|
| `npm run check` | Lint, unit tests, data checks, types and build |
| `npm run e2e` | Browser tests in Chrome and WebKit; build first |
| `npm run data` | Checks and compiles the expedition files |
| `npm run basemap` | Rebuilds the land from Natural Earth |
| `node scripts/build-places.ts cities5000.txt` | Rebuilds the modern place names; the file comes from [GeoNames](https://download.geonames.org/export/dump/) |
| `python scripts/build-relief.py GRAY_LR_SR_OB.tif` | Rebuilds the relief picture from Natural Earth's grey raster |
| `npm run social` | Redraws the preview image and the route map of every expedition; run `npm run dev` first |

Pushing to `main` builds the site and deploys it to GitHub Pages.

## Data

One JSON file per expedition in [`data/expeditions`](data/expeditions), each with its sources and their licences. The rules are in
[`data/README.md`](data/README.md): no coordinate from memory, a source for every place and position, and conjecture marked as such.
Points that only take a line round a coast are ours and are marked `shaping`.

To add one, write the file, run `node scripts/sea-route.ts <id>` to keep sea legs off the land, then
`node scripts/build-data.ts --check <id>`.

## Languages

English, French, German and Spanish. English is the original; [`data/translations`](data/translations) holds the others, keyed by the
English text: `interface.json` for the site, `expeditions.json` for the stories. After changing an English text, add its translations:
`npm run check` names any that are missing. To add a language, add it to `src/data/languages.ts` and give it the two files.
The translations were made by machine and only partly checked; corrections are welcome.

## Credits

- Expedition facts and positions: mostly public domain journals and translations, with Wikipedia (CC BY-SA 4.0, facts only) and
  Wikidata (CC0). Each expedition lists its own; the site's About page lists them all.
- Pictures of 62 expeditions (`public/photos`): from Wikimedia Commons, Wikipedia and scanned books, public domain or CC BY 2.0. Each is credited
  where it is shown, and in its expedition's data file.
- Daily positions of nine voyages: ship logs [transcribed for climate research](https://oldweather.github.io/Expeditions/) by ACRE
  and the Met Office, [Open Government Licence v2.0](https://www.nationalarchives.gov.uk/doc/open-government-licence/version/2/).
- Ocean map: the Spilhaus formulas follow [PROJ](https://proj.org/), MIT licence (`src/geo/proj-LICENSE.txt`).
- Land, ice shelves, rivers, relief and most place names: [Natural Earth](https://www.naturalearthdata.com/), public domain.
- Smaller towns: [GeoNames](https://www.geonames.org/), CC BY 4.0.
- Map: [MapLibre GL JS](https://maplibre.org/), BSD 3-Clause.
- Typeface: [Familjen Grotesk](https://github.com/Familjen-Sthlm/Familjen-Grotesk), SIL Open Font Licence 1.1. The byline is set in
  [Caveat](https://github.com/googlefonts/caveat), under the same licence (`src/assets/caveat-OFL.txt`).

Not connected with the books or websites called "Atlas of Exploration". How the project is built, and why, is in [`PLAN.md`](PLAN.md).

## Licence

The code is under the [MIT licence](LICENSE). The expedition data and texts are under [CC BY 4.0](data/LICENSE.md), apart from
123 positions from OpenStreetMap. The land, map library and typeface keep the licences listed above.
