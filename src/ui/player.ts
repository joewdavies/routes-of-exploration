import type { Expedition } from '../data/types.ts';
import { formatDate } from '../data/format.ts';
import { buildJourney } from '../geo/journey.ts';
import { lang, t } from '../i18n.ts';
import type { AtlasMap } from '../map/atlas-map.ts';

const SECONDS_PER_STOP = 1.6;
const [MIN_SECONDS, MAX_SECONDS] = [10, 28];
const REDUCED = matchMedia('(prefers-reduced-motion: reduce)');

/** Plays a journey on the map. Returns a function that stops it. */
export function playJourney(map: AtlasMap, expedition: number, story: Expedition, onCaption: (text: string) => void, onEnd: () => void): () => void {
  const journey = buildJourney(story.legs.map((l) => l.waypoints));
  const captions = journey.stops.map(({ leg, index }) => {
    const { place, date } = story.legs[leg].waypoints[index];
    return [place ?? t('At sea'), date && formatDate(date, lang)].filter(Boolean).join(', ');
  });
  const previousOnGrab = map.onGrab;
  let following = true;
  let timer = 0;
  let over = false;
  map.onGrab = () => (following = false);

  const stop = () => {
    if (over) return;
    over = true;
    cancelAnimationFrame(timer);
    clearTimeout(timer);
    map.onGrab = previousOnGrab;
    map.setJourney(expedition, [], undefined);
    onEnd();
  };
  const show = (t: number) => {
    const { head, travelled, stop: reached } = journey.moment(t);
    map.setJourney(expedition, travelled, head);
    if (following) map.follow(head);
    onCaption(captions[reached] ?? '');
  };

  if (REDUCED.matches) {
    // No gliding camera: one still picture per stop.
    const times = [...new Set([...journey.stops.map((s) => s.at), 1])];
    const step = (i: number) => {
      if (i >= times.length) return stop();
      show(times[i]);
      timer = window.setTimeout(() => step(i + 1), 2500);
    };
    step(0);
  } else {
    const duration = 1000 * Math.max(MIN_SECONDS, Math.min(MAX_SECONDS, captions.length * SECONDS_PER_STOP));
    let start: number | undefined;
    const frame = (now: number) => {
      start ??= now;
      const t = (now - start) / duration;
      show(t);
      if (t >= 1) stop();
      else timer = requestAnimationFrame(frame);
    };
    timer = requestAnimationFrame(frame);
  }
  return stop;
}
