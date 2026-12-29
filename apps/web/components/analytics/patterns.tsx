'use client';
import type { Location, Stop, Weekday } from '@regulars/contracts';
import { addDays, formatDate } from '@/lib/dates';
import type { Format } from '@/lib/scenarios';
import { axis, hasWeather, heat, isWet, METRICS, salesOf, WEEKDAY_ORDER, weekdayOf } from '@/lib/stats';
import { useWidth } from '@/lib/use-width';
import { degrees, plural, usesFahrenheit, weatherText } from '@/lib/words';
import { useTip } from '../tip';

const average = METRICS.average.of;
export const Block = ({ title, note, children }: { title: string; note: React.ReactNode; children: React.ReactNode }) => <section aria-label={title} className="min-w-0"><h2 className="text-lead">{title}</h2><p className="mt-0.5 text-ink-3">{note}</p>{children}</section>;

/** A square for every day worked, darker for more sales. A gap shows as a gap. */
export function Calendar({ weeks, days, stops, quiet, name, money, timezone }: { weeks: string[]; days: Weekday[]; stops: Stop[]; quiet: (s: Stop) => boolean; name: (id: string) => string; money: Format; timezone: string }) {
  const [box, width] = useWidth<HTMLDivElement>();
  const tip = useTip();
  const LEFT = 40, ROW = 41, HEAD = 22;
  const shown = weeks.slice(-Math.max(8, Math.floor((width - LEFT) / 15))), cell = Math.min(46, (width - LEFT) / shown.length);
  const on = new Map<string, Stop[]>();
  for (const s of stops) on.set(s.date, [...(on.get(s.date) ?? []), s]);
  const best = Math.max(1, ...[...on.values()].map(salesOf));
  let month = '';
  return (
    <div ref={box} className="mt-3" style={{ minHeight: HEAD + days.length * ROW }}>
      {width > 0 && (
        <svg width={width} height={HEAD + days.length * ROW} className="chart" role="img" aria-label="Sales for each day worked, by week. The Sales page has the figures.">
          {days.map((d, r) => <text key={d} x="0" y={HEAD + r * ROW + 24}>{d}</text>)}
          {shown.map((w, i) => {
            const x = LEFT + i * cell, m = formatDate(addDays(w, 6), { month: 'short' }), fresh = m !== month && i < shown.length - 1;
            if (fresh) month = m;
            return (
              <g key={w}>
                {fresh && <text x={x + 1} y="12">{m}</text>}
                {days.map((d, r) => {
                  const date = addDays(w, WEEKDAY_ORDER.indexOf(d)), here = on.get(date) ?? [], sold = here.filter((s) => !s.cancelled), y = HEAD + r * ROW, off = here.length > 0 && !sold.length;
                  const words = here.length ? tip([formatDate(date), ...here.map((s) => `${name(s.location_id)}, ${s.cancelled ? 'cancelled' : s.gross_sales_cents === null ? 'no sales figure' : money(s.gross_sales_cents)}`), weatherText(here[0]!.weather, timezone)].filter(Boolean).join('\n')) : {};
                  return (
                    <g key={d} opacity={here.length && here.every(quiet) ? 0.22 : 1} {...words}>
                      <rect x={x + 1.5} y={y} width={cell - 3} height={ROW - 3} rx="4" fill={sold.length ? heat((salesOf(sold) / best) ** 1.25).background : '#f0f2f1'} />
                      {off && <path d={`M${x + cell * 0.25} ${y + ROW - 11}L${x + cell * 0.75} ${y + 8}`} stroke="var(--ink-3)" strokeWidth="1.700" />}
                    </g>
                  );
                })}
              </g>
            );
          })}
        </svg>
      )}
    </div>
  );
}

/** Average sales for each place on each weekday. On a phone the name gets a line of its own. */
export function Grid({ locations, days, stops, only, money }: { locations: Location[]; days: Weekday[]; stops: Stop[]; only: string | null; money: Format }) {
  const rows = locations.map((l) => ({ l, cells: days.map((d) => stops.filter((s) => s.location_id === l.id && weekdayOf(s.date) === d)) }));
  const best = Math.max(1, ...rows.flatMap((r) => r.cells.map((c) => average(c) ?? 0)));
  const columns = { '--days': days.length } as React.CSSProperties;
  const row = 'grid grid-cols-[repeat(var(--days),minmax(0,1fr))] gap-1 md:grid-cols-[minmax(0,1.6fr)_repeat(var(--days),minmax(0,1fr))]';
  return (
    <div role="table" aria-label="Average sales per stop by location and weekday" className="mt-3 space-y-1" style={columns}>
      <div role="row" className={`${row} text-center text-small text-ink-3`}><span role="columnheader" className="sr-only md:not-sr-only"><span className="sr-only">Location</span></span>{days.map((d) => <span key={d} role="columnheader">{d}</span>)}</div>
      {rows.map(({ l, cells }) => (
        <div key={l.id} role="row" className={`${row} items-center ${only && only !== l.id ? 'opacity-40' : ''}`}>
          <span role="rowheader" className="col-span-full pr-2 leading-tight max-md:mt-2 md:col-span-1 md:line-clamp-2">{l.name}</span>
          {cells.map((c, i) => {
            const value = average(c);
            return value === null
              ? <span key={days[i]} role="cell" className="grid h-11 place-items-center rounded-md bg-wash text-center text-label leading-tight text-ink-3">Not tried</span>
              : <span key={days[i]} role="cell" className="num grid h-11 content-center rounded-md text-center leading-tight" style={heat((value / best) ** 1.6)}><b>{money(value)}</b><span className="text-label">{days.length > 5 ? c.length : plural(c.length, 'stop')}{days.length > 5 && <span className="sr-only"> stops</span>}</span></span>;
          })}
        </div>
      ))}
    </div>
  );
}

