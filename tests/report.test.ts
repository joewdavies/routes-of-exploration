import { expect, it } from 'vitest';
import { translator } from '../src/data/languages.ts';
import { reportUrl } from '../src/data/report.ts';

it('a report names its expedition, whatever characters the name has', () => {
  const url = new URL(reportUrl({ id: 'x-1', name: 'Hōkūleʻa & "Fram" #2' }, translator({})));
  expect(url.pathname).toBe('/joewdavies/routes-of-exploration/issues/new');
  expect(url.searchParams.get('title')).toBe('Hōkūleʻa & "Fram" #2 (x-1)');
});
