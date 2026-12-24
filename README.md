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

Pushing to `main` builds the site and deploys it to GitHub Pages.

## Data

One JSON file per expedition in [`data/expeditions`](data/expeditions), each with its sources and their licences. The rules are in
[`data/README.md`](data/README.md): no coordinate from memory, a source for every point, and conjecture marked as such.

To add one, write the file, run `node scripts/sea-route.ts <id>` to keep sea legs off the land, then
`node scripts/build-data.ts --check <id>`.

## Credits

- Expedition facts and positions: mostly public domain journals and translations, with Wikipedia (CC BY-SA 4.0, facts only) and
  Wikidata (CC0). Each expedition lists its own; the site's About page lists them all.
- Land and ice shelves: [Natural Earth](https://www.naturalearthdata.com/), public domain.
- Map: [MapLibre GL JS](https://maplibre.org/), BSD 3-Clause.
- Typeface: [Familjen Grotesk](https://github.com/Familjen-Sthlm/Familjen-Grotesk), SIL Open Font Licence 1.1.

Not connected with the books or websites called "Atlas of Exploration". How the project is built, and why, is in [`PLAN.md`](PLAN.md).
