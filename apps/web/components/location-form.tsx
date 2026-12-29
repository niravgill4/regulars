'use client';
import { LocateFixed, Search } from 'lucide-react';
import { useState } from 'react';
import type { Location } from '@regulars/contracts';
import { stroke } from '@regulars/design';
import { findAddress, roughly, type Place } from '@/lib/geocode';
import { LOCATION_TYPES } from '@/lib/words';
import { useStore } from './store-provider';
import { Button, Chips, Field, FieldError } from './ui';

const TYPES = Object.entries(LOCATION_TYPES).map(([value, label]) => ({ value: value as Location['type'], label }));

/** Add or edit a location. The caller lays out the fields and the save button, so it works in a sheet and in setup. */
export function useLocationForm({ location, suggestedName = '', onSaved }: { location?: Location; suggestedName?: string; onSaved: (id: string) => void }) {
  const store = useStore();
  const [name, setName] = useState(location?.name ?? suggestedName);
  const [type, setType] = useState<Location['type'] | null>(location?.type ?? null);
  const [start, setStart] = useState(location?.typical_start ?? '');
  const [end, setEnd] = useState(location?.typical_end ?? '');
  const [address, setAddress] = useState(location?.address ?? '');
  const [areaOnly, setAreaOnly] = useState(location?.area_only ?? false);
  const [spot, setSpot] = useState(location?.lat != null && location.lng != null ? { lat: location.lat, lng: location.lng } : null);
  const [places, setPlaces] = useState<Place[]>([]);
  const [looking, setLooking] = useState<'address' | 'here' | null>(null);
  const [lookupError, setLookupError] = useState('');
  const [errors, setErrors] = useState<{ name?: string; type?: string }>({});
  const [touched, setTouched] = useState(false);
  const touch = <A extends unknown[]>(fn: (...args: A) => void) => (...args: A) => { setTouched(true); fn(...args); };

  async function lookUp() {
    setLookupError(''); setPlaces([]); setLooking('address');
    const found = await findAddress(address);
    setLooking(null);
    if (!found) setLookupError('Couldn’t reach the map. Check your connection and try again, or save without it.');
    else if (!found.length) setLookupError('No match. Try adding the city.');
    else setPlaces(found);
  }
  function useHere() {
    setLookupError(''); setPlaces([]); setLooking('here');
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => { setLooking(null); setTouched(true); setSpot({ lat: coords.latitude, lng: coords.longitude }); },
      (error) => {
        setLooking(null);
        setLookupError(error.code === error.PERMISSION_DENIED ? 'Your browser blocked the location. Allow it in the browser’s settings, or type an address.' : 'Couldn’t find where you are. Type an address instead.');
      },
      { timeout: 10_000 },
    );
  }

  async function save() {
    const next = { ...(name.trim() ? {} : { name: 'Give this location a name.' }), ...(type ? {} : { type: 'Pick the closest type.' }) };
    setErrors(next);
    if (Object.keys(next).length || !store) return;
    const at = spot && (areaOnly ? { lat: roughly(spot.lat), lng: roughly(spot.lng) } : spot);
    onSaved(await store.saveLocation(location?.id ?? null, {
      name: name.trim(), type: type!, address: address.trim() || null, area_only: areaOnly,
      lat: at?.lat ?? null, lng: at?.lng ?? null, typical_start: start || null, typical_end: end || null,
    }));
  }

  const fields = (
    <>
      <Field label="Name" error={errors.name} hint="What you call it, like Riverside Brewery.">
        {(p) => <input {...p} className="field" value={name} onChange={(e) => touch(setName)(e.target.value)} maxLength={120} autoComplete="off" />}
      </Field>
      <Chips legend="What kind of place is it?" options={TYPES} value={type} onChange={touch(setType)} error={errors.type} />
      <fieldset>
        <legend className="mb-2 font-bold">Usual hours (optional)</legend>
        <div className="grid grid-cols-[repeat(auto-fit,minmax(9.25rem,1fr))] gap-3">
          <label className="text-small text-ink-2">Start<input type="time" className="field mt-1" value={start} onChange={(e) => touch(setStart)(e.target.value)} /></label>
          <label className="text-small text-ink-2">End<input type="time" className="field mt-1" value={end} onChange={(e) => touch(setEnd)(e.target.value)} /></label>
        </div>
      </fieldset>
      <div className="space-y-3">
        <Field label={areaOnly ? 'Neighborhood or area (optional)' : 'Address (optional)'} hint="Puts it on the map and fills in the weather. Finding an address sends it to OpenStreetMap.">
          {(p) => <input {...p} className="field" value={address} maxLength={300} autoComplete="off"
            onChange={(e) => { touch(setAddress)(e.target.value); setSpot(null); setPlaces([]); setLookupError(''); }} />}
        </Field>
        <div className="flex flex-wrap gap-3">
          <Button kind="quiet" onClick={lookUp} disabled={!address.trim() || looking !== null}><Search aria-hidden size={20} strokeWidth={stroke} />{looking === 'address' ? 'Finding…' : 'Find it'}</Button>
          <Button kind="quiet" onClick={useHere} disabled={looking !== null}><LocateFixed aria-hidden size={20} strokeWidth={stroke} />{looking === 'here' ? 'Finding you…' : 'Use where I am now'}</Button>
        </div>
        {lookupError && <FieldError>{lookupError}</FieldError>}
        {places.length > 0 && (
          <div>
            <p className="font-bold">Which one?</p>
            <ul className="divide-y divide-line">
              {places.map((place) => (
                <li key={`${place.lat},${place.lng}`}>
                  <button type="button" className="min-h-12 w-full py-3 text-left hover:bg-wash"
                    onClick={() => { setSpot({ lat: place.lat, lng: place.lng }); if (!areaOnly) setAddress(place.label); setPlaces([]); }}>{place.label}</button>
                </li>
              ))}
            </ul>
            <p className="text-label text-ink-2">Addresses © OpenStreetMap contributors</p>
          </div>
        )}
        {spot && <p role="status" className="text-small">Spot found. It’s on your map, and weather will fill in for stops here.</p>}
        <label className="flex min-h-12 items-start gap-3 py-2">
          <input type="checkbox" className="mt-0.5 size-5 shrink-0 accent-ink" checked={areaOnly} onChange={(e) => touch(setAreaOnly)(e.target.checked)} />
          <span>Keep a general area only<span className="block text-small text-ink-2">For a home or private address. We save a point within about a kilometer.</span></span>
        </label>
      </div>
    </>
  );
  return { fields, save, touched };
}
