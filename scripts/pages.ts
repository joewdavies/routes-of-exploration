import { existsSync, readFileSync } from 'node:fs';
import type { Plugin } from 'vite';
import { eraOf } from '../src/data/eras.ts';
import { credit, formatDate, formatYears, uncertainty } from '../src/data/format.ts';
import { LANGS, LANGUAGES, TRANSLATED, folder, translator, type Lang, type Translate } from '../src/data/languages.ts';
import { reportUrl } from '../src/data/report.ts';
import { stopsByParty } from '../src/data/stops.ts';
import { alternates, localize } from './localize.ts';
import type { Expedition } from './schema.ts';
import { readExpeditions, readMessages, readTexts, translateAll } from './translate.ts';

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
  /** Folder below that of its language, with a trailing slash. */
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

/** The pages of one language. */
interface Edition {
  lang: Lang;
  t: Translate;
  site: string;
  /** Oldest first. */
  expeditions: Expedition[];
}
const locale = (lang: Lang) => (lang === 'en' ? 'en-GB' : lang);

function render(page: Page, { lang, site }: Edition, fonts: string[]): string {
  const home = '../'.repeat(page.path.split('/').length - 1);
  const root = lang === 'en' ? home : `../${home}`;
  const url = `${site}${folder(lang)}${page.path}`;
  const css = ['src/tokens.css', 'src/page.css'].map((f) => readFileSync(f, 'utf8')).join('');
  const font = fonts.map((f) => `@font-face{font-family:'Familjen Grotesk Variable';font-weight:400 700;font-display:swap;src:url(${root}${f}) format('woff2')${f.includes('latin-ext') ? `;unicode-range:${LATIN_EXT}` : ''}}`).join('');
  return html`<!doctype html>
<html lang="${locale(lang)}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${page.fullTitle ?? `${page.title} | Routes of Exploration`}</title>
<meta name="description" content="${page.description}">
<link rel="canonical" href="${url}">
${raw(alternates(site, page.path))}
<meta property="og:type" content="${page.type ?? 'website'}">
<meta property="og:url" content="${url}">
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
<nav><a class="home" href="${home}">Routes of Exploration</a>
<span class="languages">${LANGS.filter((l) => l !== lang).map((l) => html`<a lang="${l}" hreflang="${l}" href="${root}${folder(l)}${page.path}">${LANGUAGES[l]}</a> `)}</span></nav>
<main>${page.body}</main>
<script data-goatcounter="https://routes-of-exploration.goatcounter.com/count" async src="https://gc.zgo.at/count.js"></script>
</body>
</html>
`.html;
}

const people = (e: Expedition, t: Translate) =>
  e.people.length === 0 ? raw('') : html`<h2>${t('People')}</h2><ul>${e.people.map((p) => html`<li><strong>${p.name}</strong>, ${p.role}</li>`)}</ul>`;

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

const linkTo = (e: Expedition, up: string, lang: Lang) =>
  html`<li><a href="${up}${e.id}/">${e.name}</a> <span class="quiet">${e.leader}, ${formatYears(e, lang)}</span></li>`;

