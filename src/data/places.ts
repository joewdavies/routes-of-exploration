import type { Position } from 'geojson';

export type PlaceKind = 'country' | 'sea' | 'land' | 'town';

/** By kind, then by the zoom they appear at: name, longitude, latitude, name, and so on; most important first. */
export type PackedPlaces = Partial<Record<PlaceKind, Record<string, (string | number)[]>>>;

export interface Place {
  kind: PlaceKind;
  zoom: number;
  name: string;
  at: Position;
}

export function unpackPlaces(packed: PackedPlaces): Place[] {
  return Object.entries(packed).flatMap(([kind, byZoom]) =>
    Object.entries(byZoom).flatMap(([zoom, list]) => {
      const places: Place[] = [];
      for (let i = 0; i < list.length; i += 3) {
        places.push({ kind: kind as PlaceKind, zoom: Number(zoom), name: String(list[i]), at: [Number(list[i + 1]), Number(list[i + 2])] });
      }
      return places;
    }),
  );
}
