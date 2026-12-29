import { Suspense } from 'react';
import { ScenarioSkeleton, ScenarioView } from '@/components/scenario-view';

export const metadata = { title: 'Scenario' };
export default function Page() { return <Suspense fallback={<ScenarioSkeleton />}><ScenarioView /></Suspense>; }
