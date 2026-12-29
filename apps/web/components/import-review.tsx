'use client';
import { ChevronDown, ChevronRight, CircleAlert } from 'lucide-react';
import { useState } from 'react';
import type { ImportPreview, ImportProblem } from '@regulars/contracts';
import { stroke } from '@regulars/design';
import { formatDate, formatTime, relativeDate, todayIn } from '@/lib/dates';
import { twoWayDate } from '@/lib/import-file';
import type { Choices, OpenImport } from '@/lib/import-send';
import { formatCount, formatMoney } from '@/lib/money';
import { IMPORT_COLUMNS, IMPORT_SOURCES } from '@/lib/words';
import { ColumnsSheet, DaysSheet, PlacesSheet } from './import-sheets';
import { useRegulars } from './store-provider';
import { Button, Chips } from './ui';

type Props = {
  preview: ImportPreview; file: OpenImport; busy: 'reading' | 'preview' | 'commit' | null;
  /** The numbers shown are out of date or cannot be sent right now. */
  blocked: boolean; offline: boolean;
  trucks: { value: string; label: string }[] | null;
  timezone: string; currency: string;
  /** `silent` choices do not change the numbers, so the file is not sent again. */
  onChoose: (choices: Choices, silent?: boolean) => void;
  onCommit: () => void; onStartOver: () => void;
};

const n = (count: number, one: string, many = `${one}s`) => `${formatCount(count)} ${count === 1 ? one : many}`;
const longDay = (date: string) => formatDate(date, { month: 'short', day: 'numeric', year: 'numeric' });

