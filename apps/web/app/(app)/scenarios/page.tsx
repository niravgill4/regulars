import { ModelStatusBlock } from '@/components/model-status';

export const metadata = { title: 'Scenarios' };

export default function Scenarios() {
  return (
    <div className="max-w-xl">
      <h1 className="text-title">Scenarios</h1>
      <p className="mt-3 mb-10">This is where you’ll test a change to your route, hours or prices before you make it. It needs a record of your own stops first.</p>
      <ModelStatusBlock />
    </div>
  );
}
