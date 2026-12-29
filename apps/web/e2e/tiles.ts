// Stands in for the street-map server, so tests never call it and the map draws the same way every time.
import type { FeatureCollection } from 'geojson';
import { GeoJSONVT } from '@maplibre/geojson-vt';
import { fromGeojsonVt } from '@maplibre/vt-pbf';
import type { Page } from '@playwright/test';

export type Layers = Record<string, FeatureCollection>;

export async function serveTiles(page: Page, layers: Layers) {
  const index = Object.entries(layers).map(([name, data]) => [name, new GeoJSONVT(data, { maxZoom: 14, indexMaxZoom: 9, buffer: 64 })] as const);
  await page.route('https://tiles.openfreemap.org/**', (route) => {
    const tile = new URL(route.request().url()).pathname.match(/(\d+)\/(\d+)\/(\d+)\.pbf$/)?.slice(1).map(Number);
    if (!tile) return route.fulfill({ json: { tilejson: '3.0.0', tiles: ['https://tiles.openfreemap.org/planet/{z}/{x}/{y}.pbf'], minzoom: 0, maxzoom: 14 }, headers: { 'access-control-allow-origin': '*' } });
    // Like the real server: buildings have their own shapes and heights only from zoom 14.
    const found = index.flatMap(([name, vt]) => { if (name === 'building' && tile[0]! < 14) return []; const t = vt.getTile(tile[0]!, tile[1]!, tile[2]!); return t ? [[name, t] as const] : []; });
    return route.fulfill({ body: Buffer.from(fromGeojsonVt(Object.fromEntries(found) as never, { version: 2, extent: 4096 })), headers: { 'access-control-allow-origin': '*', 'content-type': 'application/x-protobuf' } });
  });
}
