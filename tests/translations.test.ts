import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { PAGE_TEXTS } from '../scripts/localize.ts';
import { readMessages } from '../scripts/translate.ts';
import { ERAS } from '../src/data/eras.ts';
import { TRANSLATED } from '../src/data/languages.ts';

/** Every text the code passes to t(), and those it looks up by variable. */
function used(): string[] {
  const files = ['scripts/pages.ts', ...['src', 'src/data', 'src/map', 'src/ui'].flatMap((d) => readdirSync(d).filter((f) => f.endsWith('.ts')).map((f) => `${d}/${f}`))];
  const literals = files.flatMap((f) => [...readFileSync(f, 'utf8').matchAll(/\bt\(('(?:[^'\\]|\\.)*'|`[^`$]*`)/g)].map((m) => m[1]));
  const texts = literals.map((l) => l.slice(1, -1).replace(/\\(.)/g, '$1'));
  return [...new Set([...texts, ...PAGE_TEXTS, ...ERAS.map((e) => e.label)])].sort();
}

const marks = (text: string) => (text.match(/\{\w+\}|<[^>]+>/g) ?? []).sort();

describe.each(TRANSLATED)('the interface in %s', (lang) => {
  const messages = readMessages(lang);
  it('has every text, and none that is no longer used', () => {
    expect(Object.keys(messages).sort()).toEqual(used());
  });
  it('keeps placeholders, links and tags', () => {
    for (const [english, text] of Object.entries(messages)) expect(marks(text), english).toEqual(marks(english));
  });
  it('has nothing that would break index.html, where texts stand inside quotes', () => {
    for (const text of PAGE_TEXTS) if (!text.includes('<')) expect(messages[text]).not.toMatch(/["<>&]/);
  });
});

it('index.html still has the texts to translate', () => {
  const html = readFileSync('index.html', 'utf8');
  for (const text of PAGE_TEXTS) expect(html).toContain(text);
});
