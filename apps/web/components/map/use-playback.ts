import { useCallback, useEffect, useRef, useState } from 'react';
import type { Stop } from '@regulars/contracts';
import { addDays, daysBetween } from '@/lib/dates';
import type { MapHandle } from './city-map';

const DAYS_PER_SECOND = 7;

/** Plays the log from the first week to today: the date moves on and the truck drives from stop to stop. */
export function usePlayback(ran: Stop[], first: string, today: string, map: React.RefObject<MapHandle | null>) {
  const [playing, setPlaying] = useState(false);
  const [date, setDate] = useState<string | null>(null);
  const [at, setAt] = useState<Stop | null>(null);
  const clock = useRef(0);
  const stop = useCallback(() => { setPlaying(false); setDate(null); setAt(null); clock.current = 0; }, []);
  const toggle = useCallback(() => setPlaying((now) => !now), []);

  useEffect(() => {
    if (!playing) return;
    const length = daysBetween(first, today), days = ran.map((s) => daysBetween(first, s.date));
    let frame = 0, last = performance.now(), shown = -1;
    const step = (now: number) => {
      clock.current += Math.min(0.1, (now - last) / 1000) * DAYS_PER_SECOND;
      last = now;
      if (clock.current > length) return stop();
      const next = days.findIndex((d) => d > clock.current), here = next < 0 ? ran.length - 1 : next - 1;
      const from = ran[Math.max(0, here)], to = next < 0 ? undefined : ran[next];
      if (from && to) {
        const start = here < 0 ? 0 : days[here]!, share = (clock.current - start) / Math.max(1, days[next]! - start);
        map.current?.drive(from.location_id, to.location_id, Math.max(0, (share - 0.35) / 0.65));
      }
      if (Math.floor(clock.current) !== shown) { shown = Math.floor(clock.current); setDate(addDays(first, shown)); setAt(here < 0 ? null : ran[here]!); }
      frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [playing, ran, first, today, map, stop]);

  return { playing, date, at, toggle, stop };
}
export type Playback = ReturnType<typeof usePlayback>;
