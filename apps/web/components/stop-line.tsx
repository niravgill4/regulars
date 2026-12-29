'use client';
import { CircleAlert, Clock, Cloud, CloudLightning, CloudRain, Snowflake, Sun, Thermometer } from 'lucide-react';
import type { Stop } from '@regulars/contracts';
import { stroke } from '@regulars/design';
import { relativeDate } from '@/lib/dates';
import { formatCount, formatMoney } from '@/lib/money';
import type { StopView } from '@/lib/records';
import { CANCEL_REASONS, weatherText } from '@/lib/words';
import { useRegulars } from './store-provider';

const SKY = { clear: Sun, cloudy: Cloud, rain: CloudRain, snow: Snowflake, storm: CloudLightning, other: Thermometer } satisfies Record<NonNullable<Stop['weather']['condition']>, unknown>;

export function StopLine({ stop, today, onOpen }: { stop: StopView; today: string; onOpen: () => void }) {
  const { vendor, locations, trucks } = useRegulars();
  const weather = weatherText(stop.weather, vendor!.timezone);
  const Sky = SKY[stop.weather.condition ?? 'other'];
  const truck = trucks.length > 1 && trucks.find((t) => t.id === stop.truck_id)?.name;
  return (
    <button type="button" onClick={onOpen} className="flex min-h-18 w-full items-start justify-between gap-4 bg-paper py-3 text-left hover:bg-wash">
      <span className="min-w-0">
        <span className="block font-bold wrap-break-word">{locations.find((l) => l.id === stop.location_id)?.name ?? 'Unknown location'}</span>
        <span className="flex flex-wrap items-center gap-x-3 text-small text-ink-2">
          <span>{relativeDate(stop.date, today)}</span>
          {truck && <span>{truck}</span>}
          {weather && <span className="inline-flex items-center gap-1"><Sky aria-hidden size={18} strokeWidth={stroke} />{weather}</span>}
        </span>
        {stop.sync === 'waiting' && <span className="flex items-center gap-1 text-small text-ink-2"><Clock aria-hidden size={18} strokeWidth={stroke} />Waiting to sync</span>}
        {stop.sync === 'problem' && <span className="flex items-center gap-1 text-small font-bold"><CircleAlert aria-hidden size={18} strokeWidth={stroke} />Couldn’t send. Open to fix</span>}
      </span>
      <span className="shrink-0 text-right">
        {stop.cancelled ? <>
          <span className="block font-bold">Cancelled</span>
          {stop.cancel_reason && <span className="block text-small text-ink-2">{CANCEL_REASONS[stop.cancel_reason]}</span>}
        </> : <>
          <span className="num block text-lead leading-normal font-bold">{formatMoney(stop.gross_sales_cents ?? 0, vendor!.currency)}</span>
          <span className="num block text-small tracking-normal text-ink-2">{stop.transactions_count === null ? 'No order count' : `${formatCount(stop.transactions_count)} ${stop.transactions_count === 1 ? 'order' : 'orders'}`}</span>
        </>}
      </span>
    </button>
  );
}
