'use client';
import { Plus } from 'lucide-react';
import { useRef, useState } from 'react';
import type { ImportField, ImportKind, ImportPreview } from '@regulars/contracts';
import { stroke } from '@regulars/design';
import { formatDate, formatTime } from '@/lib/dates';
import type { Choices } from '@/lib/import-send';
import { formatCount, formatMoney } from '@/lib/money';
import { recentLocations } from '@/lib/summary';
import { IMPORT_COLUMNS, plural } from '@/lib/words';
import { LocationSheet } from './location-sheet';
import { Sheet, SheetBody, SheetFooter } from './sheet';
import { useRegulars } from './store-provider';
import { Button, Chips, Field } from './ui';

const SALE: ImportField[] = ['date', 'time', 'amount', 'order_id', 'location', 'card_digits', 'card_brand'];
const STOP: ImportField[] = ['date', 'time', 'end_time', 'amount', 'orders', 'location'];
const STOP_MORE: ImportField[] = ['sold_out_at', 'cancelled', 'cancel_reason', 'event_flag', 'event_note', 'notes', 'temp_c', 'precip_mm', 'wind_kph', 'condition'];
const REQUIRED: ImportField[] = ['date', 'amount'];

/** Which column holds what. Each choice shows a value from the file, so the owner need not know the headings. */
export function ColumnsSheet({ preview, onClose, onSave }: { preview: ImportPreview; onClose: () => void; onSave: (patch: Partial<Choices>) => void }) {
  const [kind, setKind] = useState<ImportKind>(preview.kind);
  const [columns, setColumns] = useState<Partial<Record<ImportField, string>>>(preview.columns);
  const [more, setMore] = useState(STOP_MORE.some((f) => preview.columns[f]));
  const [dirty, setDirty] = useState(false);
  const [asked, setAsked] = useState(false);
  const form = useRef<HTMLFormElement>(null);
  const headers = [...new Set(preview.headers)].filter((h) => h && h.length <= 200);
  const seen = (header: string) => preview.sample.map((row) => row[header]).filter(Boolean) as string[];
  const short = (text: string) => (text.length > 24 ? `${text.slice(0, 23)}…` : text);

  function save() {
    setAsked(true);
    if (REQUIRED.some((f) => !columns[f])) {
      requestAnimationFrame(() => form.current?.querySelector<HTMLElement>('[aria-invalid=true]')?.focus());
      return;
    }
    if (!dirty) return onClose();
    const fields = kind === 'stops' ? [...STOP, ...STOP_MORE] : SALE;
    onSave({
      kind,
      // The log layout knows more headings than a plain file does, such as "Sold out at".
      ...(kind === preview.kind ? {} : { format: kind === 'stops' ? 'stops' as const : undefined }),
      // Fields not on this list keep our guess. Fields the owner emptied are sent as "no column".
      columns: Object.fromEntries(fields.filter((f) => columns[f] || kind === preview.kind).map((f) => [f, columns[f] ?? null])),
      // A different date column means different days, so the answers about them no longer hold.
      ...(columns.date === preview.columns.date ? {} : { date_order: undefined, days: undefined }),
      ...(columns.location === preview.columns.location ? {} : { places: undefined }),
    });
  }

  const picker = (field: ImportField) => {
    const picked = columns[field];
    const examples = picked ? [...new Set(seen(picked))].slice(0, 2) : [];
    const label = kind === 'stops' && field === 'time' ? 'Start time' : IMPORT_COLUMNS[field];
    return (
      <Field key={field} label={REQUIRED.includes(field) ? label : `${label} (optional)`}
        hint={<span className="wrap-anywhere">{examples.length ? `In your file: ${examples.map(short).join(', ')}` : picked ? 'Empty in the first rows.' : HINTS[field]}</span>}
        error={asked && REQUIRED.includes(field) && !picked ? 'Pick a column.' : undefined}>
        {(p) => (
          <select {...p} className="field text-ellipsis" value={picked ?? ''} onChange={(e) => { setDirty(true); setColumns({ ...columns, [field]: e.target.value || undefined }); }}>
            <option value="">{REQUIRED.includes(field) ? 'Pick a column' : 'No column'}</option>
            {headers.map((h) => <option key={h} value={h}>{h}{seen(h)[0] && ` (${short(seen(h)[0]!)})`}</option>)}
          </select>
        )}
      </Field>
    );
  };

  return (
    <Sheet title="Columns" dirty={dirty} onClose={onClose}>
      <form ref={form} noValidate className="contents" onSubmit={(e) => { e.preventDefault(); save(); }}>
        <SheetBody>
          <Chips legend="What is one row in your file?" value={kind} onChange={(next) => { setKind(next); setDirty(true); }}
            options={[{ value: 'transactions' as const, label: 'One sale or item' }, { value: 'stops' as const, label: 'One whole stop' }]} />
          {(kind === 'stops' ? STOP : SALE).map(picker)}
          {kind === 'stops' && (more ? STOP_MORE.map(picker) : <Button kind="text" onClick={() => setMore(true)}>Show more columns</Button>)}
        </SheetBody>
        <SheetFooter><Button type="submit" wide>Use these columns</Button></SheetFooter>
      </form>
    </Sheet>
  );
}
const HINTS: Partial<Record<ImportField, string>> = {
  amount: 'Best before tips and tax, if your file has that.',
  order_id: 'Without it, each row counts as one order.',
  location: 'Pick “No column” if it always says the same place.',
  card_digits: 'Only needed if you want to keep card visits.',
};

