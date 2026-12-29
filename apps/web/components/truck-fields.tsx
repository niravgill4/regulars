'use client';
import { useMemo } from 'react';
import { Field } from './ui';

type Props = { value: string; onChange: (value: string) => void; hint?: string };
/** Where the truck works. Setup and Settings ask for it the same way. */
export function TimezoneField({ value, onChange, hint }: Props) {
  const zones = useMemo(() => [...new Set([value, Intl.DateTimeFormat().resolvedOptions().timeZone, ...Intl.supportedValuesOf('timeZone')])].sort(), [value]);
  return <Field label="Timezone" hint={hint}>{(p) => <select {...p} className="field" value={value} onChange={(e) => onChange(e.target.value)}>{zones.map((z) => <option key={z} value={z}>{z.replaceAll('_', ' ')}</option>)}</select>}</Field>;
}
export function CurrencyField({ value, onChange, hint }: Props) {
  const money = useMemo(() => new Intl.DisplayNames(undefined, { type: 'currency' }), []);
  return <Field label="Currency" hint={hint}>{(p) => <select {...p} className="field" value={value} onChange={(e) => onChange(e.target.value)}>{Intl.supportedValuesOf('currency').map((c) => <option key={c} value={c}>{c}, {money.of(c)}</option>)}</select>}</Field>;
}
