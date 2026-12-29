'use client';
import { CalendarRange, ChartLine, List, Map as MapIcon, SlidersHorizontal } from 'lucide-react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { stroke } from '@regulars/design';
import { Mark } from '@/components/logo';
import { ScenarioProvider } from '@/components/scenario-provider';
import { SheetProvider } from '@/components/sheets';
import { useRegulars } from '@/components/store-provider';
import { Button, Notice } from '@/components/ui';

const PAGES = [
  { href: '/', label: 'Map', icon: MapIcon },
  { href: '/planner', label: 'Planner', icon: CalendarRange },
  { href: '/analytics', label: 'Analytics', icon: ChartLine },
  { href: '/sales', label: 'Sales', icon: List },
  { href: '/settings', label: 'Settings', icon: SlidersHorizontal },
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
        <div className="fixed inset-x-0 bottom-0 z-10 bg-rail pb-[env(safe-area-inset-bottom)] text-rail-ink md:inset-y-0 md:right-auto md:w-19 md:pt-3.5 [&_:focus-visible]:outline-white">
          <Link href="/" tabIndex={-1} aria-hidden className="mx-auto mb-4 hidden w-fit md:block"><Mark dark size={42} /></Link>
          <nav aria-label="Main">
            <ul className="grid grid-cols-5 gap-1 p-1 md:grid-cols-1 md:px-1.5 md:py-0">
              {PAGES.map(({ href, label, icon: Icon }) => {
                const here = path === href || (href !== '/' && path.startsWith(`${href}/`));
                return (
                  <li key={href}>
                    <Link href={href} aria-current={path === href ? 'page' : here ? true : undefined} className={`flex min-h-14 flex-col items-center justify-center gap-1 rounded-card text-[12px] leading-tight hover:text-white ${here ? 'bg-rail-on text-white' : ''}`}>
                      <Icon aria-hidden size={20} strokeWidth={stroke} />{label}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </nav>
        </div>
        <main className="pb-[calc(4rem+env(safe-area-inset-bottom))] md:pb-0 md:pl-19">
          {ready === 'failed' ? (
            <div className="max-w-xl p-7">
              <Notice title="This browser won’t let Regulars save anything." actions={<Button onClick={() => window.location.reload()}>Try again</Button>}>
                Your stops are kept on this device first, so storage has to be on. Private browsing often turns it off. Open Regulars in a normal window.
              </Notice>
            </div>
          ) : !nobody && children}
        </main>
      </SheetProvider>
    </ScenarioProvider>
  );
}
