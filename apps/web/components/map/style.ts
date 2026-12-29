// How the street map looks. The streets, water, parks and building heights are OpenStreetMap data,
// served free and without a key by OpenFreeMap (openfreemap.org), in the OpenMapTiles layout.
import type { ExpressionSpecification, LayerSpecification, Map, StyleSpecification, VectorTileSource } from 'maplibre-gl';
import { mapColors as c } from '@regulars/design';

export const TILES = 'https://tiles.openfreemap.org/planet';
export const FONT = ['Schibsted Grotesk Variable', 'sans-serif'];

/**
 * The tiles hold building heights only from zoom 14, and a week's route usually fits at 13. So the buildings
 * have a source of their own, which asks for tiles one zoom closer than the streets. MapLibre has no style
 * setting for that, so call this once the style is loaded.
 */
export function sharpenBuildings(m: Map) {
  const houses = m.getSource<VectorTileSource>('houses');
  if (houses) houses.tileSize = 256;
}

/** Widths that grow with the map, given at zoom 10, 14 and 18. */
const grow = (a: number, b: number, d: number): ExpressionSpecification => ['interpolate', ['exponential', 1.5], ['zoom'], 10, a, 14, b, 18, d];
const classes = (...names: string[]): ExpressionSpecification => ['match', ['get', 'class'], names, true, false];
const roads: [id: string, names: string[], width: [number, number, number], edge: number, from: number][] = [
  ['minor', ['minor', 'service', 'track'], [0.2, 2.2, 22], 0, 12],
  ['tertiary', ['tertiary'], [0.6, 3.6, 28], 1.4, 10],
  ['secondary', ['secondary'], [1, 4.8, 32], 1.6, 8],
  ['primary', ['primary', 'trunk'], [1.4, 5.8, 36], 1.8, 6],
  ['motorway', ['motorway'], [2, 6.4, 40], 2, 4],
];
const layer = (l: object) => ({ source: 'streets', ...l }) as LayerSpecification;
const name: ExpressionSpecification = ['coalesce', ['get', 'name_en'], ['get', 'name']];
const words = (color: string) => ({ 'text-color': color, 'text-halo-color': 'rgba(255,255,255,0.95)', 'text-halo-width': 1.6 });

export const streetStyle = (): StyleSpecification => ({
  version: 8,
  light: { anchor: 'map', position: [1.3, 215, 40], color: '#ffffff', intensity: 0.26 },
  sources: { streets: { type: 'vector', url: TILES }, houses: { type: 'vector', url: TILES } },
  layers: [
    { id: 'ground', type: 'background', paint: { 'background-color': c.ground } },
    layer({ id: 'park', type: 'fill', 'source-layer': 'park', paint: { 'fill-color': c.park, 'fill-opacity': 0.55 } }),
    layer({ id: 'green', type: 'fill', 'source-layer': 'landcover', filter: classes('grass', 'wood', 'farmland'), paint: { 'fill-color': c.park, 'fill-opacity': ['match', ['get', 'class'], 'farmland', 0.25, 0.8] } }),
    layer({ id: 'water', type: 'fill', 'source-layer': 'water', paint: { 'fill-color': c.water } }),
    layer({ id: 'river', type: 'line', 'source-layer': 'waterway', minzoom: 9, paint: { 'line-color': c.water, 'line-width': grow(0.6, 2.4, 14) } }),
    ...roads.filter(([, , , edge]) => edge).map(([id, names, w, edge, from]) => layer({
      id: `${id}-edge`, type: 'line', 'source-layer': 'transportation', minzoom: Math.max(from, 11), filter: classes(...names), layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': id === 'motorway' ? c.motorwayEdge : c.roadEdge, 'line-width': grow(w[0] + edge / 2, w[1] + edge, w[2] + edge * 2) },
    })),
    ...roads.map(([id, names, w, , from]) => layer({
      id, type: 'line', 'source-layer': 'transportation', minzoom: from, filter: classes(...names), layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': id === 'motorway' ? c.motorway : c.road, 'line-width': grow(...w) },
    })),
    layer({ id: 'border', type: 'line', 'source-layer': 'boundary', maxzoom: 9, filter: ['<=', ['get', 'admin_level'], 4], paint: { 'line-color': '#b9bfbf', 'line-width': 0.8 } }),
    layer({
      id: 'street-name', type: 'symbol', 'source-layer': 'transportation_name', minzoom: 12, filter: ['any', classes('primary', 'secondary', 'trunk', 'motorway'), ['>=', ['zoom'], 14]],
      layout: { 'symbol-placement': 'line', 'text-field': name, 'text-font': FONT, 'text-size': ['interpolate', ['linear'], ['zoom'], 12, 11, 16, 14], 'symbol-spacing': 380, 'text-pitch-alignment': 'map', 'text-max-angle': 30 },
      paint: words(c.label),
    }),
    layer({ id: 'water-name', type: 'symbol', 'source-layer': 'water_name', minzoom: 10, layout: { 'text-field': name, 'text-font': FONT, 'text-size': 12, 'text-max-width': 7 }, paint: words(c.labelWater) }),
    layer({
      id: 'building', type: 'fill-extrusion', source: 'houses', 'source-layer': 'building', minzoom: 13, filter: ['!=', ['get', 'hide_3d'], true],
      paint: {
        'fill-extrusion-color': c.building, 'fill-extrusion-height': ['coalesce', ['get', 'render_height'], 5], 'fill-extrusion-base': ['coalesce', ['get', 'render_min_height'], 0],
        'fill-extrusion-opacity': ['interpolate', ['linear'], ['zoom'], 13, 0, 13.4, 1],
      },
    }),
    layer({ id: 'place-name', type: 'symbol', 'source-layer': 'place', maxzoom: 13, filter: classes('city', 'town', 'village', 'suburb'), layout: { 'text-field': name, 'text-font': FONT, 'text-size': ['match', ['get', 'class'], 'city', 15, 'town', 13, 12], 'text-max-width': 8 }, paint: words('#3d454b') }),
  ],
});
