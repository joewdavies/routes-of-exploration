import type { Position } from 'geojson';
import type { Expedition } from '../data/types.ts';
import { formatDate } from '../data/format.ts';
import { buildJourney, glide, glideSeconds } from '../geo/journey.ts';
import { lang, t } from '../i18n.ts';
import type { AtlasMap } from '../map/atlas-map.ts';

const REDUCED = matchMedia('(prefers-reduced-motion: reduce)');
/** Seconds each picture stays, where nothing may glide. */
const STILL = 2.5;
/** A tab in the background draws nothing; the journey waits for it instead of leaping ahead. */
const LONGEST_FRAME = 0.1;

export interface Player {
  readonly paused: boolean;
  toggle: () => void;
  stop: () => void;
  /** Zooms without letting go of the travellers. */
  zoomBy: (levels: number) => void;
  /** 1 is normal. */
  setSpeed: (speed: number) => void;
}

interface Events {
  onChange: (paused: boolean, caption: string) => void;
  onEnd: () => void;
}

/** Plays a journey on the map. */
export function playJourney(map: AtlasMap, expedition: number, story: Expedition, speed: number, { onChange, onEnd }: Events): Player {
  const journey = buildJourney(story.legs.map((l) => l.waypoints));
  const captions = journey.stops.map(({ leg, index }) => {
    const { place, date } = story.legs[leg].waypoints[index];
    return [place ?? t('At sea'), date && formatDate(date, lang)].filter(Boolean).join(', ');
  });
  // No gliding view for those who asked for less motion: one still picture per stop.
  const stills = REDUCED.matches ? [...new Set([...journey.stops.map((s) => s.at), journey.seconds])] : undefined;
  const { onGrab: previousOnGrab, onZoomed: previousOnZoomed } = map;
  let second = 0;
  let still = 0;
  let shown = 0;
  let caption = '';
  let paused = false;
  let following = true;
  /** Whether the view was on the travellers when the gesture under way began. */
  let followed = false;
  let over = false;
  let timer = 0;
  let last: number | undefined;
  /** The view on its way to the travellers: at the start, and after the user has looked elsewhere. */
  let approach: { from: Position; passed: number } | undefined;
  map.onGrab = () => {
    followed = following;
    following = false;
    approach = undefined;
  };

  // Dragging looks elsewhere, but pinching or scrolling only asks for a closer look.
  map.onZoomed = () => {
    if (!followed) return;
    following = true;
    if (!stills) approach = { from: map.center, passed: 0 };
    else if (!paused) show();
  };

  const show = () => {
    const { head, view, travelled, stop: reached } = journey.moment(second);
    map.setJourney(expedition, travelled, head);
    if (following) map.follow(view, !stills);
    caption = captions[reached] ?? '';
    onChange(paused, caption);
  };
  const end = () => {
    if (over) return;
    over = true;
    cancelAnimationFrame(timer);
    map.onGrab = previousOnGrab;
    map.onZoomed = previousOnZoomed;
    map.endJourney();
    onEnd();
  };
  const frame = (now: number) => {
    const passed = Math.min(LONGEST_FRAME, (now - (last ?? now)) / 1000);
    last = now;
    timer = requestAnimationFrame(frame);
    if (stills) {
      shown += passed * speed;
      if (shown < STILL) return;
      shown = 0;
      still += 1;
      if (still >= stills.length) return end();
      second = stills[still];
      return show();
    }
    if (approach) {
      const { view } = journey.moment(second);
      approach.passed += passed;
      const t = Math.min(1, approach.passed / glideSeconds(approach.from, view));
      map.follow(glide(approach.from, view, t), true);
      if (t === 1) approach = undefined;
      return;
    }
    second += passed * speed;
    show();
    if (second >= journey.seconds) end();
  };
  const run = () => {
    last = undefined;
    timer = requestAnimationFrame(frame);
  };

  if (stills) second = stills[0];
  else {
    approach = { from: map.center, passed: 0 };
    following = false;
  }
  show();
  following = true;
  run();

  return {
    get paused() {
      return paused;
    },
    toggle() {
      paused = !paused;
      onChange(paused, caption);
      if (paused) return cancelAnimationFrame(timer);
      if (!following) {
        following = true;
        if (stills) show();
        else approach = { from: map.center, passed: 0 };
      }
      run();
    },
    stop: end,
    zoomBy: (levels) => (paused || stills || !following ? map.zoomBy(levels) : map.zoomFollowing(levels)),
    setSpeed: (value) => (speed = value),
  };
}
