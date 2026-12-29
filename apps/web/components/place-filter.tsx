import type { Location } from '@regulars/contracts';
import { useWide } from '@/lib/use-wide';
import { Segments } from './ui';

export const ALL = 'all';
/** One location or all of them. Buttons while there are few and room for them, a list otherwise. */
export function PlaceFilter({ all, locations, value, onChange }: { all: string; locations: Location[]; value: string; onChange: (id: string) => void }) {
  const wide = useWide();
  const options = [{ value: ALL, label: all }, ...locations.map((l) => ({ value: l.id, label: l.name }))];
  return wide && options.length <= 5 && options.reduce((n, o) => n + o.label.length, 0) < 110
    ? <Segments label="Location" options={options} value={value} onChange={onChange} />
    : <select aria-label="Location" className="field md:w-60!" value={value} onChange={(e) => onChange(e.target.value)}>{options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</select>;
}
