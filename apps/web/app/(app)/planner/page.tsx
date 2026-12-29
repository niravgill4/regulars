import { Suspense } from 'react';
import { PlannerPage, PlannerSkeleton } from '@/components/planner/planner';

export default function Page() {
  return <Suspense fallback={<PlannerSkeleton />}><PlannerPage /></Suspense>;
}
