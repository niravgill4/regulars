// Every test gets a small made-up town instead of the real street map, so nothing here calls the map's server.
import { test as base } from '@playwright/test';
import { serveTiles, type Layers } from './tiles';

const AT = { lat: 41.88, lng: -87.63 };
const line = (coordinates: number[][], properties: object) => ({ type: 'Feature' as const, properties, geometry: { type: 'LineString' as const, coordinates } });
const box = (x: number, y: number, size: number, properties: object) => ({ type: 'Feature' as const, properties, geometry: { type: 'Polygon' as const, coordinates: [[[x, y], [x + size, y], [x + size, y + size], [x, y + size], [x, y]]] } });
const steps = Array.from({ length: 21 }, (_, i) => (i - 10) * 0.004);
const town: Layers = {
  transportation: { type: 'FeatureCollection', features: steps.flatMap((s, i) => [
    line([[AT.lng + s, AT.lat - 0.04], [AT.lng + s, AT.lat + 0.04]], { class: i % 5 ? 'minor' : 'primary' }), line([[AT.lng - 0.04, AT.lat + s], [AT.lng + 0.04, AT.lat + s]], { class: i % 5 ? 'minor' : 'primary' }),
  ]) },
  building: { type: 'FeatureCollection', features: steps.flatMap((x) => steps.map((y) => box(AT.lng + x + 0.001, AT.lat + y + 0.001, 0.002, { render_height: 12, render_min_height: 0 }))) },
  park: { type: 'FeatureCollection', features: [box(AT.lng + 0.01, AT.lat + 0.01, 0.007, {})] },
};

export const test = base.extend({ page: async ({ page }, use) => { await serveTiles(page, town); await use(page); } });
export { expect, type Page } from '@playwright/test';