/** What the file holds, what still needs an answer, and the one button that adds anything. */
export function ImportReview({ preview, file, busy, blocked, offline, trucks, timezone, currency, onChoose, onCommit, onStartOver }: Props) {
  const [sheet, setSheet] = useState<'columns' | 'places' | 'days' | null>(null);
  const [orderError, setOrderError] = useState('');
  const { choices } = file;
  const { stops, places, days, columns, missing, cards } = preview;
  const today = todayIn(timezone);
  const waiting = busy !== null;
  const choose = (patch: Partial<Choices>) => { setSheet(null); setOrderError(''); onChoose({ ...choices, ...patch }); };

  const openPlaces = places.filter((p) => !p.choice).length;
  const openDays = days.filter((d) => !d.choice).length;
  const visits = cards.available && choices.save_cards ? cards.new_visits : 0;
  const askOrder = preview.date_order_ambiguous || choices.date_order !== undefined;
  const example = twoWayDate(preview.sample.map((row) => row[columns.date ?? ''] ?? ''));

  const sheets = (
    <>
      {sheet === 'columns' && <ColumnsSheet preview={preview} onClose={() => setSheet(null)} onSave={choose} />}
      {sheet === 'places' && <PlacesSheet preview={preview} onClose={() => setSheet(null)} onSave={(draft) => choose({ places: withDraft(choices.places, draft) })} />}
      {sheet === 'days' && <DaysSheet preview={preview} currency={currency} onClose={() => setSheet(null)} onSave={(draft) => choose({ days: withDraft(choices.days, draft) })} />}
    </>
  );
  const different = <Button kind="text" onClick={onStartOver} disabled={waiting}>Choose a different file</Button>;

  if (missing.length) {
    const what = missing.map((f) => (f === 'date' ? 'the date' : 'the sales amount')).join(' or ');
    return (
      <div className="mt-7 pb-16">
        <h2 className="text-lead">We couldn’t find {what}</h2>
        <p className="mt-2 text-ink-2">Show us which columns to use. We need one for the date and one for the sales.</p>
        <Button wide className="mt-5" disabled={waiting} onClick={() => setSheet('columns')}>{waiting ? 'Checking…' : 'Pick the columns'}</Button>
        <div className="mt-3">{different}</div>
        {sheets}
      </div>
    );
  }

  const nothing = !stops.new && !visits;
  const next = !nothing ? null : openPlaces ? 'places' : openDays ? 'days' : null;
  const span = preview.from && preview.to && (preview.from === preview.to ? longDay(preview.from) : `${longDay(preview.from)} to ${longDay(preview.to)}`);
  const list = (kind: ImportProblem['kind']) => <Problems preview={preview} kind={kind} />;
  const items = (status: ImportPreview['items'][number]['status'], count: number) => <Items preview={preview} status={status} count={count} today={today} currency={currency} />;

  function add() {
    if (preview.date_order_ambiguous) {
      setOrderError('Pick one so the days are right.');
      requestAnimationFrame(() => document.querySelector<HTMLElement>('#date-order input')?.focus());
      return;
    }
    onCommit();
  }

  return (
    <>
      <div className="flex-1 pb-10" aria-busy={waiting}>
        <p role="status" className="mt-7">
          <span className="num block text-hero leading-none font-bold">{formatCount(next === null || !stops.needs_location ? stops.new : stops.needs_location)}</span>
          <span className="mt-2 block text-lead">{next !== null && stops.needs_location ? `${stops.needs_location === 1 ? 'day needs' : 'days need'} a location` : stops.new === 1 ? 'new stop' : 'new stops'}</span>
          {span && <span className="block text-ink-2">{IMPORT_SOURCES[preview.format]}, {span}</span>}
          {!span && <span className="block text-ink-2">{IMPORT_SOURCES[preview.format]}, {n(preview.rows.total, 'row')}</span>}
          {nothing && next === null && <span className="mt-2 block">{stops.already_logged ? 'Everything in this file is already logged.' : 'There is nothing to add from this file. The reasons are below.'}</span>}
        </p>

        <div className="mt-7 space-y-7">
          {askOrder && (
            <div id="date-order">
              <Chips legend={example ? `Is ${example.text} in your file ${dayMonth(example.mdy)} or ${dayMonth(example.dmy)}?` : 'In your file, what does 3/4 mean?'}
                options={[{ value: 'mdy' as const, label: example ? dayMonth(example.mdy) : 'March 4' }, { value: 'dmy' as const, label: example ? dayMonth(example.dmy) : 'April 3' }]}
                value={choices.date_order ?? null} error={orderError} onChange={(date_order) => choose({ date_order, days: undefined })} />
            </div>
          )}
          {trucks && <Chips legend="Which truck are these sales from?" options={trucks} value={choices.truck_id ?? null} onChange={(truck_id) => choose({ truck_id })} />}

          <div className="divide-y divide-line border-y border-line">
            {places.length > 0 && <Task title="Places in your file" todo={openPlaces > 0} disabled={waiting} onOpen={() => setSheet('places')}
              text={openPlaces ? `${n(openPlaces, 'name')} still to match with your locations` : `${n(places.length, 'name')} set`} />}
            {days.length > 0 && <Task title="Where you were each day" todo={openDays > 0} disabled={waiting} onOpen={() => setSheet('days')}
              text={openDays ? `${formatCount(openDays)} of ${n(days.length, 'day')} still to set` : `All ${n(days.length, 'day')} set`} />}
            <Task title="Columns we’re using" disabled={waiting} onOpen={() => setSheet('columns')}
              text={(['date', 'amount', 'location'] as const).map((f) => `${IMPORT_COLUMNS[f]}: ${columns[f] ?? 'none'}`).join(', ')} />
          </div>

          <section aria-labelledby="found">
            <h2 id="found" className="mb-3 text-lead">What we found</h2>
            <ul className="divide-y divide-line border-y border-line">
              <Count label="New stops" count={stops.new}>{items('new', stops.new)}</Count>
              <Count label="Already logged" count={stops.already_logged}>{items('already_logged', stops.already_logged)}</Count>
              <Count label="Logged with different numbers" note="We leave these the way you logged them." count={stops.different}>{items('different', stops.different)}</Count>
              {stops.needs_location > 0 && <Count label="Days with no location yet" count={stops.needs_location} />}
              {stops.left_out > 0 && <Count label="Days you’re leaving out" count={stops.left_out} />}
              <Count label="Rows we couldn’t read" count={preview.rows.bad}>{list('bad')}</Count>
              <Count label="Rows skipped on purpose" count={preview.rows.skipped}>{list('skipped')}</Count>
            </ul>
          </section>

          {cards.available && cards.visits > 0 && (
            <section aria-labelledby="cards">
              <h2 id="cards" className="text-lead">Card visits</h2>
              <label className="flex min-h-12 items-start gap-3 py-3">
                <input type="checkbox" className="mt-0.5 size-6 shrink-0 accent-ink" checked={choices.save_cards ?? false} disabled={waiting}
                  onChange={(e) => onChoose({ ...choices, save_cards: e.target.checked || undefined }, true)} aria-describedby="cards-about" />
                <span className="font-bold">Keep {cards.new_visits ? n(cards.new_visits, 'card visit') : 'card visits'} too (optional)</span>
              </label>
              <div id="cards-about" className="space-y-2 text-ink-2">
                <p>Used to work out how many regulars you have and how often they come back.</p>
                <p>For each card sale we keep the date and time, the amount, and a scrambled code made from the card type and last 4 digits. We don’t keep names, phones, emails or card numbers.</p>
                <p>It’s rough: two people can share a code. You can delete these any time in Settings.</p>
                {cards.new_visits < cards.visits && <p>{cards.new_visits ? `${n(cards.visits - cards.new_visits, 'other')} from this file ${cards.visits - cards.new_visits === 1 ? 'is' : 'are'} already kept.` : 'All the card visits in this file are already kept.'}</p>}
              </div>
            </section>
          )}
          {different}
        </div>
      </div>

      <div data-dock className="sticky bottom-0 z-10 -mx-5 border-t border-line bg-paper px-5 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))]">
        {next !== null ? <Button wide disabled={waiting || blocked} onClick={() => setSheet(next)}>{waiting ? 'Checking…' : next === 'places' ? 'Match the places' : 'Say where you were'}</Button>
          : nothing ? <Button wide disabled={waiting} onClick={onStartOver}>Choose another file</Button>
          : (
            <Button wide disabled={waiting || blocked} onClick={add}>
              {busy === 'commit' ? 'Adding…' : waiting ? 'Checking…' : stops.new ? `Add ${n(stops.new, 'stop')}` : `Keep ${n(visits, 'card visit')}`}
            </Button>
          )}
        {offline && <p className="mt-2 text-center text-small font-bold">You’re offline. Nothing can be added right now.</p>}
        {!offline && !nothing && (stops.needs_location > 0 || visits > 0 && stops.new > 0) && (
          <p className="mt-2 text-center text-small text-ink-2">
            {visits > 0 && stops.new > 0 && <span className="block">Also keeps {n(visits, 'card visit')}.</span>}
            {stops.needs_location > 0 && <span className="block">{n(stops.needs_location, 'day')} with no location will be left behind.</span>}
          </p>
        )}
      </div>
      {sheets}
    </>
  );
}