function expeditionPage(e: Expedition, { lang, t, site, expeditions: all }: Edition): Page {
  const path = `expeditions/${e.id}/`;
  const root = lang === 'en' ? '../../' : '../../../';
  const years = formatYears(e, lang);
  const map = `../../?expedition=${e.id}`;
  const note = uncertainty(e, t);
  const sentence = e.summary.match(/^.*?(?<!\d| \p{L}{1,2})[.!?](?= \p{Lu}|$)/u)?.[0] ?? e.summary;
  const image = `maps/${e.id}.jpg`;
  if (!existsSync(`public/${image}`)) throw new Error(`public/${image} is missing: run "npm run social"`);
  const photo = e.photo && `photos/${e.id}.webp`;
  if (photo && !existsSync(`public/${photo}`)) throw new Error(`public/${photo} is missing`);
  // The fullest title that fits.
  const titles = [t('{name}: route map, {years}', { name: e.name, years }), t('{name}: route map', { name: e.name }), e.name];
  return {
    path,
    title: `${e.name}, ${years}`,
    fullTitle: titles.find((title) => title.length <= TITLE) ?? e.name,
    description: shorten(`${t('Route map, stops and sources of {name} ({years}).', { name: e.name, years })} ${sentence}`, DESCRIPTION - 1),
    image,
    type: 'article',
    data: {
      '@context': 'https://schema.org',
      '@type': 'Article',
      headline: e.name,
      description: sentence,
      url: `${site}${folder(lang)}${path}`,
      image: `${site}${image}`,
      author: { '@type': 'Person', name: 'Joseph Davies', url: new URL('/', site).href },
      inLanguage: locale(lang),
      about: { '@type': 'Event', name: e.name, startDate: isoYear(e.startYear), endDate: isoYear(e.endYear), performer: e.leader.split(/, | (?:and|et|und|y) /).map((name) => ({ '@type': 'Person', name })) },
      isPartOf: { '@type': 'WebSite', name: 'Routes of Exploration', url: site },
      citation: e.sources.map((s) => ({ '@type': 'CreativeWork', name: s.title, url: s.url })),
    },
    body: html`<h1>${e.name}</h1>
<p class="byline" style="--era:${eraOf(e.startYear).color}">${e.leader}, ${years}</p>
${e.photo ? html`<figure><img src="${root}${photo!}" width="${e.photo.width}" height="${e.photo.height}" alt=""><figcaption>${e.photo.caption} <span class="quiet">${credit(e.photo, t)} <a href="${e.photo.url}">${e.photo.licence}</a></span></figcaption></figure>` : raw('')}
<p>${e.summary}</p><p>${e.outcome}</p>
<a href="${map}"><img src="${root}${image}" width="1200" height="630" alt="${t('Map of the route of {name}', { name: e.name })}"></a>
<p><a class="button" href="${map}">${t('See the route on the map')}</a></p>
${note ? html`<p class="quiet">${t('On the map, some of the route is uncertain.')} ${note}</p>` : raw('')}
${e.ships.length > 0 ? html`<p><strong>${e.ships.length > 1 ? t('Ships') : t('Ship')}</strong> ${e.ships.join(', ')}</p>` : raw('')}
<h2>${t('Stops')}</h2>
${stopsByParty(e).map(({ party, stops }) => html`${party ? html`<h3>${party}</h3>` : raw('')}<ol class="stops">${stops.map((w) => html`<li><strong>${w.place ?? t('At sea')}</strong>${w.date ? html`, ${formatDate(w.date, lang)}` : raw('')}${w.note ? html`<p>${w.note}</p>` : raw('')}</li>`)}</ol>`)}
${people(e, t)}
<h2>${t('Sources')}</h2>
<ul>${e.sources.map(sourceItem)}</ul>
<p><a href="${reportUrl(e, t)}">${t('Spotted a mistake? Report it on GitHub')}</a></p>
<h2>${t('Related expeditions')}</h2>
<ul class="index">${related(e, all).map((o) => linkTo(o, '../', lang))}</ul>
<p><a href="../">${t('All {total} expeditions', { total: all.length })}</a></p>`,
  };
}

/** Schema.org dates follow ISO 8601, where the year 0 is 1 BCE. */
const isoYear = (year: number) => (year < 0 ? `-${String(-year - 1).padStart(6, '0')}` : String(year).padStart(4, '0'));

const listPage = ({ lang, t, expeditions: all }: Edition): Page => ({
  path: 'expeditions/',
  title: t('All expeditions'),
  fullTitle: `${t('{total} expeditions mapped', { total: all.length })} | Routes of Exploration`,
  description: t('{total} expeditions from the history of exploration, oldest first, each with its story, stops and sources.', { total: all.length }),
  body: html`<h1>${t('All expeditions')}</h1>
<p>${t('{total} journeys, oldest first. Each page has a map of the route, the story, the stops and the sources.', { total: all.length })}</p>
<ul class="index">${all.map((e) => linkTo(e, '', lang))}</ul>`,
});

