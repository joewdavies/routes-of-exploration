# Expedition data

One JSON file per expedition in `expeditions/`, named after its `id`. The schema, with comments, is
`scripts/schema.ts`. Validate with `node scripts/build-data.ts --check <id>`.

## Rules

- Never write a coordinate from memory. Read it in a source, or look the named place up in a gazetteer.
- `basis` says where each coordinate came from. Printed latitude and longitude is `logged`. A place named in the
  source with coordinates from Wikidata, GeoNames or similar is `gazetteer`, with `coordSource` set.
- `shaping` points only keep a sea leg off the land. Use as few as possible: they
  may not make a `documented` leg more than 30% longer, and each must lie within 600 km of a neighbour. They must not stand
  in for an unknown course across open sea. Join the two ends with a `conjectural` leg instead (`scripts/sea-route.ts`
  adds the points that round the capes), or leave a gap.
- `river` points follow the mapped river, from Natural Earth, between places on a `river` leg. `scripts/river-route.ts`
  adds them; it is the modern course, and Natural Earth simplifies the bends.
- Daily positions come from the ship's log where one is printed or transcribed, minus those that would move the line by less
  than about 8 km. Dead reckoning corrected between known positions is `derived`, with a note.
- `party` on a leg names the group that travelled it, where an expedition split up; it heads their stops.
- `ref` must let a reader find the statement: journal date, chapter or page.
- `documented`: the source gives positions or an unbroken chain of named places. `approximate`: the course is
  known only in outline. `conjectural`: inferred, disputed, or after the last confirmed evidence.
- Longitudes in old sources may use another prime meridian (Paris, Ferro) or be in error. Say so in `note`.
- Dates as printed in the source; ships crossing the 180th meridian often did not change date.
- Only use sources that are public domain or openly licensed. If a licence is unclear, follow it to its primary
  source and use that. Record the licence in `sources`.
- Write `summary` and `outcome` in your own words, plainly. Do not say "discovered" of inhabited places. Name
  Indigenous guides and companions where the sources document them.
