import { existsSync, readFileSync, readdirSync } from 'node:fs';
import type { Plugin } from 'vite';
import { eraOf } from '../src/data/eras.ts';
import { formatDate, formatYears, uncertainty } from '../src/data/format.ts';
import { stopsByParty } from '../src/data/stops.ts';
import type { Expedition } from './schema.ts';

const DIR = 'data/expeditions';
/** Letters such as the macrons in Polynesian and Japanese names; the browser fetches that font file only if a page has them. */
const LATIN_EXT = 'U+0100-02BA,U+02BD-02C5,U+0304,U+0308,U+0329,U+1E00-1E9F,U+1EF2-1EFF';

/** Values are escaped; arrays and `raw` are HTML already. */
type Html = { html: string };
const raw = (html: string): Html => ({ html });
const escape = (text: string) => text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
function html(strings: TemplateStringsArray, ...values: (string | number | Html | Html[])[]): Html {
  const text = values.map((v) => (typeof v === 'object' ? [v].flat().map((x) => x.html).join('') : escape(String(v))));
  return raw(String.raw({ raw: strings }, ...text));
}

interface Page {
  /** Folder below the site root, with a trailing slash. */
  path: string;
  title: string;
  /** In the browser tab and search results, if not the title with the name of the site. */
  fullTitle?: string;
  description: string;
  body: Html;
  /** Below the site root. */
  image?: string;
  type?: string;
  data?: object;
}

function render(page: Page, site: string, fonts: string[]): string {
  const root = '../'.repeat(page.path.split('/').length - 1);
  const css = ['src/tokens.css', 'src/page.css'].map((f) => readFileSync(f, 'utf8')).join('');
  const font = fonts.map((f) => `@font-face{font-family:'Familjen Grotesk Variable';font-weight:400 700;font-display:swap;src:url(${root}${f}) format('woff2')${f.includes('latin-ext') ? `;unicode-range:${LATIN_EXT}` : ''}}`).join('');
  return html`<!doctype html>
<html lang="en-GB">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${page.fullTitle ?? `${page.title} | Routes of Exploration`}</title>
<meta name="description" content="${page.description}">
<link rel="canonical" href="${site}${page.path}">
<meta property="og:type" content="${page.type ?? 'website'}">
<meta property="og:url" content="${site}${page.path}">
<meta property="og:title" content="${page.title}">
<meta property="og:description" content="${page.description}">
<meta property="og:image" content="${site}${page.image ?? 'social.png'}">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta name="twitter:card" content="summary_large_image">
<meta name="theme-color" content="#08232a">
<style>${raw(font + css)}</style>
${page.data ? html`<script type="application/ld+json">${raw(JSON.stringify(page.data).replaceAll('<', '\\u003c'))}</script>` : raw('')}
</head>
<body>
<nav><a class="home" href="${root}">Routes of Exploration</a></nav>
<main>${page.body}</main>
<script data-goatcounter="https://routes-of-exploration.goatcounter.com/count" async src="https://gc.zgo.at/count.js"></script>
</body>
</html>
`.html;
}

const people = (e: Expedition) =>
  e.people.length === 0 ? raw('') : html`<h2>People</h2><ul>${e.people.map((p) => html`<li><strong>${p.name}</strong>, ${p.role}</li>`)}</ul>`;

function sourceItem(s: Expedition['sources'][number]): Html {
  return html`<li><a href="${s.url}">${s.title}</a>${[s.author, s.year].filter(Boolean).map((x) => html`, ${x!}`)}. ${s.licence}.</li>`;
}

/** Cuts a text between words. */
const shorten = (text: string, length: number) => (text.length > length ? `${text.slice(0, length).replace(/[\s,;:–-]+\S*$/, '')}…` : text);

/** Google shows about this many characters of a title and a description. */
const [TITLE, DESCRIPTION] = [60, 160];

/** Those most like it: the same leader first, then shared regions, then the nearest in time. */
function related(e: Expedition, all: Expedition[]): Expedition[] {
  const likeness = (o: Expedition) =>
    (o.leader === e.leader ? 10 : 0) + o.regions.filter((r) => e.regions.includes(r)).length - Math.abs(o.startYear - e.startYear) / 1000;
  return all.filter((o) => o !== e).sort((a, b) => likeness(b) - likeness(a)).slice(0, 4);
}

const linkTo = (e: Expedition, folder: string) =>
  html`<li><a href="${folder}${e.id}/">${e.name}</a> <span class="quiet">${e.leader}, ${formatYears(e)}</span></li>`;

