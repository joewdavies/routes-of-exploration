import type { Translate } from './languages.ts';

/** A new GitHub issue that already names the expedition. The id is the same in every language. */
export function reportUrl({ id, name }: { id: string; name: string }, t: Translate): string {
  const issue = new URLSearchParams({ title: `${name} (${id})`, body: `${t('What is wrong, and which source shows it?')}\n\n` });
  return `https://github.com/joewdavies/routes-of-exploration/issues/new?${issue}`;
}
