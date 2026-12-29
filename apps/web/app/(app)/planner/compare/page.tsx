import { Suspense } from 'react';
import { ComparePage, CompareSkeleton } from '@/components/compare/compare';

export default function Page() {
  return <Suspense fallback={<CompareSkeleton />}><ComparePage /></Suspense>;
}
