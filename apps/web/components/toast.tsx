'use client';
import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { UNDO_MS } from '@/lib/store';

type Toast = { text: string; action?: { label: string; run: () => void } };
const Context = createContext<(toast: Toast) => void>(() => {});
export const useToast = () => useContext(Context);

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toast, setToast] = useState<(Toast & { key: number }) | null>(null);
  const key = useRef(0);
  const show = useCallback((next: Toast) => setToast({ ...next, key: ++key.current }), []);
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), UNDO_MS);
    return () => clearTimeout(timer);
  }, [toast]);
  return (
    <Context value={show}>
      {children}
      <div role="status" className="pointer-events-none fixed inset-x-5 bottom-[calc(5rem+env(safe-area-inset-bottom))] z-20 flex justify-center md:top-5 md:bottom-auto">
        {toast && (
          <div key={toast.key} className="rise pointer-events-auto flex min-h-11 max-w-md items-center gap-4 rounded-input bg-ink px-4.5 text-paper shadow-float">
            <span className="py-2.5">{toast.text}</span>
            {toast.action && <button type="button" className="min-h-11 px-2 font-bold underline underline-offset-4" onClick={() => { toast.action!.run(); setToast(null); }}>{toast.action.label}</button>}
          </div>
        )}
      </div>
    </Context>
  );
}
