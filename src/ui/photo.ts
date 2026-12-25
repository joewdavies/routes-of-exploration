import { credit } from '../data/format.ts';
import type { Expedition } from '../data/types.ts';
import { t } from '../i18n.ts';
import { h, icon } from './dom.ts';

type Photo = NonNullable<Expedition['photo']>;

/** A shallow cut of the picture, so the story stays in view; it opens in full. */
export function photoStrip(src: string, photo: Photo): HTMLElement {
  return h('button', { type: 'button', class: 'photo', 'aria-label': t('Show the picture: {caption}', { caption: photo.caption }), onclick: () => showPhoto(src, photo) },
    h('img', { src, alt: '', style: `object-position: 50% ${photo.focus}%`, onerror: (e) => (e.target as Element).parentElement!.remove() }));
}

function showPhoto(src: string, photo: Photo): void {
  const dialog: HTMLDialogElement = h('dialog', { class: 'photo-view', 'aria-label': t('Picture') },
    h('button', { type: 'button', class: 'close', 'aria-label': t('Close'), onclick: () => dialog.close() }, icon('M6 6l12 12M18 6L6 18')),
    h('img', { src, width: String(photo.width), height: String(photo.height), alt: '' }),
    h('p', {}, photo.caption),
    h('p', { class: 'quiet' }, `${credit(photo, t)} `, h('a', { href: photo.url, target: '_blank', rel: 'noopener' }, photo.licence)));
  // The browser gives the focus back to the strip.
  dialog.addEventListener('close', () => dialog.remove());
  dialog.addEventListener('click', (e) => e.target === dialog && dialog.close());
  document.body.append(dialog);
  dialog.showModal();
}
