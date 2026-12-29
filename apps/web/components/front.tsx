import { X } from 'lucide-react';
import { stroke } from '@regulars/design';
import { Wordmark } from './logo';

/** Outside the app: the way in. A form at the left, and on a wide screen the map it leads to. */
export const Front = ({ children }: { children: React.ReactNode }) => (
  <div className="md:grid md:min-h-dvh md:grid-cols-[minmax(400px,5fr)_7fr]">
    <main className="flex min-h-dvh flex-col px-5 pt-[calc(1.5rem+env(safe-area-inset-top))] pb-10 md:min-h-0 md:px-14 md:pt-10">
      <Wordmark />
      <div className="my-auto w-full max-w-sm py-10">{children}</div>
    </main>
    <aside aria-label="Example" className="relative max-md:hidden">
      {/* A picture of a sample truck's map, so nobody waits for a live one before signing in. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/front-map.webp" alt="" className="absolute inset-0 size-full object-cover" />
      <p className="absolute right-3 bottom-2 rounded-md bg-paper px-2 py-0.5 text-label text-ink-2">Sample truck. Map © OpenStreetMap contributors, Overture Maps</p>
    </aside>
  </div>
);

/** Setup and import: one column of work with nothing beside it. */
export const Task = ({ onClose, children }: { onClose?: () => void; children: React.ReactNode }) => (
  <div className="min-h-dvh">
    <header className="flex min-h-16 items-center justify-between px-5 pt-[env(safe-area-inset-top)] md:px-7">
      <Wordmark />
      {onClose && <button type="button" aria-label="Close" onClick={onClose} className="-mr-3 grid size-11 place-items-center rounded-input hover:bg-wash md:mr-0"><X aria-hidden strokeWidth={stroke} /></button>}
    </header>
    <main className="mx-auto max-w-xl px-5 pt-6 pb-16 md:pt-12">{children}</main>
  </div>
);