/** The answers so far with a sheet's on top. An answer set back to blank is dropped. */
const withDraft = (before: Record<string, string> | undefined, draft: Map<string, string>) =>
  Object.fromEntries([...new Map([...Object.entries(before ?? {}), ...draft])].filter(([, value]) => value));
const dayMonth = (date: string) => formatDate(date, { month: 'long', day: 'numeric' });

/** Opens a sheet. When it still needs an answer it says so in bold with a mark, not by color. */
function Task({ title, text, todo = false, disabled, onOpen }: { title: string; text: string; todo?: boolean; disabled: boolean; onOpen: () => void }) {
  return (
    <button type="button" disabled={disabled} onClick={onOpen} className="flex min-h-18 w-full items-center justify-between gap-4 py-3 text-left active:bg-wash">
      <span className="min-w-0">
        <span className="block font-bold">{title}</span>
        <span className={`flex gap-2 text-small ${todo ? 'font-bold' : 'text-ink-2'}`}>{todo && <CircleAlert aria-hidden size={20} strokeWidth={stroke} className="mt-px shrink-0" />}<span className="min-w-0 wrap-anywhere">{text}</span></span>
      </span>
      <ChevronRight aria-hidden strokeWidth={stroke} className="shrink-0" />
    </button>
  );
}

