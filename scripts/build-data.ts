/**
 * Compiles data/expeditions/*.json into public/data. Pass ids to validate only those files:
 *   node scripts/build-data.ts --check cook-endeavour-1768
 */
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { checkExpedition } from './checks.ts';
import { compile } from './compile.ts';
import { loadLandTest } from './land.ts';
import type { Expedition } from './schema.ts';
import { readTexts, translateAll } from './translate.ts';
import { TRANSLATED } from '../src/data/languages.ts';

const DIR = 'data/expeditions';
const args = process.argv.slice(2);
const checkOnly = args[0] === '--check';
const only = args.slice(1);

const isLand = loadLandTest();
const expeditions: Expedition[] = [];
const files = readdirSync(DIR).filter((f) => f.endsWith('.json')).sort();
const missing = only.filter((id) => !files.includes(`${id}.json`));
for (const id of missing) console.error(`${id}: no such file in ${DIR}`);
let failed = missing.length > 0;
for (const file of files) {
  const id = file.replace('.json', '');
  if (only.length > 0 && !only.includes(id)) continue;
  const report = checkExpedition(JSON.parse(readFileSync(`${DIR}/${file}`, 'utf8')), isLand);
  if (report.data && report.data.id !== id) report.errors.push(`id "${report.data.id}" does not match the file name`);
  for (const w of report.warnings) console.warn(`${id}: warning: ${w}`);
  for (const e of report.errors) console.error(`${id}: ${e}`);
  if (report.errors.length > 0) failed = true;
  else if (report.data) expeditions.push(report.data);
}
if (failed) process.exit(1);
console.log(`${expeditions.length} expeditions valid`);

if (!checkOnly) {
  const { routes, index, places, stories } = compile(expeditions);
  mkdirSync('public/data/stories', { recursive: true });
  for (const [name, content] of Object.entries({ routes, index, 'search-places': places })) {
    const json = JSON.stringify(content);
    writeFileSync(`public/data/${name}.json`, json);
    console.log(`${name}.json ${(gzipSync(json).length / 1024).toFixed(1)} KB gzipped`);
  }
  for (const story of stories) writeFileSync(`public/data/stories/${story.id}.json`, JSON.stringify(story));

  for (const lang of TRANSLATED) {
    const { translated, missing, unused } = translateAll(expeditions, readTexts(lang));
    for (const text of unused) console.warn(`${lang}: warning: translation no longer used: "${text.slice(0, 80)}"`);
    for (const text of missing) console.error(`${lang}: no translation of "${text.slice(0, 80)}"`);
    if (missing.length > 0) process.exit(1);
    mkdirSync(`public/data/${lang}/stories`, { recursive: true });
    const { index, places } = compile(translated);
    writeFileSync(`public/data/${lang}/index.json`, JSON.stringify(index));
    writeFileSync(`public/data/${lang}/search-places.json`, JSON.stringify(places));
    for (const story of translated) writeFileSync(`public/data/${lang}/stories/${story.id}.json`, JSON.stringify(story));
  }
}