function aboutPage({ t, expeditions: all }: Edition): Page {
  const sources = new Map(all.flatMap((e) => e.sources).map((s) => [s.url, s]));
  return {
    path: 'about/',
    title: t('About, sources and credits'),
    description: t('How the routes on Routes of Exploration were researched, what the line styles mean, and every source and licence.'),
    body: html`<h1>${t('About this map')}</h1>
<p>${t('Routes of Exploration shows the journeys of {total} expeditions on one map. It includes travellers from many parts of the world, and names the guides, interpreters and companions the sources record.', { total: all.length })}</p>
<p>${t('Many journeys left no written route, among them the first settling of the Pacific islands and most travel by Indigenous peoples. They are missing here because no source tells us where to draw the lines.')}</p>
<p><a class="button" href="../">${t('Open the map')}</a></p>
<h2>${t('How far to trust a line')}</h2>
<ul>
<li>${raw(t('<strong>Solid</strong> lines are documented: the source gives positions, or an unbroken chain of named places.'))}</li>
<li>${raw(t('<strong>Dashed</strong> lines are approximate: the course is known only in outline.'))}</li>
<li>${raw(t('<strong>Dotted</strong> lines are conjecture: inferred, disputed, or after the last evidence.'))}</li>
</ul>
<p>${t('Where a ship\'s log survives, the line follows its daily positions. Elsewhere it runs straight between known positions, or the shortest way round the land where a ship must have sailed. Journeys by river follow the modern course of the river. None of them is an exact track. A gap means the sources do not say how the travellers got from one place to the next.')}</p>
<p>${t('Most positions were printed in the source or looked up from the places it names. Some were worked out from distances, bearings or a latitude alone, and their notes say so. Extra points that only take a line round a coast are never listed as stops. Dates follow the source, so many before the 20th century are in the Julian calendar; dates in the Chinese and Islamic calendars were converted.')}</p>
<h2>${t('The flat and ocean maps')}</h2>
<p>${t('The flat map uses an equidistant cylindrical projection. Distances from north to south are true, and so are distances along 40° north and south. East–west distances stretch towards the poles, so the globe is the better guide there.')}</p>
<p>${t('The ocean map uses the Spilhaus projection, which shows the seas as one connected body of water. It is cut through Asia and the Americas, so journeys there can leave by one edge and return by another. Sizes stretch towards the edges.')}</p>
<h2>${t('Credits')}</h2>
<ul>
<li>${raw(t('Daily positions of many voyages: <a href="https://oldweather.github.io/Expeditions/">ship logs transcribed for climate research</a> by ACRE and the Met Office. Contains public sector information licensed under the <a href="https://www.nationalarchives.gov.uk/doc/open-government-licence/version/2/">Open Government Licence v2.0</a>'))}</li>
<li>${raw(t('Ocean map formulas: <a href="https://proj.org/">PROJ</a>, MIT licence'))}</li>
<li>${raw(t('Land, ice shelves, rivers, relief and most place names: <a href="https://www.naturalearthdata.com/">Natural Earth</a>, public domain'))}</li>
<li>${raw(t('Smaller towns: <a href="https://www.geonames.org/">GeoNames</a>, <a href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a>'))}</li>
<li>${raw(t('Map drawing: <a href="https://maplibre.org/">MapLibre GL JS</a>, BSD 3-Clause licence'))}</li>
<li>${raw(t('Typeface: <a href="https://github.com/Familjen-Sthlm/Familjen-Grotesk">Familjen Grotesk</a>, SIL Open Font Licence 1.1'))}</li>
<li>${raw(t('Handwriting: <a href="https://github.com/googlefonts/caveat">Caveat</a>, SIL Open Font Licence 1.1'))}</li>
</ul>
<p>${t('Each picture is credited where it is shown, and keeps its own licence.')}</p>
<h2>${t('Privacy')}</h2>
<p>${raw(t('Visits, and which expeditions are opened on the map, are counted with <a href="https://www.goatcounter.com/">GoatCounter</a>, which sets no cookies and does not follow you to other sites. Searches and filters are not recorded.'))}</p>
<h2>${t('Reuse')}</h2>
<p>${raw(t('You may reuse the expedition data and texts under <a href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a>, and the code under the MIT licence, both from <a href="https://github.com/joewdavies/routes-of-exploration">GitHub</a>. Please credit Routes of Exploration with a link. The positions of some places, named in the data licence, are © OpenStreetMap contributors and stay under the <a href="https://www.openstreetmap.org/copyright">ODbL</a>.'))}</p>
<p>${t('This site has no connection with the books or websites called “Atlas of Exploration”.')}</p>
<h2>${t('Every source')}</h2>
<p>${t('Facts and positions were taken from these; the texts are our own.')}</p>
<ul>${[...sources.values()].sort((a, b) => a.title.localeCompare(b.title)).map(sourceItem)}</ul>`,
  };
}

