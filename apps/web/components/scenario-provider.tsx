'use client';
import { useRouter } from 'next/navigation';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { ModelStatus, Run, Scenario, ScenarioChange, ScenarioList } from '@regulars/contracts';
import { call, type Reply } from '@/lib/api';
import { isGoing, isLearning } from '@/lib/scenarios';
import { useRegulars, useStore } from './store-provider';
import { useToast } from './toast';

type Problem = { message: string };
type Shared = {
  /** Null until the list has been fetched. */
  scenarios: Scenario[] | null;
  /** The last copy seen of each scenario, also when the list was never opened. */
  known: Record<string, Scenario>;
  failed: boolean;
  load: () => Promise<void>;
  loadOne: (id: string) => Promise<Reply<Scenario>>;
  save: (id: string, exists: boolean, body: { name: string; changes?: ScenarioChange[] }) => Promise<Reply<Scenario>>;
  run: (id: string) => Promise<void>;
  duplicate: (scenario: Scenario) => Promise<Reply<Scenario>>;
  remove: (id: string) => Promise<Reply<void>>;
  /** Why the last attempt to start a run was refused, per scenario. */
  problems: Record<string, Problem>;
  model: ModelStatus | null;
  modelProblem: Problem | null;
  loadModel: (again?: boolean) => Promise<void>;
};
const Context = createContext<Shared | null>(null);
export const useScenarios = () => useContext(Context)!;

const NO_SIGNAL: Problem = { message: 'Couldn’t reach Regulars. Check your signal and try again.' };
const why = (reply: Reply<unknown>): Problem => (!reply.ok && reply.kind === 'refused' ? { message: reply.message } : !reply.ok && reply.kind === 'signed-out' ? { message: 'You’re signed out. Sign in to continue.' } : NO_SIGNAL);

/** Runs started on this device that the owner has not been told about yet. Kept so a reload does not lose them. */
const WATCHED = 'regulars-runs';
const watched = (): string[] => { try { return JSON.parse(localStorage.getItem(WATCHED) ?? '[]') as string[]; } catch { return []; } };
const setWatched = (ids: string[]) => { try { localStorage.setItem(WATCHED, JSON.stringify(ids)); } catch { /* Storage is off: only the message after a reload is lost. */ } };

/** For when the account is gone, and its plans with it. */
export const forgetRuns = () => setWatched([]);