function WhereSelect({ value, empty = 'Pick one', byDay = false, label, id, onChange }: { value: string; empty?: string; byDay?: boolean; label: string; id?: string; onChange: (value: string) => void }) {
  const { locations, stops } = useRegulars();
  const choices = recentLocations(locations, stops);
  const picked = locations.find((l) => l.id === value);
  return (
    <select id={id} aria-label={label} className="field text-ellipsis" value={value} onChange={(e) => onChange(e.target.value)}>
      <option value="">{empty}</option>
      {[...choices, ...(picked && !picked.active ? [picked] : [])].map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
      {byDay && <option value="by_day">It changes by day</option>}
      <option value="skip">Leave it out</option>
    </select>
  );
}

/** Each name in the file's location column, matched with one of the owner's locations. */
export function PlacesSheet({ preview, onClose, onSave }: { preview: ImportPreview; onClose: () => void; onSave: (draft: Map<string, string>) => void }) {
  const [draft, setDraft] = useState(() => new Map(preview.places.map((p) => [p.tag, p.choice ?? ''])));
  const [dirty, setDirty] = useState(false);
  const [adding, setAdding] = useState<string | null>(null);
  const set = (tag: string, value: string) => { setDirty(true); setDraft((d) => new Map(d).set(tag, value)); };
  if (adding !== null) return <LocationSheet suggestedName={adding} onSaved={(id) => set(adding, id)} onClose={() => setAdding(null)} />;
  return (
    <Sheet title="Places in your file" dirty={dirty} onClose={onClose}>
      <SheetBody>
        <p>Tell us which of your locations each name means. If the name never changes, or it’s the name of the register, pick “It changes by day”.</p>
        <ul className="divide-y divide-line border-y border-line">
          {preview.places.map(({ tag, rows }) => (
            <li key={tag} className="space-y-2 py-4">
              <p><span className="block font-bold wrap-anywhere">{tag}</span><span className="block text-small text-ink-2">{formatCount(rows)} {rows === 1 ? 'row' : 'rows'}</span></p>
              <WhereSelect label={`What ${tag} means`} byDay value={draft.get(tag) ?? ''} onChange={(value) => set(tag, value)} />
              {!draft.get(tag) && <Button kind="text" className="text-left" onClick={() => setAdding(tag)}><Plus aria-hidden size={20} strokeWidth={stroke} />Add it as a new location</Button>}
            </li>
          ))}
        </ul>
      </SheetBody>
      <SheetFooter><Button wide onClick={() => (dirty ? onSave(draft) : onClose())}>Use these places</Button></SheetFooter>
    </Sheet>
  );
}

const PAGE = 40;
const weekday = (date: string) => (new Date(`${date}T00:00Z`).getUTCDay() + 6) % 7;

/** Where the truck was on each day. Whole weekdays first, then the days that differ. */
export function DaysSheet({ preview, currency, onClose, onSave }: { preview: ImportPreview; currency: string; onClose: () => void; onSave: (draft: Map<string, string>) => void }) {
  const { locations } = useRegulars();
  const [draft, setDraft] = useState(() => new Map(preview.days.map((d) => [d.date, d.choice ?? ''])));
  const [dirty, setDirty] = useState(false);
  const [adding, setAdding] = useState(false);
  const [month, setMonth] = useState('');
  const [shown, setShown] = useState(PAGE);
  const put = (dates: string[], value: string) => { setDirty(true); setDraft((d) => { const next = new Map(d); for (const date of dates) next.set(date, value); return next; }); };
  if (adding) return <LocationSheet onClose={() => setAdding(false)} />;

  const name = (id: string | null) => locations.find((l) => l.id === id)?.name;
  const months = [...new Set(preview.days.map((d) => d.date.slice(0, 7)))];
  const days = preview.days.filter((d) => d.date.startsWith(month));
  const guessed = days.filter((d) => !draft.get(d.date) && name(d.suggested_location_id));
  const left = [...draft.values()].filter((v) => !v).length;
  const total = preview.days.length;
  const monthName = (m: string) => formatDate(`${m}-01`, { month: 'long', year: 'numeric' });
  const weekdays = [0, 1, 2, 3, 4, 5, 6].map((w) => days.filter((d) => weekday(d.date) === w)).filter((group) => group.length);

  return (
    <Sheet title="Where were you each day?" dirty={dirty} onClose={onClose}>
      <SheetBody>
        <p>Your file doesn’t say where the truck was. Set whole weekdays first, then change any single day that was different.</p>
        {months.length > 1 && (
          <Field label="Which days">
            {(p) => (
              <select {...p} className="field" value={month} onChange={(e) => { setMonth(e.target.value); setShown(PAGE); }}>
                <option value="">All {formatCount(total)} days</option>
                {months.map((m) => <option key={m} value={m}>{monthName(m)}, {plural(preview.days.filter((d) => d.date.startsWith(m)).length, 'day')}</option>)}
              </select>
            )}
          </Field>
        )}
        {guessed.length > 0 && (
          <div>
            <p>{locations.filter((l) => l.active).length === 1 ? `You have one location, so our guess is ${name(guessed[0]!.suggested_location_id)}.` : 'We can guess from the weekdays you’ve logged before. Our guesses are below. Check them before you use them.'}</p>
            <Button kind="quiet" className="mt-3" onClick={() => { setDirty(true); setDraft((d) => { const next = new Map(d); for (const g of guessed) next.set(g.date, g.suggested_location_id!); return next; }); }}>
              Use our guess for {plural(guessed.length, 'day')}
            </Button>
          </div>
        )}

        <section aria-labelledby="weekdays">
          <h3 id="weekdays" className="text-lead">By weekday{month && `, ${monthName(month)}`}</h3>
          <ul className="mt-2 divide-y divide-line border-y border-line">
            {weekdays.map((group) => {
              const day = formatDate(group[0]!.date, { weekday: 'long' });
              const values = new Set(group.map((d) => draft.get(d.date) ?? ''));
              const todo = group.filter((d) => !draft.get(d.date)).length;
              const guess = todo > 0 && name(group.find((d) => !draft.get(d.date))!.suggested_location_id);
              return (
                <li key={day} className="grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)] items-center gap-3 py-3">
                  <p><span className="block font-bold">{day}</span><span className="block text-small text-ink-2">{plural(group.length, 'day')}{todo > 0 && todo < group.length && `, ${todo} to do`}</span></p>
                  <WhereSelect label={`Every ${day}`} value={values.size === 1 ? [...values][0]! : ''} empty={values.size > 1 ? 'Mixed' : 'Pick one'} onChange={(value) => { if (value) put(group.map((d) => d.date), value); }} />
                  {guess && <p className="col-span-2 text-small text-ink-2 wrap-break-word">Our guess: {guess}</p>}
                </li>
              );
            })}
          </ul>
          <Button kind="text" className="mt-2" onClick={() => setAdding(true)}><Plus aria-hidden size={20} strokeWidth={stroke} />Add a location</Button>
        </section>

        <section aria-labelledby="single">
          <h3 id="single" className="text-lead">Day by day{month && `, ${monthName(month)}`}</h3>
          <ul className="mt-2 divide-y divide-line border-y border-line">
            {days.slice(0, shown).map((d) => {
              const date = formatDate(d.date, { weekday: 'short', month: 'short', day: 'numeric' });
              return (
                <li key={d.date} className="grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)] items-center gap-3 py-3">
                  <p><span className="block font-bold">{date}</span>
                    {preview.kind === 'transactions' && <span className="num block text-small tracking-normal text-ink-2">{formatMoney(d.sales_cents, currency)}{d.first_time && <span className="block">from {formatTime(d.first_time)}</span>}</span>}</p>
                  <WhereSelect label={`${date}, ${d.date.slice(0, 4)}`} value={draft.get(d.date) ?? ''} onChange={(value) => put([d.date], value)} />
                </li>
              );
            })}
          </ul>
          {days.length > shown && <Button kind="quiet" wide className="mt-4" onClick={() => setShown(shown + PAGE)}>Show more days</Button>}
        </section>
      </SheetBody>
      <SheetFooter>
        <Button wide onClick={() => (dirty ? onSave(draft) : onClose())}>Use these locations</Button>
        <p role="status" className="mt-2 text-center text-small text-ink-2">{left ? `${formatCount(left)} of ${plural(total, 'day')} still to set` : 'Every day is set'}</p>
      </SheetFooter>
    </Sheet>
  );
}