/** Light pages that need no scripts, for readers and search engines: one per expedition, a list, and the credits. */
export function pages(): Plugin {
  let site = '';
  const edition = (lang: Lang): Edition => {
    const originals = readExpeditions().sort((a, b) => a.startYear - b.startYear);
    const expeditions = lang === 'en' ? originals : translateAll(originals, readTexts(lang)).translated;
    return { lang, t: translator(readMessages(lang)), site, expeditions };
  };
  const all = (e: Edition) => [...e.expeditions.map((x) => expeditionPage(x, e)), listPage(e), aboutPage(e)];
  return {
    name: 'pages',
    configResolved: (config) => void (site = config.env.VITE_SITE),
    configureServer: (server) => {
      server.middlewares.use(async (request, response, next) => {
        const url = new URL(request.url ?? '/', 'http://localhost').pathname;
        const lang = TRANSLATED.find((l) => url.startsWith(`/${l}/`)) ?? 'en';
        const path = url.slice(1 + folder(lang).length);
        const send = (text: string) => response.setHeader('content-type', 'text/html; charset=utf-8').end(text);
        if (path === '' && lang !== 'en') {
          return send(await server.transformIndexHtml(url, localize(readFileSync('index.html', 'utf8'), lang, readMessages(lang), '%VITE_SITE%')));
        }
        const e = /^(about|expeditions)\//.test(path) && edition(lang);
        const page = e && all(e).find((p) => p.path === path);
        if (page) send(render(page, e, []));
        else next();
      });
    },
    generateBundle: {
      // After Vite has written index.html.
      order: 'post',
      handler(_, bundle) {
        const fonts = Object.keys(bundle).filter((f) => /familjen-grotesk-latin-(ext-)?wght.*woff2$/.test(f));
        if (fonts.length !== 2) this.error('font files not found in the bundle');
        const app = bundle['index.html'];
        if (app?.type !== 'asset') return this.error('index.html not found in the bundle');
        const english = String(app.source);
        const urls: string[] = [];
        for (const lang of LANGS) {
          const e = edition(lang);
          const map = lang === 'en' ? english : localize(english, lang, readMessages(lang), site);
          const linked = map.replace('</head>', `${alternates(site, '')}\n</head>`);
          if (lang === 'en') app.source = linked;
          else this.emitFile({ type: 'asset', fileName: `${folder(lang)}index.html`, source: linked });
          const list = all(e);
          for (const page of list) this.emitFile({ type: 'asset', fileName: `${folder(lang)}${page.path}index.html`, source: render(page, e, fonts) });
          urls.push(...['', ...list.map((p) => p.path)].map((p) => `<url><loc>${site}${folder(lang)}${p}</loc></url>`));
        }
        this.emitFile({
          type: 'asset',
          fileName: 'sitemap.xml',
          source: `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join('\n')}\n</urlset>\n`,
        });
      },
    },
  };
}
