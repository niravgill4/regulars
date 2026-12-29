// The figures a summary may use, put into words by code. The template summary is these sentences,
// and a model's summary may use no number that is not in them (build prompt 5.9).
import { regularsChange, type Confidence, type LocationEffect, type Range, type Retention } from '@regulars/contracts';

export type NarrativeInput = {
  currency: string;
  /** Plain sentences for the changes. */
  summary: string[];
  delta: { revenue_cents: Range | null; orders: Range | null; retention: Retention };
  by_location: { name: string; revenue_cents: Range | null; orders: Range | null; effect: LocationEffect['effect'] }[];
  confidence: Confidence;
  calibration: { holdout_weeks: number; mape_revenue: number | null; coverage_p10_p90: number | null };
};

const MAX_PLACES = 4;

const signed = (n: number, text: string) => (n < 0 ? '\u2212' : n > 0 ? '+' : '') + text;

function money(currency: string) {
  // The number check reads one currency sign (€) or a code (SEK). Symbols made of letters ("kr", "R$")
  // would hide a minus in front of them, so those currencies are written with their code.
  const symbol = new Intl.NumberFormat('en-US', { style: 'currency', currency, currencyDisplay: 'narrowSymbol' })
    .formatToParts(0).find((p) => p.type === 'currency')!.value;
  const format = new Intl.NumberFormat('en-US', {
    style: 'currency', currency, currencyDisplay: /^\p{Sc}$/u.test(symbol) ? 'narrowSymbol' : 'code',
    minimumFractionDigits: 0, maximumFractionDigits: 0,
  });
  return (cents: number) => {
    const whole = Math.round(Math.abs(cents) / 100);
    return signed(whole === 0 ? 0 : cents, format.format(whole));
  };
}

/** Whole numbers, or one decimal when the whole range is under 10, so a small change does not read as none. */
function counter({ p10, p90 }: Range) {
  const steps = Math.max(Math.abs(p10), Math.abs(p90)) >= 10 ? 1 : 10;
  return (n: number) => {
    const size = Math.round(Math.abs(n) * steps) / steps;
    return signed(size === 0 ? 0 : n, size.toLocaleString('en-US'));
  };
}

const share = (n: number) => `${Math.round(n * 100)}%`;
const between = (r: Range, f: (n: number) => string) => `${f(r.p10)} to ${f(r.p90)}, most likely ${f(r.p50)}`;
const sentence = (text: string) => (/[.!?]$/.test(text) ? text : `${text}.`);

/** Two to four short paragraphs, each a list of sentences. */
function paragraphs(input: NarrativeInput): string[][] {
  const cash = money(input.currency);
  const { delta } = input;

  const headline = [
    input.summary.length === 1 ? `You tested this change: ${sentence(input.summary[0]!)}`
      : `You tested these changes: ${sentence(input.summary.join('; '))}`,
    delta.revenue_cents ? `Weekly revenue could change by ${between(delta.revenue_cents, cash)}.`
      : 'Sales were not logged, so money is not forecast.',
    // The engine's "regular visits" are all orders, so they are called orders.
    delta.orders ? `Orders a week could change by ${between(delta.orders, counter(delta.orders))}.`
      : 'Order counts were not logged, so orders are not forecast.',
  ];

  const week = delta.retention['12'] ? '12' : '4', kept = delta.retention[week], change = kept && regularsChange(kept);
  const retention = !kept ? []
    : [change ? `After ${week} weeks, ${change.range} of every 100 regulars would still be coming than without the change, most likely ${change.likely}.`
      : `After ${week} weeks, about as many regulars would still be coming as without the change.`];

  const moved = input.by_location.filter((l) => l.effect !== 'unchanged')
    .sort((a, b) => Math.abs((b.revenue_cents ?? b.orders)?.p50 ?? 0) - Math.abs((a.revenue_cents ?? a.orders)?.p50 ?? 0))
    .slice(0, MAX_PLACES);
  const places = moved.map((l) => {
    const figures = l.revenue_cents ? `Its weekly sales could change by ${between(l.revenue_cents, cash)}.`
      : l.orders ? `Its weekly orders could change by ${between(l.orders, counter(l.orders))}.` : '';
    const main = l.revenue_cents ?? l.orders;
    const unsure = main && main.p10 < 0 && main.p90 > 0;
    return `${l.name} ${unsure ? 'probably ' : ''}${l.effect}. ${figures}`.trim();
  });
  if (input.by_location.length && !moved.length) places.push('No location clearly gains or loses.');

  const trust = [
    ...(input.confidence.level === 'low' ? ['This one is low-confidence.', ...input.confidence.reasons.map(sentence)] : []),
    ...(input.calibration.mape_revenue === null ? ['The model has no accuracy record on your past weeks yet.']
      : [`Over your last ${input.calibration.holdout_weeks} weeks, the model's revenue estimates were off by about `
        + `${share(input.calibration.mape_revenue)} on average.`]),
    'These are estimates in ranges, not promises.',
  ];

  return [headline, retention, places, trust].filter((p) => p.length);
}

export const templateNarrative = (input: NarrativeInput) => paragraphs(input).map((p) => p.join(' ')).join('\n\n');

export const narrativeFacts = (input: NarrativeInput): string[] => paragraphs(input).flat();
