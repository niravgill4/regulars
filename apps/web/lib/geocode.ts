// Finds a typed address on the map. Called only when the owner presses the button, never while typing,
// as OpenStreetMap's usage policy asks: https://operations.osmfoundation.org/policies/nominatim/
export type Place = { label: string; lat: number; lng: number };

export async function findAddress(text: string): Promise<Place[] | null> {
  try {
    const url = `https://nominatim.openstreetmap.org/search?${new URLSearchParams({ q: text, format: 'jsonv2', limit: '5' })}`;
    const response = await fetch(url, { signal: AbortSignal.timeout(10_000) });
    if (!response.ok) return null;
    const rows = (await response.json()) as { display_name: string; lat: string; lon: string }[];
    return rows.map((r) => ({ label: r.display_name.slice(0, 300), lat: Number(r.lat), lng: Number(r.lon) }));
  } catch {
    return null;
  }
}

/** About a kilometre, for owners who would rather not store an exact spot. */
const roughly = (n: number) => Math.round(n * 100) / 100;

/** What is kept of where a location is. With a general area only, that is the rough point and never what was typed. */
export function placeToKeep(address: string, spot: { lat: number; lng: number } | null, areaOnly: boolean) {
  if (areaOnly) return { address: null, area_only: true, lat: spot && roughly(spot.lat), lng: spot && roughly(spot.lng) };
  return { address: address.trim() || null, area_only: false, lat: spot?.lat ?? null, lng: spot?.lng ?? null };
}
