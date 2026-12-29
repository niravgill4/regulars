'use client';
import { X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { stroke } from '@regulars/design';
import { Button } from './ui';

let mounted = 0;

/**
 * Full height on a phone, a drawer at the right on a wide screen. The phone's back button closes it.
 * With unsaved work it asks before closing.
 */
export function Sheet({ title, dirty = false, onClose, children }: { title: string; dirty?: boolean; onClose: () => void; children: React.ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [asking, setAsking] = useState(false);
  const live = useRef({ dirty, onClose });
  live.current = { dirty, onClose };

  useEffect(() => {
    const dialog = ref.current!;
    if (!dialog.open) dialog.showModal();
    // One history entry for "a sheet is open", shared when one sheet replaces another.
    mounted++;
    if (!window.history.state?.sheet) window.history.pushState({ ...window.history.state, sheet: true }, '');
    const back = () => {
      if (live.current.dirty) {
        window.history.pushState({ ...window.history.state, sheet: true }, '');
        setAsking(true);
      } else live.current.onClose();
    };
    window.addEventListener('popstate', back);
    document.documentElement.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('popstate', back);
      document.documentElement.style.overflow = '';
      dialog.close();
      mounted--;
      setTimeout(() => { if (!mounted && window.history.state?.sheet) window.history.back(); });
    };
  }, []);

  const tryClose = () => (dirty ? setAsking(true) : onClose());
  return (
    <dialog ref={ref} aria-label={title} onCancel={(e) => { e.preventDefault(); tryClose(); }}
      className="sheet m-0 h-dvh max-h-none w-full max-w-none bg-paper md:ml-auto md:w-[440px]">
      <div className="flex h-full flex-col">
        <header className="flex items-center justify-between gap-4 pt-[calc(0.5rem+env(safe-area-inset-top))] pr-3 pl-5 md:pl-6.5">
          <h2 className="py-3 text-title">{title}</h2>
          <button type="button" aria-label="Close" onClick={tryClose} className="grid size-11 shrink-0 place-items-center rounded-input hover:bg-wash"><X aria-hidden strokeWidth={stroke} /></button>
        </header>
        {asking && (
          <div role="alertdialog" aria-label="Unsaved changes" className="bg-note px-5 py-4 text-note-ink md:px-6.5">
            <p className="font-bold">You haven’t saved this yet.</p>
            <div className="mt-3 flex flex-wrap gap-x-5 gap-y-2 whitespace-nowrap">
              <Button kind="quiet" className="text-ink" onClick={() => setAsking(false)} autoFocus>Keep editing</Button>
              <Button kind="text" onClick={onClose}>Close without saving</Button>
            </div>
          </div>
        )}
        {children}
      </div>
    </dialog>
  );
}

/** The scrolling part and the fixed button row of a sheet. */
export const SheetBody = ({ children }: { children: React.ReactNode }) => <div className="flex-1 space-y-6 overflow-y-auto overscroll-contain px-5 pt-3 pb-6 md:px-6.5">{children}</div>;
export const SheetFooter = ({ children }: { children: React.ReactNode }) => (
  <footer className="border-t border-line px-5 pt-3 md:px-6.5 pb-[calc(0.75rem+env(safe-area-inset-bottom))]">{children}</footer>
);
