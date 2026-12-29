'use client';
import { LocateFixed, Minus, Plus, RotateCw } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { stroke } from '@regulars/design';
import { CityMap, type MapHandle, type Padding } from '@/components/map/city-map';
import { SpotPanel } from '@/components/map/spot-panel';
import { Timeline } from '@/components/map/timeline';
import { WeekPanel } from '@/components/map/week-panel';
import { usePlayback } from '@/components/map/use-playback';
import { useLoaded, useRegulars } from '@/components/store-provider';
import { SyncNotice } from '@/components/sync-notice';
import { Segments, Skeleton } from '@/components/ui';
import { addDays, todayIn, weekStart } from '@/lib/dates';
import { formatCount } from '@/lib/money';
import { moneyFormat } from '@/lib/scenarios';
import { METRICS, onMap, served, thisWeek, weekdayOf, weeksOf, workedDays, type Metric } from '@/lib/stats';
import { useWide } from '@/lib/use-wide';

const NARROW: Padding = { top: 10, right: 20, bottom: 20, left: 20 };

export default function MapPage() {
  const loaded = useLoaded();
  const { vendor } = useRegulars();
  if (loaded === 'none') return <div className="max-w-xl p-4 md:p-7"><h1 className="sr-only">Map</h1><SyncNotice /></div>;
  if (loaded !== 'ready' || !vendor) return <MapSkeleton />;
  return <Home />;
}