/** A number, and behind it what it is made of. */
function Count({ label, note, count, children }: { label: string; note?: string; count: number; children?: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const line = <><span className="min-w-0 flex-1">{label}{note && count > 0 && <span className="block text-small text-ink-2">{note}</span>}</span><span className="num text-lead font-bold">{formatCount(count)}</span></>;
  const row = 'flex min-h-14 w-full items-center gap-3 py-2 text-left';
  if (!count || !children) return <li className={`${row} pr-9`}>{line}</li>;
  return (
    <li>
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className={`${row} active:bg-wash`}>{line}<ChevronDown aria-hidden strokeWidth={stroke} className={`shrink-0 transition-transform duration-200 ${open ? 'rotate-180' : ''}`} /></button>
      {open && <div className="rise pb-4">{children}</div>}
    </li>
  );
}

const SHOWN = 20;

function Items({ preview, status, count, today, currency }: { preview: ImportPreview; status: ImportPreview['items'][number]['status']; count: number; today: string; currency: string }) {
  const { locations, stops } = useRegulars();
  const [shown, setShown] = useState(SHOWN);
  const items = preview.items.filter((i) => i.status === status);
  return (
    <>
      <ul className="divide-y divide-line border-t border-line text-small">
        {items.slice(0, shown).map((item, i) => {
          const mine = status === 'different' && stops.find((s) => s.location_id === item.location_id && s.date === item.date);
          return (
            <li key={i} className="flex items-start justify-between gap-4 py-3">
              <span className="min-w-0"><span className="block font-bold wrap-break-word">{locations.find((l) => l.id === item.location_id)?.name ?? 'Unknown location'}</span>
                <span className="block text-ink-2">{relativeDate(item.date, today)}{item.start_time && `, ${formatTime(item.start_time)}`}</span></span>
              <span className="num shrink-0 text-right tracking-normal">
                {item.sales_cents === null ? 'No sales' : <span className="block font-bold">{formatMoney(item.sales_cents, currency)}</span>}
                {mine ? <span className="block text-ink-2">You logged {formatMoney(mine.gross_sales_cents ?? 0, currency)}</span> : item.orders !== null && <span className="block text-ink-2">{n(item.orders, 'order')}</span>}
              </span>
            </li>
          );
        })}
      </ul>
      {items.length > shown ? <Button kind="text" onClick={() => setShown(shown + 50)}>Show more</Button>
        : count > items.length && <p className="pt-3 text-small text-ink-2">{items.length ? `The newest ${formatCount(items.length)} are shown.` : 'These are older than the stops we can show here.'}</p>}
    </>
  );
}

function Problems({ preview, kind }: { preview: ImportPreview; kind: ImportProblem['kind'] }) {
  return (
    <ul className="divide-y divide-line border-t border-line text-small">
      {preview.problem_counts.filter((p) => p.kind === kind).map(({ reason, count }) => {
        const rows = preview.problems.filter((p) => p.kind === kind && p.reason === reason).map((p) => p.row);
        const more = count - rows.length;
        return (
          <li key={reason} className="py-3">
            <span className="block font-bold">{reason}</span>
            <span className="num block tracking-normal text-ink-2">
              {rows.length ? `${count === 1 ? 'Row' : 'Rows'} ${rows.join(', ')}${more > 0 ? ` and ${formatCount(more)} more` : ''}` : n(count, 'row')}
            </span>
          </li>
        );
      })}
    </ul>
  );
}
