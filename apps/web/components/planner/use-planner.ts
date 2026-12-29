'use client';
import { useRouter, useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ScenarioPreview, Schedule } from '@regulars/contracts';
import { call, type Reply } from '@/lib/api';
import { applyChanges, cardErrors, MAX_CHANGES, planLines, planName, planOf, toChanges, type Plan } from '@/lib/planner';
import { errorsByChange, isGoing } from '@/lib/scenarios';
import { useScenarios } from '../scenario-provider';
import { useLoaded, useRegulars, useStore } from '../store-provider';
import { useScenario } from '../use-scenario';

const said = (reply: Reply<unknown>, lost: string) => (reply.ok ? '' : reply.kind === 'refused' ? Object.values(reply.fields ?? {})[0] ?? reply.message : reply.kind === 'signed-out' ? 'You’re signed out. Sign in to continue.' : lost);

/** Everything the planner does, without how it looks: the board, saved plans, checking, saving and running. */
export function usePlanner() {
  const { meta, trucks, locations } = useRegulars();
  const store = useStore();
  const router = useRouter();
  const loaded = useLoaded();
  const id = useSearchParams().get('id');
  const { save, run, load: loadPlans } = useScenarios();
  const open = useScenario();
  const scenario = id ? open.scenario : undefined;

  const [schedule, setSchedule] = useState<Schedule | null>(null);
  const [unreachable, setUnreachable] = useState(false);
  const [plan, setPlan] = useState<Plan | null>(null);
  const [lost, setLost] = useState(0);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState<'run' | 'save' | null>(null);
  /** The saved plan on the board, and how its changes read when it was put there. */
  const [shown, setShown] = useState<{ id: string | null; changes: string; name: string } | null>(null);

  const load = useCallback(async () => {
    setUnreachable(false);
    // Stops and locations still on this device belong in the schedule too.
    await store!.sync();
    const reply = await call<Schedule>('GET', `/vendors/${meta.vendorId}/schedule`);
    if (reply.ok) setSchedule(reply.data); else setUnreachable(true);
  }, [store, meta.vendorId]);
  useEffect(() => { if (loaded === 'ready' && meta.vendorId) { void load(); void loadPlans(); } }, [loaded, meta.vendorId, load, loadPlans]);

  const manyTrucks = trucks.length > 1;
  // The address decides which plan is on the board. A plan just saved from here is already there.
  const latest = useRef({ trucks, locations });
  latest.current = { trucks, locations };
  useEffect(() => {
    if (!schedule || (id ? !scenario || shown?.id === id : shown && shown.id === null)) return;
    const next = applyChanges(schedule.slots, scenario?.changes ?? [], latest.current.trucks);
    setPlan(next.plan); setLost(next.lost); setErrors({}); setProblem(null);
    setShown({ id, changes: JSON.stringify(toChanges(next.plan, latest.current.trucks.length > 1).changes), name: planName(planLines(next.plan, latest.current.locations)) });
  }, [schedule, id, scenario, shown]);

  const { changes, keys } = useMemo(() => (plan ? toChanges(plan, manyTrucks) : { changes: [], keys: [] }), [plan, manyTrucks]);
  const lines = useMemo(() => (plan ? planLines(plan, locations) : []), [plan, locations]);
  const edited = shown !== null && JSON.stringify(changes) !== shown.changes;

  const edit = (next: Plan) => { setPlan(next); setErrors({}); setProblem(null); };
  const reset = () => { if (!schedule) return; edit(planOf(schedule.slots)); setLost(0); setShown({ id: null, changes: '[]', name: '' }); if (id) router.replace('/planner'); };

  /** Checks the plan with the server and saves it, then runs it if asked. A finished plan is kept: edits to it become a new one. */
  async function finish(then: 'run' | 'save') {
    if (!plan || busy || !changes.length) return;
    setProblem(null);
    const found = cardErrors(plan);
    setErrors(found);
    if (Object.keys(found).length) return setProblem('Fix the hours marked on the board first.');
    if (changes.length > MAX_CHANGES) return setProblem(`A plan can hold ${MAX_CHANGES} changes. This one has ${changes.length}.`);
    setBusy(then);
    try {
      let target = scenario && !(edited && scenario.status === 'done') ? scenario : null;
      if (target && isGoing(target)) target = null;
      if (!target || edited) {
        await store!.sync();
        const check = await call<ScenarioPreview>('POST', `/vendors/${meta.vendorId}/scenarios/preview`, { changes });
        if (!check.ok) {
          const by = check.kind === 'refused' ? errorsByChange(check.fields) : {};
          setErrors(Object.fromEntries(Object.entries(by).flatMap(([i, text]) => (keys[Number(i)] ? [[keys[Number(i)]!, text]] : []))));
          return setProblem(said(check, 'Couldn’t reach Regulars. Check your connection and try again.'));
        }
        const named = target && target.name !== shown?.name ? target.name : planName(lines);
        const key = target?.id ?? crypto.randomUUID();
        const reply = await save(key, target !== null, { name: named, changes });
        if (!reply.ok) return setProblem(said(reply, 'Couldn’t save. Check your connection and try again.'));
        target = reply.data;
        setShown({ id: key, changes: JSON.stringify(changes), name: planName(lines) });
        router.replace(`/planner?id=${key}`);
      }
      if (then === 'run') await run(target.id);
    } finally { setBusy(null); }
  }

  return { ...open, openProblem: open.problem, scenario, id, schedule, unreachable, load, loaded, plan, lost, edit, reset, changes, lines, edited, errors, problem, busy, finish, reload: open.load };
}
export type Planner = ReturnType<typeof usePlanner>;
