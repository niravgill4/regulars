'use client';
import { useRouter, useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { Result, Scenario, Schedule } from '@regulars/contracts';
import { call } from '@/lib/api';
import { compareLink, compareWeeks, MOST, pickPlans, uneven } from '@/lib/compare';
import { isGoing } from '@/lib/scenarios';
import { useScenarios } from '../scenario-provider';
import { useLoaded, useRegulars, useStore } from '../store-provider';

/** One plan in the comparison. Its result is null until it has been run. */
export type Column = { scenario: Scenario; result: Result | 'loading' | 'failed' | null };

/** Everything the comparison does, without how it looks: which plans, their results, and today's schedule under them. */
export function useCompare() {
  const { meta, trucks } = useRegulars();
  const loaded = useLoaded();
  const store = useStore();
  const router = useRouter();
  const asked = useSearchParams().get('with');
  const { scenarios, failed, load, run } = useScenarios();
  const [schedule, setSchedule] = useState<Schedule | null>(null);
  const [noSchedule, setNoSchedule] = useState(false);
  const [results, setResults] = useState<Record<string, Result | 'failed'>>({});
  const base = `/vendors/${meta.vendorId}`;

  const loadSchedule = useCallback(async () => {
    setNoSchedule(false);
    await store!.sync();
    const reply = await call<Schedule>('GET', `${base}/schedule`);
    if (reply.ok) setSchedule(reply.data); else setNoSchedule(true);
  }, [store, base]);
  useEffect(() => { if (loaded === 'ready' && meta.vendorId) { void load(); void loadSchedule(); } }, [loaded, meta.vendorId, load, loadSchedule]);

  const { ids, gone } = useMemo(() => pickPlans(asked, scenarios ?? []), [asked, scenarios]);
  const picked = useMemo(() => ids.map((id) => scenarios!.find((s) => s.id === id)!), [ids, scenarios]);

  // A result never changes once it exists, so each is fetched once.
  const fetchResult = useCallback(async (s: Scenario) => {
    const reply = await call<Result>('GET', `${base}/scenarios/${s.id}/result`);
    setResults((all) => ({ ...all, [s.result_id!]: reply.ok ? reply.data : 'failed' }));
  }, [base]);
  const wanted = picked.filter((s) => s.status === 'done' && s.result_id).map((s) => s.result_id).join();
  useEffect(() => { for (const s of picked) if (s.status === 'done' && s.result_id && !results[s.result_id]) void fetchResult(s); }, [wanted, fetchResult]); // eslint-disable-line react-hooks/exhaustive-deps

  const columns: Column[] = picked.map((scenario) => ({ scenario, result: scenario.status === 'done' && scenario.result_id ? results[scenario.result_id] ?? 'loading' : null }));
  const known = columns.flatMap(({ result }) => (result && typeof result === 'object' ? [result] : []));
  const newest = known.reduce<Result | null>((a, b) => (!a || b.created_at > a.created_at ? b : a), null);
  const week = useMemo(() => (schedule ? compareWeeks(schedule.slots, picked, trucks) : null), [schedule, picked, trucks]);

  // Kept in the address, so a reload or the back button brings the same plans.
  const show = (next: string[]) => router.replace(compareLink(next.slice(0, MOST)), { scroll: false });
  return {
    loaded, scenarios, failed, load, columns, known, newest, week, noSchedule, loadSchedule, gone,
    uneven: uneven(known),
    others: (scenarios ?? []).filter((s) => !ids.includes(s.id)),
    add: (id: string) => show([...ids, id]),
    drop: (id: string) => show(ids.filter((x) => x !== id)),
    retry: (s: Scenario) => { setResults(({ [s.result_id!]: _, ...rest }) => rest); void fetchResult(s); },
    /** Runs these plans, and pins the ones on screen so the choice doesn't shift when one finishes. */
    run: async (which: Scenario[]) => { show(ids); for (const s of which) if (!isGoing(s)) await run(s.id); },
  };
}
export type Comparison = ReturnType<typeof useCompare>;