/** Scenarios live on the server, unlike stops: they can only run there. This keeps the last answer and follows runs. */
export function ScenarioProvider({ children }: { children: React.ReactNode }) {
  const { meta, changes } = useRegulars();
  const store = useStore();
  const router = useRouter();
  const toast = useToast();
  const [scenarios, setScenarios] = useState<Scenario[] | null>(null);
  const [known, setKnown] = useState<Record<string, Scenario>>({});
  const [failed, setFailed] = useState(false);
  const [problems, setProblems] = useState<Record<string, Problem>>({});
  const [model, setModel] = useState<ModelStatus | null>(null);
  const [modelProblem, setModelProblem] = useState<Problem | null>(null);
  const [following, setFollowing] = useState<string[]>([]);
  const base = meta.vendorId ? `/vendors/${meta.vendorId}` : null;
  const latest = useRef(base);
  latest.current = base;

  // Another truck or another account: nothing from the last one may stay on screen.
  useEffect(() => {
    setScenarios(null); setKnown({}); setFailed(false); setProblems({}); setModel(null); setModelProblem(null);
    setFollowing(base ? watched() : []);
  }, [base]);

  const put = useCallback((s: Scenario) => {
    setKnown((all) => ({ ...all, [s.id]: s }));
    setScenarios((list) => (list ? (list.some((x) => x.id === s.id) ? list.map((x) => (x.id === s.id ? s : x)) : [s, ...list]) : list));
  }, []);
  const follow = useCallback((id: string) => { setWatched([...new Set([...watched(), id])]); setFollowing(watched()); }, []);
  const unfollow = useCallback((id: string) => { setWatched(watched().filter((x) => x !== id)); setFollowing((list) => list.filter((x) => x !== id)); }, []);

  const load = useCallback(async () => {
    if (!base) return;
    const reply = await call<ScenarioList>('GET', `${base}/scenarios`);
    if (latest.current !== base) return;
    setFailed(!reply.ok);
    if (!reply.ok) return;
    setScenarios(reply.data.items);
    setKnown((all) => ({ ...all, ...Object.fromEntries(reply.data.items.map((s) => [s.id, s])) }));
    reply.data.items.filter(isGoing).forEach((s) => follow(s.id));
  }, [base, follow]);

  const loadOne = useCallback(async (id: string) => {
    const reply = await call<Scenario>('GET', `${base}/scenarios/${id}`);
    if (reply.ok && latest.current === base) { put(reply.data); if (isGoing(reply.data)) follow(id); }
    return reply;
  }, [base, put, follow]);

  const save = useCallback(async (id: string, exists: boolean, body: { name: string; changes?: ScenarioChange[] }) => {
    const reply = exists ? await call<Scenario>('PATCH', `${base}/scenarios/${id}`, body) : await call<Scenario>('POST', `${base}/scenarios`, { id, ...body });
    if (reply.ok) put(reply.data);
    return reply;
  }, [base, put]);

  const run = useCallback(async (id: string) => {
    setProblems(({ [id]: _, ...rest }) => rest);
    // Stops still on this phone would be missing from the simulation.
    await store?.sync();
    const reply = await call<Run>('POST', `${base}/scenarios/${id}/run`, { id: crypto.randomUUID() });
    if (!reply.ok) return setProblems((all) => ({ ...all, [id]: why(reply) }));
    follow(id);
    await loadOne(id);
  }, [base, store, follow, loadOne]);

  const duplicate = useCallback(async (s: Scenario) => {
    const reply = await call<Scenario>('POST', `${base}/scenarios/${s.id}/duplicate`, { id: crypto.randomUUID(), name: `${s.name.slice(0, 113)} (copy)` });
    if (reply.ok) put(reply.data);
    return reply;
  }, [base, put]);

  const remove = useCallback(async (id: string) => {
    const reply = await call<void>('DELETE', `${base}/scenarios/${id}`);
    if (reply.ok) { unfollow(id); setScenarios((list) => list?.filter((x) => x.id !== id) ?? null); }
    return reply;
  }, [base, unfollow]);

  // Follow runs from any screen, and say when one ends. Slower after the first minute.
  useEffect(() => {
    if (!base || !following.length) return;
    const started = Date.now();
    let timer: ReturnType<typeof setTimeout>, stopped = false;
    const tick = async () => {
      if (document.visibilityState === 'visible') {
        for (const id of following) {
          const reply = await loadOne(id);
          if (stopped) return;
          if (!reply.ok) { if (reply.kind === 'refused') unfollow(id); continue; }
          if (isGoing(reply.data)) continue;
          unfollow(id);
          const at = new URLSearchParams(window.location.search);
          const here = window.location.pathname === '/planner' ? at.get('id') === id : window.location.pathname === '/planner/compare' && Boolean(at.get('with')?.split(',').includes(id));
          if (!here && reply.data.status !== 'draft') {
            toast({ text: reply.data.status === 'done' ? `“${reply.data.name}” is ready.` : `“${reply.data.name}” couldn’t finish.`, action: { label: 'See it', run: () => router.push(`/planner?id=${id}`) } });
          }
        }
      }
      timer = setTimeout(() => void tick(), Date.now() - started < 60_000 ? 1500 : 5000);
    };
    timer = setTimeout(() => void tick(), 1000);
    return () => { stopped = true; clearTimeout(timer); };
  }, [base, following, loadOne, unfollow, toast, router]);

  /** again: the owner pressed Try again, so a fit that failed is asked for once more. */
  const loadModel = useCallback(async (again = false) => {
    if (!base) return;
    const get = () => call<ModelStatus>('GET', `${base}/model`);
    let reply = await get();
    if (latest.current !== base) return;
    if (!reply.ok) return setModelProblem(why(reply));
    setModelProblem(null);
    // The model learns from new stops on its own. After a failure it waits for the owner to try again.
    const failed = reply.data.run?.status === 'failed';
    if (!reply.data.up_to_date && !isLearning(reply.data) && !(reply.data.run && isGoing(reply.data.run)) && (again || !failed)) {
      const started = await call<Run>('POST', `${base}/model/refresh`, { id: crypto.randomUUID() });
      if (latest.current !== base) return;
      if (!started.ok) setModelProblem(why(started));
      else reply = await get();
      if (!reply.ok || latest.current !== base) return;
    }
    setModel(reply.data);
  }, [base]);

  // While it learns, look again until it is done. Reading only, so a failure can't restart it.
  const learning = Boolean(model?.run && isGoing(model.run));
  useEffect(() => {
    if (!base || !learning) return;
    let stopped = false;
    const timer = setInterval(() => {
      if (document.hidden) return; // Each look costs the free database some of its monthly transfer.
      void call<ModelStatus>('GET', `${base}/model`).then((reply) => { if (reply.ok && !stopped) setModel(reply.data); });
    }, 2000);
    return () => { stopped = true; clearInterval(timer); };
  }, [base, learning]);

  // Once new stops have been sent, what the model said before is out of date.
  const waiting = changes.length;
  const before = useRef(waiting);
  useEffect(() => {
    if (before.current && !waiting && model) void loadModel();
    before.current = waiting;
  }, [waiting, model, loadModel]);

  const shared = useMemo(() => ({ scenarios, known, failed, load, loadOne, save, run, duplicate, remove, problems, model, modelProblem, loadModel }),
    [scenarios, known, failed, load, loadOne, save, run, duplicate, remove, problems, model, modelProblem, loadModel]);
  return <Context value={shared}>{children}</Context>;
}
