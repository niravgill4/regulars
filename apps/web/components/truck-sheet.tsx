'use client';
import { Plus } from 'lucide-react';
import { useState } from 'react';
import type { Truck, Vendor } from '@regulars/contracts';
import { stroke } from '@regulars/design';
import { Sheet, SheetBody, SheetFooter } from './sheet';
import { useStore } from './store-provider';
import { useToast } from './toast';
import { CurrencyField, TimezoneField } from './truck-fields';
import { Button, Field } from './ui';

type Line = { id: string; isNew: boolean; name: string; limit: string };
const lineOf = (t: Truck): Line => ({ id: t.id, isNew: false, name: t.name, limit: t.capacity_per_hour === null ? '' : String(t.capacity_per_hour) });
/** Whole orders an hour. Empty means not known. */
const readLimit = (text: string) => { const s = text.trim(); if (!s) return null; const n = Number(s); return Number.isInteger(n) && n > 0 && n <= 10_000 ? n : undefined; };

/** Name, timezone, currency, and how much each truck can serve. Only what changed is sent. */
export function TruckSheet({ vendor, trucks, onClose }: { vendor: Vendor; trucks: Truck[]; onClose: () => void }) {
  const store = useStore();
  const toast = useToast();
  const [lines, setLines] = useState(() => trucks.map(lineOf));
  const [timezone, setTimezone] = useState(vendor.timezone);
  const [currency, setCurrency] = useState(vendor.currency);
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const before = trucks.map(lineOf);
  const changedLines = lines.filter((l) => { const old = before.find((b) => b.id === l.id); return old ? old.name !== l.name.trim() || old.limit !== l.limit.trim() : l.name.trim() !== '' || l.limit.trim() !== ''; });
  const dirty = changedLines.length > 0 || timezone !== vendor.timezone || currency !== vendor.currency;
  const nameError = (l: Line) => (changedLines.includes(l) && !l.name.trim() ? 'Enter a name.' : undefined);
  const limitError = (l: Line) => (readLimit(l.limit) === undefined ? 'Enter a whole number, or leave it empty.' : undefined);
  const put = (id: string, part: Partial<Line>) => setLines(lines.map((l) => (l.id === id ? { ...l, ...part } : l)));

  async function save() {
    setTried(true);
    if (!store || busy || lines.some((l) => nameError(l) || limitError(l))) return;
    setBusy(true);
    for (const l of changedLines) await store.saveTruck(l.id, l.isNew, { name: l.name.trim(), capacity_per_hour: readLimit(l.limit) ?? null });
    if (timezone !== vendor.timezone || currency !== vendor.currency) await store.saveVendor({ timezone, currency });
    if (dirty) toast({ text: 'Truck details saved.' });
    onClose();
  }

  return (
    <Sheet title={trucks.length > 1 ? 'Your trucks' : 'Your truck'} dirty={dirty} onClose={onClose}>
      <SheetBody>
        {lines.map((l, i) => (
          <fieldset key={l.id} className="space-y-4">
            <legend className="sr-only">{l.name || `Truck ${i + 1}`}</legend>
            <Field label={i ? `Truck ${i + 1}` : 'Truck name'} error={tried ? nameError(l) : undefined}>{(p) => <input {...p} className="field" value={l.name} maxLength={120} autoComplete="off" autoFocus={l.isNew} onChange={(e) => put(l.id, { name: e.target.value })} />}</Field>
            <Field label="Most orders it can serve in an hour (optional)" hint="Keeps forecasts from selling more than the truck can make." error={tried ? limitError(l) : undefined}>{(p) => <input {...p} className="field" inputMode="numeric" value={l.limit} autoComplete="off" onChange={(e) => put(l.id, { limit: e.target.value })} />}</Field>
          </fieldset>
        ))}
        {lines.length < 3 && lines.every((l) => l.name.trim()) && <Button kind="text" onClick={() => setLines([...lines, { id: crypto.randomUUID(), isNew: true, name: '', limit: '' }])}><Plus aria-hidden size={20} strokeWidth={stroke} />Add another truck</Button>}
        <TimezoneField value={timezone} onChange={setTimezone} />
        <CurrencyField value={currency} onChange={setCurrency} hint={currency === vendor.currency ? undefined : `Sales you’ve logged keep their numbers. They are not converted from ${vendor.currency}.`} />
      </SheetBody>
      <SheetFooter><Button wide disabled={busy} onClick={() => void save()}>Save</Button></SheetFooter>
    </Sheet>
  );
}
