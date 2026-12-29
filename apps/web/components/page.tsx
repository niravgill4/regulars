import { SyncNotice } from './sync-notice';

/** The frame of every page that scrolls: a title with its controls beside it, then the content. */
export function Page({ title, controls, children }: { title: string; controls?: React.ReactNode; children?: React.ReactNode }) {
  return (
    <div className="max-w-[1476px] px-4 pt-[calc(1rem+env(safe-area-inset-top))] pb-10 md:px-7 md:pt-4.5">
      <header className="flex min-h-10 flex-wrap items-center gap-x-5 gap-y-3"><h1 className="mr-auto text-title leading-tight">{title}</h1>{controls}</header>
      <div className="max-w-2xl pt-4 empty:hidden not-has-[section]:hidden"><SyncNotice /></div>
      {children}
    </div>
  );
}