export function weatherWords(stops: Stop[], money: Format) {
  const known = stops.filter(hasWeather), wet = known.filter(isWet), dry = known.filter((s) => !isWet(s));
  return wet.length && dry.length ? `Rain or snow days averaged ${money(average(wet)!)}, dry days ${money(average(dry)!)}` : 'Not enough wet and dry days yet to compare';
}
/** Sales against temperature, a dot per stop. Open dots had rain or snow. */
export function Weather({ stops, name, money, timezone }: { stops: Stop[]; name: (id: string) => string; money: Format; timezone: string }) {
  const [box, width] = useWidth<HTMLDivElement>();
  const tip = useTip();
  const f = usesFahrenheit(timezone), dots = stops.filter((s) => s.weather.temp_c !== null).map((s) => ({ s, t: degrees(s.weather.temp_c!, f) }));
  if (dots.length < 5) return <p className="mt-4 rounded-card bg-wash px-4 py-3 text-ink-2">Temperatures fill in by themselves once your locations have an address.</p>;
  const H = 270, LEFT = 58, BASE = H - 40, { top, step } = axis(Math.max(...dots.map(({ s }) => s.gross_sales_cents!)), 5), by = f ? 20 : 10;
  const low = Math.floor(Math.min(...dots.map((d) => d.t)) / by) * by, high = Math.max(low + by, Math.ceil(Math.max(...dots.map((d) => d.t)) / by) * by);
  const x = (t: number) => LEFT + 8 + ((t - low) / (high - low)) * (width - LEFT - 16), y = (v: number) => BASE - (v / top) * (BASE - 8);
  return (
    <div ref={box} className="mt-3 h-[270px]">
      {width > 0 && (
        <svg width={width} height={H} className="chart" role="img" aria-label={`Sales against temperature for ${plural(dots.length, 'stop')}. ${weatherWords(stops, money)}.`}>
          {Array.from({ length: Math.round(top / step) + 1 }, (_, i) => i * step).map((v) => <g key={v}><path d={`M${LEFT} ${y(v)}H${width}`} stroke={v ? '#e9ecec' : 'var(--line-2)'} /><text x="0" y={y(v) + 4}>{money(v)}</text></g>)}
          {Array.from({ length: (high - low) / by + 1 }, (_, i) => low + i * by).map((t, i, all) => <text key={t} x={x(t)} y={BASE + 18} textAnchor={i === 0 ? 'start' : i === all.length - 1 ? 'end' : 'middle'}>{t}°{f ? 'F' : 'C'}</text>)}
          {dots.map(({ s, t }) => { const wet = isWet(s); return <circle key={s.id} cx={x(t)} cy={y(s.gross_sales_cents!)} r="5" fill={wet ? '#fff' : 'var(--accent)'} fillOpacity={wet ? 1 : 0.75} stroke={wet ? 'var(--accent)' : '#fff'} strokeWidth={wet ? 2 : 1} {...tip(`${formatDate(s.date)}, ${name(s.location_id)}\n${money(s.gross_sales_cents!)}, ${weatherText(s.weather, timezone)}`)} />; })}
          <circle cx={LEFT + 5} cy={H - 5} r="5" fill="var(--accent)" /><text x={LEFT + 16} y={H - 1}>Dry</text>
          <circle cx={LEFT + 58} cy={H - 5} r="4.500" fill="#fff" stroke="var(--accent)" strokeWidth="2" /><text x={LEFT + 69} y={H - 1}>Rain or snow</text>
        </svg>
      )}
    </div>
  );
}

/** Average sales per stop in each month of the last year. */
export function Months({ stops, money }: { stops: Stop[]; money: Format }) {
  const months = [...new Set(stops.map((s) => s.date.slice(0, 7)))].slice(-12).map((m) => ({ m, value: average(stops.filter((s) => s.date.startsWith(m)))! }));
  const best = Math.max(1, ...months.map((x) => x.value)), tight = months.length > 7;
  return (
    <ul className="mt-3 grid h-[250px] items-end gap-1.5 md:gap-2" style={{ gridTemplateColumns: `repeat(${Math.max(4, months.length)}, minmax(0, 1fr))` }}>
      {months.map(({ m, value }) => (
        <li key={m} className="flex h-full flex-col justify-end text-center text-small">
          <b className={`num mb-1 ${tight ? 'text-label max-md:sr-only' : ''}`}>{money(value)}</b>
          <span aria-hidden className={`rounded-t ${value === best ? 'bg-accent' : 'bg-accent-soft'}`} style={{ height: (value / best) * 195 }} />
          <span className="border-t border-line-2 pt-1 text-label text-ink-3">{formatDate(`${m}-01`, { month: tight ? 'narrow' : 'short' })}</span>
        </li>
      ))}
    </ul>
  );
}