function expeditionPage(e: Expedition, all: Expedition[], site: string): Page {
  const path = `expeditions/${e.id}/`;
  const note = uncertainty(e);
  const sentence = e.summary.match(/^.*?[.!?](?= [A-Z]|$)/)?.[0] ?? e.summary;
  const image = `maps/${e.id}.jpg`;
  if (!existsSync(`public/${image}`)) throw new Error(`public/${image} is missing: run "npm run social"`);
  const title = `${e.name}: route map`;
  const dated = `${title}, ${formatYears(e)}`;
  return {
    path,
    title: `${e.name}, ${formatYears(e)}`,
    fullTitle: dated.length > TITLE ? title : dated,
    description: shorten(`Route map, stops and sources of ${e.name} (${formatYears(e)}). ${sentence}`, DESCRIPTION - 1),
    image,
    type: 'article',
    data: {
      '@context': 'https://schema.org',
      '@type': 'Article',
      headline: e.name,
      description: sentence,
      url: `${site}${path}`,
      image: `${site}${image}`,
      author: { '@type': 'Person', name: 'Joseph Davies', url: new URL('/', site).href },
      inLanguage: 'en-GB',
      about: { '@type': 'Event', name: e.name, startDate: isoYear(e.startYear), endDate: isoYear(e.endYear), performer: e.leader.split(/, | and /).map((name) => ({ '@type': 'Person', name })) },
      isPartOf: { '@type': 'WebSite', name: 'Routes of Exploration', url: site },
      citation: e.sources.map((s) => ({ '@type': 'CreativeWork', name: s.title, url: s.url })),
    },
    body: html`<h1>${e.name}</h1>
<p class="byline" style="--era:${eraOf(e.startYear).color}">${e.leader}, ${formatYears(e)}</p>
<p>${e.summary}</p><p>${e.outcome}</p>
<a href="../../?expedition=${e.id}"><img src="../../${image}" width="1200" height="630" alt="Map of the route of ${e.name}"></a>
<p><a class="button" href="../../?expedition=${e.id}">See the route on the map</a></p>
${note ? html`<p class="quiet">On the map, some of the route is uncertain. ${note}</p>` : raw('')}
${e.ships.length > 0 ? html`<p><strong>${e.ships.length > 1 ? 'Ships' : 'Ship'}</strong> ${e.ships.join(', ')}</p>` : raw('')}
<h2>Stops</h2>
${stopsByParty(e).map(({ party, stops }) => html`${party ? html`<h3>${party}</h3>` : raw('')}<ol class="stops">${stops.map((w) => html`<li><strong>${w.place ?? 'At sea'}</strong>${w.date ? html`, ${formatDate(w.date)}` : raw('')}${w.note ? html`<p>${w.note}</p>` : raw('')}</li>`)}</ol>`)}
${people(e)}
<h2>Sources</h2>
<ul>${e.sources.map(sourceItem)}</ul>
<h2>Related expeditions</h2>
<ul class="index">${related(e, all).map((o) => linkTo(o, '../'))}</ul>
<p><a href="../">All ${all.length} expeditions</a></p>`,
  };
}

/** Schema.org dates follow ISO 8601, where the year 0 is 1 BCE. */
const isoYear = (year: number) => (year < 0 ? `-${String(-year - 1).padStart(6, '0')}` : String(year).padStart(4, '0'));

const listPage = (all: Expedition[]): Page => ({
  path: 'expeditions/',
  title: 'All expeditions',
  fullTitle: `${all.length} expeditions mapped | Routes of Exploration`,
  description: `${all.length} expeditions from the history of exploration, oldest first, each with its story, stops and sources.`,
  body: html`<h1>All expeditions</h1>
<p>${all.length} journeys, oldest first. Each page has a map of the route, the story, the stops and the sources.</p>
<ul class="index">${all.map((e) => linkTo(e, ''))}</ul>`,
});

