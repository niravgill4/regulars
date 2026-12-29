'use client';
import { useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import type { Result } from '@regulars/contracts';
import { call } from '@/lib/api';
import { useScenarios } from './scenario-provider';
import { useLoaded, useRegulars } from './store-provider';

/** The scenario in the address, kept fresh while it runs, and its result once there is one. */
export function useScenario() {
  const id = useSearchParams().get('id');
  const { meta } = useRegulars();
  const loaded = useLoaded();
  const { known, loadOne } = useScenarios();
  const [problem, setProblem] = useState<'signal' | 'gone' | null>(null);
  const [answer, setAnswer] = useState<{ for: string; result: Result | null } | null>(null);

  const scenario = id ? known[id] : undefined;
  const load = useCallback(async () => {
    if (!id) return setProblem('gone');
    setProblem(null);
    const reply = await loadOne(id);
    if (!reply.ok) setProblem(reply.kind === 'refused' ? 'gone' : 'signal');
  }, [id, loadOne]);
  useEffect(() => { if (loaded === 'ready') void load(); }, [loaded, load]);

  const resultId = scenario?.status === 'done' ? scenario.result_id : null;
  const fetchResult = useCallback(async () => {
    if (!resultId) return;
    setAnswer(null);
    const reply = await call<Result>('GET', `/vendors/${meta.vendorId}/scenarios/${id}/result`);
    setAnswer({ for: resultId, result: reply.ok ? reply.data : null });
  }, [resultId, meta.vendorId, id]);
  useEffect(() => { void fetchResult(); }, [fetchResult]);

  const result = !answer || answer.for !== resultId ? 'loading' as const : answer.result ?? 'failed' as const;
  return { scenario, result, problem, loaded, load, fetchResult };
}
