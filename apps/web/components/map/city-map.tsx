'use client';
import 'maplibre-gl/dist/maplibre-gl.css';
import type { CustomLayerInterface, GeoJSONSource, Map as StreetMap } from 'maplibre-gl';
import { useEffect, useImperativeHandle, useRef, useState } from 'react';
import { mapColors } from '@regulars/design';
import { between, bounds, collection, column, crowded, headingTo, metresPerPixel, truck, type Spot } from './shapes';
import { sharpenBuildings, streetStyle } from './style';

export type Place = Spot & { id: string; name: string };
/** What stands at a place: how tall its column is, 0 to 1, and the label on top of it. */
export type Column = { height: number; label: string; strong?: boolean };
export type Padding = { top: number; right: number; bottom: number; left: number };
export type MapHandle = { zoom: (by: number) => void; turn: () => void; home: () => void; drive: (from: string, to: string, share: number) => void };

const TILT = 54, TURN = -18;
const COLUMN = { radius: 9, height: 92 }, TRUCK = 34;
const calm = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
/** Where to look before any spot has an address. */
const START: [RegExp, [number, number], number][] = [[/^(America|US)\//, [-97, 39], 3.4], [/^Europe\//, [9, 49], 3.6], [/^Australia\//, [134, -26], 3.4], [/^Asia\//, [95, 28], 2.8], [/^Africa\//, [20, 3], 2.8]];

/** The closest view that keeps every place, with its column and label, inside the free part of the window. */
function framed(m: StreetMap, places: Spot[], pad: Padding, angle: { pitch: number; bearing: number }, flat: boolean) {
  const back = { center: m.getCenter(), zoom: m.getZoom(), pitch: m.getPitch(), bearing: m.getBearing(), padding: m.getPadding() };
  const { clientWidth: w, clientHeight: h } = m.getContainer();
  // Half a label to each side, and a column with its label above.
  const side = 104, above = flat ? 70 : COLUMN.height + 40, below = 24;
  const [free, tall] = [Math.max(80, w - pad.left - pad.right - side * 2), Math.max(60, h - pad.top - pad.bottom - above - below)];
  let next = { center: m.getCenter(), zoom: 13 };
  const [[west, south], [east, north]] = bounds(places);
  next.center.lng = (west + east) / 2; next.center.lat = (south + north) / 2;
  for (let i = 0; i < 6; i++) {
    m.jumpTo({ ...next, ...angle, padding: { top: 0, right: 0, bottom: 0, left: 0 } });
    const at = places.map((p) => m.project(p)), xs = at.map((p) => p.x), ys = at.map((p) => p.y);
    const [left, right, top, bottom] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
    const zoom = Math.min(15, next.zoom + Math.log2(Math.min(free / Math.max(1, right - left), tall / Math.max(1, bottom - top))) * (i < 5 ? 1 : 0));
    const [x, y] = [(left + right) / 2 - (pad.left - pad.right) / 2, (top + bottom) / 2 - (pad.top - pad.bottom + above - below) / 2];
    next = { center: m.unproject([x, y]), zoom };
  }
  m.jumpTo(back);
  return { ...next, ...angle };
}

/**
 * The live 3D street map with a column for each spot and the truck. Labels are ordinary buttons laid over it,
 * so a keyboard and a screen reader can use them. Without 3D or a signal the rest of the page still works.
 */
export function CityMap({ ref, places, columns, selected = null, onPick, route = [], truckAt = null, flat = false, padding, timezone, draggable = false }: {
  ref?: React.Ref<MapHandle>; places: Place[]; columns: Record<string, Column>; selected?: string | null; onPick?: (id: string) => void;
  /** Places in the order the truck visits them. */
  route?: string[]; truckAt?: string | null; flat?: boolean; padding: Padding; timezone: string; draggable?: boolean;
}) {
  const box = useRef<HTMLDivElement>(null);
  const pins = useRef<Record<string, HTMLButtonElement | null>>({});
  const map = useRef<StreetMap | null>(null);
  const [state, setState] = useState<'loading' | 'ready' | 'no-3d'>('loading');
  const [streets, setStreets] = useState(true);
  const live = useRef({ places, columns, selected, flat, padding, truck: null as { at: Spot; heading: number } | null, heights: {} as Record<string, number> });
  Object.assign(live.current, { places, columns, selected, flat, padding });
  const place = (id: string | null) => live.current.places.find((p) => p.id === id);

  /** Puts columns and truck on the map at the size that suits the zoom. */
  const draw = useRef(() => {
    const m = map.current, now = live.current;
    const source = m?.getSource<GeoJSONSource>('shapes');
    if (!m || !source) return;
    const zoom = m.getZoom();
    const shapes = now.places.map((p) => {
      const size = metresPerPixel(p.lat, zoom), h = now.heights[p.id] ?? 0;
      const strong = now.columns[p.id]?.strong || p.id === now.selected;
      const quiet = !strong && (now.selected !== null || Object.values(now.columns).some((c) => c.strong));
      return column(p.id, p, (now.flat ? 7 + 15 * Math.sqrt(h) : COLUMN.radius) * size, Math.max(1.5, now.flat ? 0 : h * COLUMN.height) * size, quiet ? mapColors.columnSoft : mapColors.column);
    });
    if (now.truck) shapes.push(...truck(now.truck.at, TRUCK * metresPerPixel(now.truck.at.lat, zoom), now.truck.heading, { body: mapColors.truck, accent: mapColors.column, glass: mapColors.truckGlass }));
    source.setData(collection(shapes));
  });

  useEffect(() => {
    let gone = false, frame = 0;
    void import('maplibre-gl').then((gl) => {
      if (gone || !box.current) return;
      gl.setWorkerUrl(`${window.location.origin}/map/maplibre-gl-worker.mjs?v=${gl.getVersion()}`);
      const [, center, zoom] = START.find(([zone]) => zone.test(timezone)) ?? [null, [10, 25] as [number, number], 1.6];
      let m: StreetMap;
      try {
        m = new gl.Map({ container: box.current, style: streetStyle(), center, zoom, attributionControl: false, maxPitch: 65, canvasContextAttributes: { antialias: true }, keyboard: false, renderWorldCopies: false });
      } catch { return setState('no-3d'); }
      map.current = m;
      m.once('style.load', () => sharpenBuildings(m));
      // The labels over it do what the picture does, so the Tab key skips the picture.
      m.getCanvas().tabIndex = -1;
      m.on('error', (event) => { if ((event as { sourceId?: string }).sourceId === 'streets') setStreets(false); });
      m.on('sourcedata', (event) => { if (event.sourceId === 'streets' && event.tile) setStreets(true); });
      m.on('zoom', () => { cancelAnimationFrame(frame); frame = requestAnimationFrame(draw.current); });

      // Runs with every drawn frame, so the labels sit on their columns while the map moves.
      const labels: CustomLayerInterface = {
        id: 'labels', type: 'custom', renderingMode: '3d',
        render: (_, { defaultProjectionData: { mainMatrix: k } }) => {
          const now = live.current, { clientWidth: w, clientHeight: h } = m.getContainer(), size = m.getZoom();
          const placed = now.places.flatMap((p) => {
            const pin = pins.current[p.id];
            if (!pin) return [];
            const top = now.flat ? 0 : (now.heights[p.id] ?? 0) * COLUMN.height * metresPerPixel(p.lat, size);
            const { x, y, z } = gl.MercatorCoordinate.fromLngLat(p, top);
            const at = (row: number) => k[row]! * x + k[row + 4]! * y + k[row + 8]! * z + k[row + 12]!;
            const depth = at(3);
            return [{ pin, x: (at(0) / depth / 2 + 0.5) * w, y: (0.5 - at(1) / depth / 2) * h - (now.flat ? 14 : 6), rank: p.id === now.selected ? 2 : now.heights[p.id] ?? 0, behind: depth <= 0 }];
          }).sort((a, b) => b.rank - a.rank);
          const small = crowded(placed.map(({ pin, x, y }) => { const [pw, ph] = [Number(pin.dataset.w), Number(pin.dataset.h)]; return { x: x - pw / 2, y: y - ph, w: pw, h: ph }; }));
          placed.forEach(({ pin, x: at, y, behind }, i) => {
            // A label whose column is in view stays whole at the edge of the window.
            const half = small[i] ? 0 : Number(pin.dataset.w) / 2 + 8, x = at > 0 && at < w ? Math.min(w - half, Math.max(half, at)) : at;
            pin.style.transform = `translate(${x}px, ${y}px) translate(-50%, -100%)`;
            pin.style.visibility = behind ? 'hidden' : 'visible';
            pin.toggleAttribute('data-small', small[i]);
          });
        },
      };
      m.on('load', () => {
        if (gone) return;
        m.addSource('route', { type: 'geojson', data: collection([]) });
        m.addSource('shapes', { type: 'geojson', data: collection([]) });
        m.addLayer({ id: 'route', type: 'line', source: 'route', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': mapColors.column, 'line-width': 4, 'line-dasharray': [0.1, 1.9] } });
        m.addLayer({ id: 'shapes', type: 'fill-extrusion', source: 'shapes', paint: { 'fill-extrusion-color': ['get', 'color'], 'fill-extrusion-height': ['get', 'height'], 'fill-extrusion-base': ['get', 'base'], 'fill-extrusion-vertical-gradient': false } });
        m.addLayer(labels);
        setState('ready');
      });
    }).catch(() => { if (!gone) setState('no-3d'); });
    return () => { gone = true; cancelAnimationFrame(frame); map.current?.remove(); map.current = null; };
  }, [timezone]);

  // Columns grow or shrink to their new height.
  useEffect(() => {
    if (state !== 'ready') return;
    for (const p of places) { const pin = pins.current[p.id]; if (pin) { pin.removeAttribute('data-small'); pin.dataset.w = String(pin.offsetWidth); pin.dataset.h = String(pin.offsetHeight); } }
    const now = live.current, from = { ...now.heights }, began = performance.now(), time = calm() ? 0 : 420;
    let frame = 0;
    const step = () => {
      const t = time ? Math.min(1, (performance.now() - began) / time) : 1, eased = 1 - (1 - t) ** 3;
      now.heights = Object.fromEntries(places.map((p) => { const a = from[p.id] ?? 0, b = columns[p.id]?.height ?? 0; return [p.id, a + (b - a) * eased]; }));
      draw.current();
      if (t < 1) frame = requestAnimationFrame(step);
    };
    step();
    return () => cancelAnimationFrame(frame);
  }, [state, places, columns, selected, flat]);

  const line = route.join();
  useEffect(() => {
    if (state !== 'ready') return;
    const spots = line.split(',').map((id) => place(id)).filter((p) => p !== undefined);
    map.current!.getSource<GeoJSONSource>('route')!.setData(collection(spots.length > 1 ? [{ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: spots.map((s) => [s.lng, s.lat]) } }] : []));
  }, [state, places, line]);

  /** Parks the truck beside its column instead of inside it. */
  const park = (at: Spot, heading: number) => {
    const m = map.current!, point = m.project(at);
    const beside = m.unproject([point.x + 26, point.y + 8]);
    live.current.truck = { at: { lat: beside.lat, lng: beside.lng }, heading };
    draw.current();
  };
  const settled = useRef<() => void>(() => {});
  settled.current = () => { const at = place(truckAt); if (at) park(at, 1.1); else { live.current.truck = null; draw.current(); } };
  useEffect(() => {
    if (state !== 'ready') return;
    settled.current();
    const again = () => settled.current();
    map.current!.on('moveend', again);
    return () => { map.current?.off('moveend', again); };
  }, [state, places, truckAt]);

  const look = (id: string | null, jump = false) => {
    const m = map.current, at = place(id), now = live.current;
    if (!m || !now.places.length) return;
    const angle = { pitch: now.flat ? 0 : TILT, bearing: now.flat ? 0 : TURN }, duration = jump || calm() ? 0 : 900;
    const room = { width: m.getContainer().clientWidth, height: m.getContainer().clientHeight };
    // Panels can leave too little room to aim into on a small window.
    const pad = now.padding.left + now.padding.right > room.width - 160 || now.padding.top + now.padding.bottom > room.height - 120 ? { top: 60, right: 40, bottom: 30, left: 40 } : now.padding;
    if (at) return void m.easeTo({ center: at, zoom: Math.max(m.getZoom(), 15), padding: pad, ...angle, duration });
    m.easeTo({ ...framed(m, now.places, pad, angle, now.flat), padding: { top: 0, right: 0, bottom: 0, left: 0 }, duration });
  };
  const where = places.map((p) => `${p.id}${p.lat}${p.lng}`).join();
  const first = useRef(true);
  const pads = Object.values(padding).join();
  useEffect(() => {
    if (state !== 'ready') return;
    // The map opens where it belongs. It only travels when something changes.
    look(selected, first.current);
    if (places.length) first.current = false;
  }, [state, where, selected, flat, pads]);

  useImperativeHandle(ref, () => ({
    zoom: (by) => map.current?.easeTo({ zoom: map.current.getZoom() + by, duration: calm() ? 0 : 250 }),
    turn: () => map.current?.easeTo({ bearing: map.current.getBearing() + 45, duration: calm() ? 0 : 500 }),
    home: () => look(null),
    drive: (from, to, share) => {
      const a = place(from), b = place(to);
      if (state !== 'ready' || !a || !b) return;
      if (share <= 0 || a === b) return park(a, 1.1);
      if (share >= 1) return park(b, 1.1);
      live.current.truck = { at: between(a, b, share), heading: headingTo(a, b) };
      draw.current();
    },
  }));

  return (
    <div className="absolute inset-0 isolate overflow-hidden bg-[#eceee9]">
      <div ref={box} className="size-full" aria-hidden />
      {state === 'no-3d' ? (
        <p className="absolute inset-0 grid place-items-center p-8 text-center text-ink-2">This browser can’t draw the map. Everything else still works.</p>
      ) : (
        <div className="pointer-events-none absolute inset-0 overflow-hidden" hidden={state !== 'ready'}>
          {places.map((p) => (
            <button key={p.id} type="button" ref={(el) => { pins.current[p.id] = el; }} aria-pressed={onPick ? p.id === selected : undefined} onClick={() => onPick?.(p.id)}
              draggable={draggable || undefined} onDragStart={(e) => { e.dataTransfer.setData('text/plain', p.id); e.dataTransfer.effectAllowed = 'copy'; }}
              className={`pin group pointer-events-auto absolute top-0 left-0 max-w-54 rounded-[10px] bg-paper px-3 pt-1.5 pb-2 text-left text-label leading-tight text-ink-2 shadow-float will-change-transform aria-pressed:z-1 aria-pressed:bg-ink aria-pressed:text-rail-ink data-small:size-4 data-small:rounded-pill data-small:border-3 data-small:border-paper data-small:bg-ink data-small:p-0 ${draggable ? 'cursor-grab active:cursor-grabbing' : ''}`}>
              <span className="block truncate group-data-small:sr-only">{p.name}</span>
              <b className="num block truncate text-lead leading-snug text-ink group-aria-pressed:text-paper group-data-small:sr-only">{columns[p.id]?.label ?? 'No stops'}</b>
            </button>
          ))}
        </div>
      )}
      {!streets && state === 'ready' && <p role="status" className="absolute top-2 left-1/2 z-1 -translate-x-1/2 rounded-input bg-paper px-3 py-1.5 text-small shadow-float md:top-18">The street map needs a connection.</p>}
      <p className="absolute bottom-1 left-3 z-1 text-[11px] text-ink-2 [&_a:hover]:underline">
        <a href="https://openfreemap.org" target="_blank" rel="noreferrer">OpenFreeMap</a> <a href="https://www.openmaptiles.org/" target="_blank" rel="noreferrer">© OpenMapTiles</a> <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">Data from OpenStreetMap</a>
      </p>
    </div>
  );
}
