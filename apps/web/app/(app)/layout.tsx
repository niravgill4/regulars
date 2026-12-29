'use client';
import { CalendarDays, House, Route, Settings } from 'lucide-react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { stroke } from '@regulars/design';
import { ScenarioProvider } from '@/components/scenario-provider';
import { SheetProvider } from '@/components/sheets';
import { useRegulars } from '@/components/store-provider';
import { SyncNotice } from '@/components/sync-notice';
import { Button, Notice } from '@/components/ui';

const TABS = [
  { href: '/', label: 'Home', icon: House },
  { href: '/stops', label: 'Stops', icon: CalendarDays },
  { href: '/scenarios', label: 'Scenarios', icon: Route },
  { href: '/settings', label: 'Settings', icon: Settings },
];

export default function AppLayout({ children }: { children: React.ReactNode }) {
  const { ready, meta } = useRegulars();
  const path = usePathname();
  const router = useRouter();
  const nobody = ready === true && !meta.vendorId;
  useEffect(() => { if (nobody) router.replace('/welcome'); }, [nobody, router]);

  return (
    <ScenarioProvider>
    <SheetProvider>
      <div className="mx-auto max-w-5xl md:px-12">
        <nav aria-label="Main" className="fixed inset-x-0 bottom-0 z-10 border-t border-line bg-paper pb-[env(safe-area-inset-bottom)] md:static md:border-t-0 md:border-b">
          <ul className="grid grid-cols-4 md:flex md:gap-8">
            {TABS.map(({ href, label, icon: Icon }) => {
              const here = href === '/' ? path === '/' : path.startsWith(href);
              return (
                <li key={href}>
                  <Link href={href} aria-current={path === href ? 'page' : here ? 'true' : undefined}
                    className={`flex min-h-16 flex-col items-center justify-center gap-0.5 text-label active:bg-wash md:flex-row md:gap-2 md:text-body ${here ? 'font-bold' : 'text-ink-2'}`}>
                    <Icon aria-hidden size={24} strokeWidth={stroke} />{label}
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>
        <main className="px-5 pt-[calc(1.5rem+env(safe-area-inset-top))] pb-32 md:px-0 md:pt-10 md:pb-16">
          {ready === 'failed' ? (
            <Notice title="This browser won’t let Regulars save anything." actions={<Button onClick={() => window.location.reload()}>Try again</Button>}>
              <p>Your stops are kept on this phone first, so storage has to be on. Private browsing often turns it off. Open Regulars in a normal window.</p>
            </Notice>
          ) : <><SyncNotice />{!nobody && children}</>}
        </main>
      </div>
    </SheetProvider>
    </ScenarioProvider>
  );
}
