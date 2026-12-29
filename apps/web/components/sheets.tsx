'use client';
import { createContext, useContext, useMemo, useState } from 'react';
import { LocationSheet } from './location-sheet';
import { LogSheet } from './log-sheet';

type Open = { kind: 'log'; stopId?: string; date?: string } | { kind: 'location'; locationId?: string } | null;
const Context = createContext<{ log: (options?: { stopId?: string; date?: string }) => void; location: (locationId?: string) => void }>({ log() {}, location() {} });
export const useSheets = () => useContext(Context);

export function SheetProvider({ children }: { children: React.ReactNode }) {
  const [open, setOpen] = useState<Open>(null);
  const api = useMemo(() => ({
    log: (options = {}) => setOpen({ kind: 'log', ...options }),
    location: (locationId?: string) => setOpen({ kind: 'location', locationId }),
  }), []);
  const close = () => setOpen(null);
  return (
    <Context value={api}>
      {children}
      {open?.kind === 'log' && <LogSheet key={open.stopId ?? 'new'} stopId={open.stopId} date={open.date} onClose={close} onOpenStop={(stopId) => setOpen({ kind: 'log', stopId })} />}
      {open?.kind === 'location' && <LocationSheet locationId={open.locationId} onClose={close} />}
    </Context>
  );
}
