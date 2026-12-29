import { useSyncExternalStore } from 'react';
import { wideFrom } from '@regulars/design';

const query = `(min-width: ${wideFrom}px)`;
/** True on a computer or a large tablet: room for a map with panels over it. */
export const useWide = () => useSyncExternalStore((fn) => { const m = window.matchMedia(query); m.addEventListener('change', fn); return () => m.removeEventListener('change', fn); }, () => window.matchMedia(query).matches, () => true);
