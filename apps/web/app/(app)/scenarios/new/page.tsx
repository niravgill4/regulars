import { Suspense } from 'react';
import { BuilderSkeleton, ScenarioBuilder } from '@/components/scenario-builder';

export const metadata = { title: 'New scenario' };
export default function Page() { return <Suspense fallback={<BuilderSkeleton />}><ScenarioBuilder /></Suspense>; }
