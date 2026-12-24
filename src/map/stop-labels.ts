import { labelBox, placeLabels, type Box, type Side } from '../geo/labels.ts';

export interface MapStop {
  lon: number;
  lat: number;
  place: string;
  date: string;
}

interface Item {
  stop: MapStop;
  dot: HTMLElement;
  label: HTMLElement;
  width: number;
  height: number;
}

/**
 * Dots and names for the stops of the selected expedition. HTML, because MapLibre's symbol layers end
 * at the Mercator limit: names on either side of it could not avoid each other, and the poles would have none.
 * The panel lists the same stops, so all of this is hidden from screen readers.
 */
export class StopLabels {
  private readonly element = Object.assign(document.createElement('div'), { className: 'stop-labels', ariaHidden: 'true' });
  private items: Item[] = [];
  private sides: (Side | undefined)[] = [];

  constructor(container: HTMLElement) {
    container.append(this.element);
  }

  /** Most important first: when names collide, earlier ones win. */
  set(stops: MapStop[]): void {
    this.sides = [];
    this.items = stops.map((stop) => {
      const dot = Object.assign(document.createElement('i'), { hidden: true });
      const label = Object.assign(document.createElement('span'), { textContent: stop.place });
      label.append(Object.assign(document.createElement('small'), { textContent: stop.date }));
      return { stop, dot, label, width: 0, height: 0 };
    });
    this.element.replaceChildren(...this.items.map((i) => i.dot), ...this.items.map((i) => i.label));
    for (const item of this.items) Object.assign(item, { width: item.label.offsetWidth, height: item.label.offsetHeight });
  }

  update(project: (stop: MapStop) => [number, number] | undefined, area: Box): void {
    if (this.items.length === 0) return;
    const anchors = this.items.map(({ stop, width, height }) => {
      const point = project(stop);
      return point && { x: point[0], y: point[1], width, height };
    });
    this.sides = placeLabels(anchors, area, this.sides);
    this.items.forEach(({ dot, label }, i) => {
      const [anchor, side] = [anchors[i], this.sides[i]];
      dot.hidden = !anchor;
      if (anchor) dot.style.transform = `translate(${anchor.x}px, ${anchor.y}px)`;
      label.style.visibility = anchor && side ? 'visible' : 'hidden';
      if (!anchor || !side) return;
      const { left, top } = labelBox(anchor, side);
      label.style.transform = `translate(${Math.round(left)}px, ${Math.round(top)}px)`;
      label.style.textAlign = side === 'left' ? 'right' : side === 'right' ? 'left' : 'center';
    });
  }
}
