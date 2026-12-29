'use client';
import { createContext, useContext, useEffect, useState, useSyncExternalStore } from 'react';
import { INITIAL, Store } from '@/lib/store';

const Context = createContext<Store | null>(null);
const nothing = () => () => {};

export function StoreProvider({ children }: { children: React.ReactNode }) {
  const [store, setStore] = useState<Store | null>(null);

  useEffect(() => {
    const store = new Store();
    setStore(store);
    let lastPull = 0;
    const refresh = () => {
      if (document.visibilityState !== 'visible') return;
      const pull = Date.now() - lastPull > 60_000;
      if (pull) lastPull = Date.now();
      void store.sync({ pull });
    };
    void store.reload().then(refresh);
    const online = () => void store.sync({ pull: true });
    window.addEventListener('online', online);
    document.addEventListener('visibilitychange', refresh);
    if (process.env.NODE_ENV === 'production' && 'serviceWorker' in navigator) void navigator.serviceWorker.register('/sw.js').catch(() => {});
    return () => { window.removeEventListener('online', online); document.removeEventListener('visibilitychange', refresh); };
  }, []);

  return <Context value={store}>{children}</Context>;
}

/** Null until the browser has started. Only event handlers need it. */
export const useStore = () => useContext(Context);

export function useRegulars() {
  const store = useStore();
  return useSyncExternalStore(store?.subscribe ?? nothing, () => store?.state ?? INITIAL, () => INITIAL);
}

export function useOnline() {
  return useSyncExternalStore(
    (fn) => { window.addEventListener('online', fn); window.addEventListener('offline', fn); return () => { window.removeEventListener('online', fn); window.removeEventListener('offline', fn); }; },
    () => navigator.onLine, () => true,
  );
}

/** 'loading' until there is something to show. 'none' when the first load failed: SyncNotice says why. */
export function useLoaded(): 'loading' | 'none' | 'ready' {
  const { ready, vendor, pulledAt, changes, connection } = useRegulars();
  const online = useOnline();
  if (ready === true && vendor && (pulledAt || changes.length)) return 'ready';
  return ready === true && (!online || connection === 'unreachable' || connection === 'signed-out' || connection === 'gone' || connection === 'other-owner') ? 'none' : 'loading';
}
