'use client';
import { CircleAlert, Clock } from 'lucide-react';
import type { Stop } from '@regulars/contracts';
import { stroke } from '@regulars/design';
import { formatDate, formatTime } from '@/lib/dates';
import { formatCount, formatMoney } from '@/lib/money';
import type { StopView } from '@/lib/records';
import { ordersOf, salesOf, served } from '@/lib/stats';
import { CANCEL_REASONS, weatherText } from '@/lib/words';
import { useSheets } from './sheets';
import { useRegulars } from './store-provider';

type Week = { week: string; title: string; items: StopView[]; totals: Stop[] };
const right = 'num px-3 text-right';

/** Every stop as a row, a block per week. Any row opens the stop to change or delete it. */
export function SalesTable({ weeks }: { weeks: Week[] }) {
  const { vendor, stops, locations, trucks } = useRegulars();
  const sheets = useSheets();
  const money = (cents: number) => formatMoney(cents, vendor!.currency);
  const top = Math.max(1, ...served(stops).map((s) => s.gross_sales_cents!));
  const head = 'px-3 pb-2 font-normal';
  return (
    <table className="mt-5 w-full border-collapse text-left">
      <thead className="border-b border-line-2 text-ink-3"><tr>
        <th scope="col" className={head}>Date</th><th scope="col" className={head}>Location</th><th scope="col" className={head}>Weather</th><th scope="col" className={head}>Notes</th>
        <th scope="col" className={`${head} text-right`}>Orders</th><th scope="col" className={`${head} hidden text-right lg:table-cell`}>Average order</th><th scope="col" className={`${head} text-right`}>Sales</th>
      </tr></thead>
      {weeks.map(({ week, title, items, totals }) => (
        <tbody key={week}>
          <tr className="border-b border-line"><th scope="rowgroup" colSpan={4} className="px-3 pt-6 pb-2">{title}</th><td className={`${right} pt-6 pb-2 font-bold`}>{formatCount(ordersOf(totals))}</td><td className="hidden lg:table-cell" /><td className={`${right} pt-6 pb-2 font-bold`}>{money(salesOf(totals))}</td></tr>
          {items.map((s) => {
            const place = locations.find((l) => l.id === s.location_id)?.name ?? 'Unknown location', truck = trucks.length > 1 && trucks.find((t) => t.id === s.truck_id)?.name;
            return (
              <tr key={s.id} onClick={() => sheets.log({ stopId: s.id })} className="h-10.5 cursor-pointer hover:bg-wash">
                <td className="rounded-l-lg px-3 whitespace-nowrap"><button type="button" className="min-h-6 hover:underline" aria-label={`${formatDate(s.date)}, ${place}. Edit`} onClick={(e) => { e.stopPropagation(); sheets.log({ stopId: s.id }); }}>{formatDate(s.date)}</button></td>
                <td className="px-3 wrap-break-word">{place}{truck && <span className="text-ink-3">, {truck}</span>}</td>
                <td className="px-3 text-ink-3">{weatherText(s.weather, vendor!.timezone) || 'Not set'}</td>
                <td className="space-x-1.5 px-3">
                  {s.cancelled && <Tag>Cancelled{s.cancel_reason && `, ${CANCEL_REASONS[s.cancel_reason].toLowerCase()}`}</Tag>}
                  {s.sold_out_at && <Tag strong>Sold out {formatTime(s.sold_out_at)}</Tag>}
                  {s.sync === 'waiting' && <span className="inline-flex items-center gap-1 text-small text-ink-2"><Clock aria-hidden size={15} strokeWidth={stroke} />Waiting to send</span>}
                  {s.sync === 'problem' && <span className="inline-flex items-center gap-1 text-small font-bold"><CircleAlert aria-hidden size={15} strokeWidth={stroke} />Couldn’t send. Open to fix</span>}
                </td>
                <td className={right}>{s.transactions_count === null ? '' : formatCount(s.transactions_count)}</td>
                <td className={`${right} hidden lg:table-cell`}>{s.transactions_count && s.gross_sales_cents !== null ? money(Math.round(s.gross_sales_cents / s.transactions_count)) : ''}</td>
                <td className="w-[24%] rounded-r-lg px-3">{!s.cancelled && s.gross_sales_cents !== null && (
                  <span className="flex items-center gap-3"><span aria-hidden className="h-2 flex-1"><span className="block h-full rounded-r-[4px] bg-accent-soft" style={{ width: `${(s.gross_sales_cents / top) * 100}%` }} /></span><b className="num w-20 text-right">{money(s.gross_sales_cents)}</b></span>
                )}</td>
              </tr>
            );
          })}
        </tbody>
      ))}
    </table>
  );
}

const Tag = ({ strong, children }: { strong?: boolean; children: React.ReactNode }) => <span className={`inline-block rounded-md px-2 py-0.5 text-small whitespace-nowrap ${strong ? 'bg-tint text-accent-ink' : 'bg-wash text-ink-2'}`}>{children}</span>;