function aboutPage(all: Expedition[]): Page {
  const sources = new Map(all.flatMap((e) => e.sources).map((s) => [s.url, s]));
  return {
    path: 'about/',
    title: 'About, sources and credits',
    description: 'How the routes on Routes of Exploration were researched, what the line styles mean, and every source and licence.',
    body: html`<h1>About this map</h1>
<p>Routes of Exploration shows the journeys of ${all.length} expeditions on one map. It includes travellers from many parts of the world, and names the guides, interpreters and companions the sources record.</p>
<p><a class="button" href="../">Open the map</a></p>
<h2>How far to trust a line</h2>
<ul>
<li><strong>Solid</strong> lines are documented: the source gives positions, or an unbroken chain of named places.</li>
<li><strong>Dashed</strong> lines are approximate: the course is known only in outline.</li>
<li><strong>Dotted</strong> lines are conjecture: inferred, disputed, or after the last evidence.</li>
</ul>
<p>Where a ship's log survives, the line follows its daily positions. Elsewhere it runs straight between known positions, or the shortest way round the land where a ship must have sailed. Journeys by river follow the modern course of the river. None of them is an exact track. A gap means the sources do not say how the travellers got from one place to the next.</p>
<p>Most positions were printed in the source or looked up from the places it names. Some were worked out from distances, bearings or a latitude alone, and their notes say so. Extra points that only take a line round a coast are never listed as stops. Dates follow the source, so many before the 20th century are in the Julian calendar; dates in the Chinese and Islamic calendars were converted.</p>
<h2>The flat and ocean maps</h2>
<p>The flat map uses an equidistant cylindrical projection. Distances from north to south are true, and so are distances along 40° north and south. East–west distances stretch towards the poles, so the globe is the better guide there.</p>
<p>The ocean map uses the Spilhaus projection, which shows the seas as one connected body of water. It is cut through Asia and the Americas, so journeys there can leave by one edge and return by another. Sizes stretch towards the edges.</p>
<h2>Credits</h2>
<ul>
<li>Daily positions of nine voyages: <a href="https://oldweather.github.io/Expeditions/">ship logs transcribed for climate research</a> by ACRE and the Met Office. Contains public sector information licensed under the <a href="https://www.nationalarchives.gov.uk/doc/open-government-licence/version/2/">Open Government Licence v2.0</a></li>
<li>Ocean map formulas: <a href="https://proj.org/">PROJ</a>, MIT licence</li>
<li>Land, ice shelves and rivers: <a href="https://www.naturalearthdata.com/">Natural Earth</a>, public domain</li>
<li>Map drawing: <a href="https://maplibre.org/">MapLibre GL JS</a>, BSD 3-Clause licence</li>
<li>Typeface: <a href="https://github.com/Familjen-Sthlm/Familjen-Grotesk">Familjen Grotesk</a>, SIL Open Font Licence 1.1</li>
<li>Handwriting: <a href="https://github.com/googlefonts/caveat">Caveat</a>, SIL Open Font Licence 1.1</li>
</ul>
<h2>Privacy</h2>
<p>Visits, and which expeditions are opened on the map, are counted with <a href="https://www.goatcounter.com/">GoatCounter</a>, which sets no cookies and does not follow you to other sites. Searches and filters are not recorded.</p>
<h2>Reuse</h2>
<p>You may reuse the expedition data and texts under <a href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a>, and the code under the MIT licence, both from <a href="https://github.com/joewdavies/routes-of-exploration">GitHub</a>. Please credit Routes of Exploration with a link. The positions of 38 places, named in the data licence, are © OpenStreetMap contributors and stay under the <a href="https://www.openstreetmap.org/copyright">ODbL</a>.</p>
<p>This site has no connection with the books or websites called “Atlas of Exploration”.</p>
<h2>Every source</h2>
<p>Facts and positions were taken from these; the texts are our own.</p>
<ul>${[...sources.values()].sort((a, b) => a.title.localeCompare(b.title)).map(sourceItem)}</ul>`,
  };
}

/** Light pages that need no scripts, for readers and search engines: one per expedition, a list, and the credits. */
export function pages(): Plugin {
  let site = '';
  const all = () => {
    const records = readdirSync(DIR).map((f): Expedition => JSON.parse(readFileSync(`${DIR}/${f}`, 'utf8')));
    records.sort((a, b) => a.startYear - b.startYear);
    return [...records.map((e) => expeditionPage(e, records, site)), listPage(records), aboutPage(records)];
  };
  return {
    name: 'pages',
    configResolved: (config) => void (site = config.env.VITE_SITE),
    configureServer: (server) => {
      server.middlewares.use((request, response, next) => {
        const page = /^\/(about|expeditions)\//.test(request.url ?? '') && all().find((p) => `/${p.path}` === request.url);
        if (page) response.setHeader('content-type', 'text/html; charset=utf-8').end(render(page, site, []));
        else next();
      });
    },
    generateBundle(_, bundle) {
      const fonts = Object.keys(bundle).filter((f) => /familjen-grotesk-latin-(ext-)?wght.*woff2$/.test(f));
      if (fonts.length !== 2) this.error('font files not found in the bundle');
      const list = all();
      for (const page of list) this.emitFile({ type: 'asset', fileName: `${page.path}index.html`, source: render(page, site, fonts) });
      const urls = ['', ...list.map((p) => p.path)].map((p) => `<url><loc>${site}${p}</loc></url>`);
      this.emitFile({
        type: 'asset',
        fileName: 'sitemap.xml',
        source: `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join('\n')}\n</urlset>\n`,
      });
    },
  };
}
