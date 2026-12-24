export interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export interface Anchor {
  x: number;
  y: number;
  width: number;
  height: number;
}

export const SIDES = ['right', 'left', 'below', 'above'] as const;
export type Side = (typeof SIDES)[number];

const GAP = 10;
const DOT = 6;

/**
 * Chooses a side of its dot for every label, or none when it would hit another label, a dot or the
 * edge of `area`. Earlier anchors win. `previous` sides are tried first, so labels do not flicker.
 */
export function placeLabels(anchors: (Anchor | undefined)[], area: Box, previous: (Side | undefined)[]): (Side | undefined)[] {
  const dots = anchors.map((a) => a && { left: a.x - DOT, top: a.y - DOT, right: a.x + DOT, bottom: a.y + DOT });
  const placed: Box[] = [];
  return anchors.map((anchor, i) => {
    if (!anchor) return undefined;
    const kept = previous[i];
    return (kept ? [kept, ...SIDES] : SIDES).find((side) => {
      const box = labelBox(anchor, side);
      const inside = box.left >= area.left && box.right <= area.right && box.top >= area.top && box.bottom <= area.bottom;
      if (!inside || placed.some((p) => overlap(p, box)) || dots.some((d, j) => d && j !== i && overlap(d, box))) return false;
      placed.push(box);
      return true;
    });
  });
}

export function labelBox({ x, y, width, height }: Anchor, side: Side): Box {
  const left = side === 'right' ? x + GAP : side === 'left' ? x - GAP - width : x - width / 2;
  const top = side === 'below' ? y + GAP : side === 'above' ? y - GAP - height : y - height / 2;
  return { left, top, right: left + width, bottom: top + height };
}

const overlap = (a: Box, b: Box) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