function Home() {
  const { vendor: known, stops, locations } = useRegulars();
  const vendor = known!;
  const wide = useWide();
  const today = todayIn(vendor.timezone);
  const map = useRef<MapHandle>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [metric, setMetric] = useState<Metric>('average');
  const [day, setDay] = useState('all');
  const [flat, setFlat] = useState(false);
  const weeks = useMemo(() => weeksOf(stops, today), [stops, today]);
  const [span, setSpan] = useState<{ from: string; to: string } | null>(null);
  const shown = span ?? { from: weeks.at(-8)!, to: weeks.at(-1)! };

  const active = useMemo(() => locations.filter((l) => l.active || stops.some((s) => s.location_id === l.id)), [locations, stops]);
  const places = useMemo(() => active.filter(onMap).map(({ id, name, lat, lng }) => ({ id, name, lat: lat!, lng: lng! })), [active]);
  const ran = useMemo(() => served(stops), [stops]);
  const playback = usePlayback(ran, weeks[0]!, today, map);

  const days = useMemo(() => workedDays(ran), [ran]);
  const within = useMemo(() => {
    const [from, to] = playback.date ? [addDays(playback.date, -56), playback.date] : [shown.from, addDays(shown.to, 6)];
    return ran.filter((s) => s.date >= from && s.date <= to && (day === 'all' || weekdayOf(s.date) === day));
  }, [ran, playback.date, shown.from, shown.to, day]);

  const money = moneyFormat(vendor.currency);
  const show = (value: number | null) => (value === null ? 'No stops' : METRICS[metric].money ? money(value) : formatCount(Math.round(value)));
  const values = useMemo(() => Object.fromEntries(active.map((l) => [l.id, METRICS[metric].of(within.filter((s) => s.location_id === l.id))])), [active, within, metric]);
  const top = Math.max(1, ...Object.values(values).map((v) => v ?? 0));
  const labels = JSON.stringify(Object.fromEntries(active.map((l) => [l.id, { height: (values[l.id] ?? 0) / top, label: show(values[l.id] ?? null) }])));
  const columns = useMemo(() => JSON.parse(labels) as Record<string, { height: number; label: string }>, [labels]);

  const monday = weekStart(today);
  const route = useMemo(() => ran.filter((s) => s.date >= monday).map((s) => s.location_id).filter((id, i, all) => id !== all[i - 1]), [ran, monday]);
  const week = useMemo(() => thisWeek(stops, today), [stops, today]);
  const pick = useCallback((id: string | null) => { playback.stop(); setSelected((now) => (now === id ? null : id)); }, [playback.stop]);
  const back = useRef<string | null>(null);
  const close = () => { back.current = selected; setSelected(null); };
  useEffect(() => { if (!selected && back.current) { document.querySelector<HTMLElement>(`[data-spot="${back.current}"]`)?.focus(); back.current = null; } }, [selected]);

  const spot = active.find((l) => l.id === selected);
  const padding = useMemo(() => (wide ? { top: 56, right: spot ? 368 : 70, bottom: 190, left: 380 } : NARROW), [wide, spot !== undefined]);
  const tool = 'grid h-11 w-11 place-items-center font-bold hover:bg-wash md:h-10';
  const latest = ran.at(-1)?.location_id ?? null;

  return (
    <div className="flex flex-col md:fixed md:inset-0 md:left-19 md:block">
      <h1 className="sr-only">Map</h1>
      <div className="relative h-[52dvh] md:absolute md:inset-0 md:h-auto">
        <CityMap ref={map} places={places} columns={columns} selected={selected} onPick={pick} route={playback.date ? [] : route} truckAt={playback.date ? null : latest} flat={flat} padding={padding} timezone={vendor.timezone} />
        <div className={`absolute right-3 bottom-3 z-2 grid overflow-hidden rounded-[11px] bg-paper shadow-float md:right-4 md:bottom-4 ${spot ? 'md:hidden' : ''}`} role="group" aria-label="Map view">
          <button type="button" className={tool} aria-label="Zoom in" onClick={() => map.current?.zoom(0.8)}><Plus aria-hidden size={20} strokeWidth={stroke} /></button>
          <button type="button" className={tool} aria-label="Zoom out" onClick={() => map.current?.zoom(-0.8)}><Minus aria-hidden size={20} strokeWidth={stroke} /></button>
          <button type="button" className={tool} aria-label="Turn the map" onClick={() => map.current?.turn()}><RotateCw aria-hidden size={18} strokeWidth={stroke} /></button>
          <button type="button" className={tool} aria-label={flat ? '3D view' : '2D view'} onClick={() => setFlat(!flat)}>{flat ? '3D' : '2D'}</button>
          <button type="button" className={tool} aria-label="Show every location" onClick={() => { setSelected(null); map.current?.home(); }}><LocateFixed aria-hidden size={19} strokeWidth={stroke} /></button>
        </div>
      </div>

      {ran.length > 0 && (
        <div className={`z-2 flex flex-wrap items-center gap-1 border-b border-line p-2 md:absolute md:top-4 md:left-[380px] md:max-w-[calc(100%-396px)] md:flex-nowrap md:rounded-[11px] md:border-0 md:bg-paper md:p-1 md:shadow-float ${spot ? 'xl:max-w-[calc(100%-748px)] md:max-xl:hidden' : ''}`}>
          <Segments label="Day" value={day} onChange={(d) => { playback.stop(); setDay(d); }} options={[{ value: 'all', label: 'All days' }, ...days.map((d) => ({ value: d as string, label: d as string }))]} />
          <select aria-label="Show on the map" className="quiet-select h-11 min-w-0 flex-1 rounded-[7px] border-line bg-paper pl-3 max-md:basis-full font-medium md:h-9 md:rounded-none md:border-l" value={metric} onChange={(e) => setMetric(e.target.value as Metric)}>
            {Object.entries(METRICS).map(([key, { label }]) => <option key={key} value={key}>{label}</option>)}
          </select>
        </div>
      )}

      <WeekPanel week={week} today={today} active={active} values={values} show={show} ran={ran} selected={selected} onPick={pick} />
      {spot && <SpotPanel location={spot} stops={stops} from={weeks[0]!} today={today} onClose={close} />}
      {ran.length > 0 && <Timeline weeks={weeks} today={today} stops={selected ? ran.filter((s) => s.location_id === selected) : ran} count={selected ? within.filter((s) => s.location_id === selected) : within} span={shown} onSpan={(next) => { playback.stop(); setSpan(next); }} playback={playback} narrow={Boolean(spot)} />}
    </div>
  );
}

const MapSkeleton = () => (
  <div role="status" aria-label="Loading your week" className="md:fixed md:inset-0 md:left-19 md:bg-[#eceee9]">
    <h1 className="sr-only">Map</h1>
    <div className="p-4 md:absolute md:top-4 md:left-4 md:w-[348px] md:rounded-panel md:bg-paper md:p-5 md:shadow-float">
      <Skeleton className="h-4 w-28" /><Skeleton className="mt-3 h-9 w-40" /><Skeleton className="mt-3 h-4 w-56" />
      <div className="mt-7 space-y-6">{[0, 1, 2, 3].map((i) => <div key={i} className="flex justify-between"><Skeleton className="h-9 w-36" /><Skeleton className="h-9 w-16" /></div>)}</div>
    </div>
  </div>
);
