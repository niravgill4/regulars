'use client';
import { useRouter, useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import { CHANGE_TYPES, type Scenario, type ScenarioChange, type ScenarioPreview, type Schedule, type ScheduleSlot } from '@regulars/contracts';
import { call } from '@/lib/api';
import { errorsByChange, newDraft, suggestName, toChange, toDraft, type ChangeType, type Draft, type DraftErrors } from '@/lib/scenarios';
import { useScenarios } from './scenario-provider';
import { useLoaded, useRegulars, useStore } from './store-provider';

/** Today's schedule, and the saved scenario when one is being changed. */
export function useBuilderStart() {
  const params = useSearchParams();
  const id = params.get('id');
  const { meta } = useRegulars();
  const loaded = useLoaded();
  const store = useStore();
  const { loadOne } = useScenarios();
  const [start, setStart] = useState<{ schedule: Schedule; scenario: Scenario | null } | null>(null);
  const [problem, setProblem] = useState<'signal' | 'gone' | null>(null);

  const load = useCallback(async () => {
    setProblem(null);
    // Stops and locations still on this phone belong in the schedule too.
    await store!.sync();
    const [schedule, scenario] = await Promise.all([call<Schedule>('GET', `/vendors/${meta.vendorId}/schedule`), id ? loadOne(id) : null]);
    if (scenario && !scenario.ok && scenario.kind === 'refused') return setProblem('gone');
    if (!schedule.ok || (scenario && !scenario.ok)) return setProblem('signal');
    setStart({ schedule: schedule.data, scenario: scenario?.ok ? scenario.data : null });
  }, [store, meta.vendorId, id, loadOne]);
  useEffect(() => { if (loaded === 'ready' && meta.vendorId) void load(); }, [loaded, meta.vendorId, load]);

  return { start, problem, load, loaded };
}

/**
 * Everything the builder does, without how it looks: the steps, the answers, the checks, saving and running.
 * Step 1 picks the kinds of change, step 2 fills them in, step 3 reviews what the server made of them.
 */
export function useBuilder(slots: ScheduleSlot[], scenario: Scenario | null) {
  const { trucks, locations, meta } = useRegulars();
  const store = useStore();
  const router = useRouter();
  const params = useSearchParams();
  const { save, run } = useScenarios();
  const [drafts, setDrafts] = useState<Draft[]>(() => scenario?.changes.map((c) => toDraft(c, slots, trucks)) ?? []);
  const [errors, setErrors] = useState<Record<string, DraftErrors>>({});
  const [review, setReview] = useState<{ changes: ScenarioChange[]; preview: ScenarioPreview } | null>(null);
  const [name, setName] = useState<string | null>(scenario?.name ?? null);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState<'check' | 'run' | 'keep' | null>(null);
  const [id] = useState(() => scenario?.id ?? crypto.randomUUID());
  const saved = useRef<{ changes: string } | null>(scenario ? { changes: JSON.stringify(scenario.changes) } : null);

  // The step is in the address, so the phone's back button goes back one step. It never runs ahead of the answers.
  const asked = Number(params.get('step') ?? 1);
  const step = asked >= 3 && review ? 3 : asked >= 2 && drafts.length ? 2 : 1;
  const go = (next: number) => { const to = new URLSearchParams(params); to.set('step', String(next)); window.history.pushState(null, '', `?${to}`); };

  const change = (next: Draft[]) => { setDrafts(next); setReview(null); setProblem(null); };
  const patch = (key: string, part: Partial<Draft>) => {
    change(drafts.map((d) => (d.key === key ? { ...d, ...part } : d)));
    setErrors(({ [key]: old, ...rest }) => ({ ...rest, [key]: Object.fromEntries(Object.entries(old ?? {}).filter(([field]) => !(field in part) && field !== 'whole')) }));
  };
  const toggle = (type: ChangeType, on: boolean) => {
    const next = on ? [...drafts, newDraft(type, trucks)] : drafts.filter((d) => d.type !== type);
    change(CHANGE_TYPES.flatMap((t) => next.filter((d) => d.type === t)));
  };
  const add = (type: ChangeType) => { const at = drafts.findLastIndex((d) => d.type === type); change([...drafts.slice(0, at + 1), newDraft(type, trucks), ...drafts.slice(at + 1)]); };
  const removeDraft = (key: string) => change(drafts.filter((d) => d.key !== key));

  /** Goes on to the review, or says what to fix and answers false. */
  async function check(): Promise<boolean> {
    if (busy) return true;
    const found: Record<string, DraftErrors> = {}, changes: ScenarioChange[] = [];
    for (const d of drafts) {
      const read = toChange(d, slots, trucks.length > 1);
      if ('errors' in read) found[d.key] = read.errors; else changes.push(read.change);
    }
    setErrors(found); setProblem(null);
    if (Object.keys(found).length) return false;
    setBusy('check');
    await store!.sync();
    const reply = await call<ScenarioPreview>('POST', `/vendors/${meta.vendorId}/scenarios/preview`, { changes });
    setBusy(null);
    if (reply.ok) { setReview({ changes, preview: reply.data }); go(3); return true; }
    if (reply.kind !== 'refused') { setProblem(reply.kind === 'signed-out' ? 'You’re signed out. Sign in to continue.' : 'Couldn’t reach Regulars. Check your signal and try again.'); return false; }
    const byChange = errorsByChange(reply.fields);
    setErrors(Object.fromEntries(drafts.flatMap((d, i) => (byChange[i] ? [[d.key, { whole: byChange[i] }]] : []))));
    if (!Object.keys(byChange).length) setProblem(Object.values(reply.fields ?? {})[0] ?? reply.message);
    return false;
  }

  async function finish(then: 'run' | 'keep') {
    if (!review || busy) return;
    setBusy(then); setProblem(null);
    const title = (name ?? '').trim() || suggestName(review.changes, locations);
    const text = JSON.stringify(review.changes);
    // Sending the same changes again would throw away a result that still holds.
    const reply = await save(id, saved.current !== null, saved.current?.changes === text ? { name: title } : { name: title, changes: review.changes });
    if (!reply.ok) {
      setBusy(null);
      return setProblem(reply.kind === 'refused' ? Object.values(reply.fields ?? {})[0] ?? reply.message : reply.kind === 'signed-out' ? 'You’re signed out. Sign in to continue.' : 'Couldn’t save. Check your signal and try again.');
    }
    saved.current = { changes: text };
    if (then === 'run') await run(id);
    router.push(`/scenarios/view?id=${id}`);
  }

  return { step, go, drafts, errors, problem, busy, review, name: name ?? (review ? suggestName(review.changes, locations) : ''), setName, patch, toggle, add, removeDraft, check, finish };
}
