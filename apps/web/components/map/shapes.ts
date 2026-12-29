// The sales columns and the truck, as shapes the map can raise into 3D. Sizes are given in screen pixels
// and turned into metres for the current zoom, so they read the same over one block or a whole county.
import type { Feature, FeatureCollection, Polygon } from 'geojson';

export type Spot = { lat: number; lng: number };
const EARTH = 40_075_016.686;
const LAT_M = 111_320;
const lngMetres = (lat: number) => LAT_M * Math.max(0.01, Math.cos((lat * Math.PI) / 180));

export const metresPerPixel = (lat: number, zoom: number) => (EARTH * Math.cos((lat * Math.PI) / 180)) / (512 * 2 ** zoom);
const move = ({ lat, lng }: Spot, east: number, north: number): [number, number] => [lng + east / lngMetres(lat), lat + north / LAT_M];

const shape = (ring: [number, number][], properties: Record<string, unknown>): Feature<Polygon> => ({ type: 'Feature', properties, geometry: { type: 'Polygon', coordinates: [[...ring, ring[0]!]] } });
export const collection = (features: Feature[]): FeatureCollection => ({ type: 'FeatureCollection', features });

export function column(id: string, at: Spot, radius: number, height: number, color: string) {
  const ring = Array.from({ length: 28 }, (_, i) => move(at, Math.cos((i / 14) * Math.PI) * radius, Math.sin((i / 14) * Math.PI) * radius));
  return shape(ring, { id, height, base: 0, color });
}

/** Boxes along the truck's length and width: from, to, side, side, bottom, top. One unit is a tenth of its length. */
const TRUCK: [number, number, number, number, number, number, 'body' | 'accent' | 'glass'][] = [
  [-5, 2.6, -2.1, 2.1, 0.9, 2, 'accent'], [-5, 2.6, -2.1, 2.1, 2, 5.4, 'body'],
  [2.6, 5, -2, 2, 0.9, 4, 'accent'], [4.6, 5.05, -1.7, 1.7, 2.4, 3.6, 'glass'],
  [-3.6, 1.2, -2.2, -2.05, 2.6, 4.2, 'glass'], [-3.9, 1.5, -4, -2.1, 4.5, 4.8, 'accent'],
  [-4, -2.6, -2.15, 2.15, 0, 1.4, 'glass'], [2.7, 4, -2.05, 2.05, 0, 1.4, 'glass'],
];
export function truck(at: Spot, size: number, heading: number, colors: Record<'body' | 'accent' | 'glass', string>) {
  const unit = size / 10, [sin, cos] = [Math.sin(heading), Math.cos(heading)];
  const corner = (along: number, across: number) => move(at, (along * sin + across * cos) * unit, (along * cos - across * sin) * unit);
  return TRUCK.map(([a, b, l, r, base, top, part]) => shape([corner(a, l), corner(b, l), corner(b, r), corner(a, r)], { base: base * unit, height: top * unit, color: colors[part] }));
}

/** Compass direction from one spot to the other, in radians. */
export const headingTo = (a: Spot, b: Spot) => Math.atan2((b.lng - a.lng) * lngMetres(a.lat), (b.lat - a.lat) * LAT_M);
export const between = (a: Spot, b: Spot, t: number): Spot => ({ lat: a.lat + (b.lat - a.lat) * t, lng: a.lng + (b.lng - a.lng) * t });

export function bounds(spots: Spot[]): [[number, number], [number, number]] {
  const lat = spots.map((s) => s.lat), lng = spots.map((s) => s.lng);
  return [[Math.min(...lng), Math.min(...lat)], [Math.max(...lng), Math.max(...lat)]];
}

type Box = { x: number; y: number; w: number; h: number };
/** Which labels to shrink to a dot because one that matters more already covers their place. Most important first. */
export function crowded(boxes: Box[]): boolean[] {
  const kept: Box[] = [];
  return boxes.map((b) => {
    const hit = kept.some((k) => b.x < k.x + k.w && k.x < b.x + b.w && b.y < k.y + k.h && k.y < b.y + b.h);
    if (!hit) kept.push(b);
    return hit;
  });
}
