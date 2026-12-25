import { LANGS, folder, type Lang, type Messages, translator } from '../src/data/languages.ts';

/** Texts written straight into index.html, which is English. Its other words, such as Zoom, are the same everywhere. */
export const PAGE_TEXTS = [
  "Interactive map of explorers' journeys",
  'Explore the history of exploration on an interactive map: the routes of voyages and expeditions, with their stories, stops and sources.',
  "An interactive map of explorers' journeys, with their stories, stops and sources.",
  'A dark globe crossed by the coloured routes of many expeditions',
  'by Joseph Davies',
  'Map of expedition routes',
  'Map view and key',
  'This map needs JavaScript. You can still <a href="./expeditions/">read about every expedition</a>.',
];

/** Tells search engines about the same page in the other languages. */
export const alternates = (site: string, path: string): string =>
  [...LANGS.map((l): [string, Lang] => [l, l]), ['x-default', 'en'] as const]
    .map(([name, l]) => `<link rel="alternate" hreflang="${name}" href="${site}${folder(l)}${path}">`).join('\n');

/** Turns the English index.html into that of another language, one folder down. */
export function localize(html: string, lang: Lang, messages: Messages, site: string): string {
  const t = translator(messages);
  // Longest first, so that no text is changed inside a longer one.
  for (const text of [...PAGE_TEXTS].sort((a, b) => b.length - a.length)) html = html.replaceAll(text, () => t(text));
  return html
    .replaceAll('en-GB', lang)
    .replaceAll(`"${site}"`, `"${site}${folder(lang)}"`)
    .replaceAll('"./assets/', '"../assets/')
    .replace('</head>', () => `<script type="application/json" id="messages">${JSON.stringify(messages).replaceAll('<', '\\u003c')}</script>\n</head>`);
}
