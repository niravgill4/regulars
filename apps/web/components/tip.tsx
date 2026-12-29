'use client';
import { createContext, useCallback, useContext, useEffect, useState } from 'react';

type Shown = { text: string; x: number; y: number } | null;
const Context = createContext<(shown: Shown) => void>(() => {});

/** The small dark label that follows the pointer over a chart. */
export function TipProvider({ children }: { children: React.ReactNode }) {
  const [shown, setShown] = useState<Shown>(null);
  useEffect(() => { const hide = () => setShown(null); window.addEventListener('scroll', hide, true); return () => window.removeEventListener('scroll', hide, true); }, []);
  return (
    <Context value={setShown}>
      {children}
      {shown && <p aria-hidden className="pointer-events-none fixed z-30 -translate-x-1/2 -translate-y-full rounded-lg bg-ink px-3 py-1.5 text-small whitespace-pre text-paper" style={{ left: Math.min(window.innerWidth - 120, Math.max(120, shown.x)), top: shown.y - 8 }}>{shown.text}</p>}
    </Context>
  );
}

/** Spread onto any mark of a chart. The same facts must also be in the chart's label, a table or the page. */
export function useTip() {
  const show = useContext(Context);
  return useCallback((text: string) => ({
    onPointerMove: (e: React.PointerEvent<Element>) => { const r = e.currentTarget.getBoundingClientRect(); show({ text, x: r.left + r.width / 2, y: r.height > 90 ? e.clientY : r.top }); },
    onPointerLeave: () => show(null),
  }), [show]);
}
