import { describe, expect, it } from 'vitest';
import { unknownNumbers } from '../src/narrative/check.ts';
import { narrativeFacts, templateNarrative, type NarrativeInput } from '../src/narrative/facts.ts';
import { llmFromEnv } from '../src/narrative/llm.ts';
import { writeNarrative } from '../src/narrative/write.ts';

const r = (p10: number, p50: number, p90: number) => ({ p10, p50, p90 });

const input = (over: Partial<NarrativeInput> = {}): NarrativeInput => ({
  currency: 'USD',
  summary: ['Move Thursday from Pier 39 Taproom to Office Park, 11:30 to 14:00'],
  delta: {
    revenue_cents: r(-18_000, -4_000, 6_000), orders: r(-3, -1, 1),
    retention: { '4': r(-0.04, -0.02, 0), '12': r(-0.06, -0.03, 0.01) },
  },
  by_location: [
    { name: 'Office Park', revenue_cents: r(2_000, 9_000, 15_000), orders: r(1, 5, 9), effect: 'gains' },
    { name: 'Pier 39 Taproom', revenue_cents: r(-21_000, -13_000, -7_000), orders: r(-12, -8, -4), effect: 'loses' },
  ],
  confidence: { level: 'low', reasons: ['You have never logged a stop at Office Park, so it is judged from your other stops.'] },
  calibration: { holdout_weeks: 8, mape_revenue: 0.12, coverage_p10_p90: 0.875 },
  ...over,
});

const names = ['Office Park', 'Pier 39 Taproom'];

describe('number check', () => {
  const facts = narrativeFacts(input());

  it('passes text that only copies the figures', () => {
    const text = 'Weekly revenue could change by −$180 to +$60, most likely −$40. Regular visits: −3 to +1.';
    expect(unknownNumbers(text, facts, names)).toEqual([]);
  });

  it.each([
    ['a made-up figure', 'You could lose $55 a week.', '$55'],
    ['a flipped sign', 'Revenue may rise by +$40.', '+$40'],
    ['a dropped sign', 'Revenue may change by $40.', '$40'],
    ['a rounded figure', 'About −$50 a week.', '−$50'],
    ['a spelled-out number', 'You might lose a dozen orders.', 'dozen'],
    ['a percent that is only a count', 'About 3% fewer.', '3%'],
  ])('rejects %s', (_, text, expected) => {
    expect(unknownNumbers(text, facts, names)).toContain(expected);
  });

  it.each([
    ['thousands shorthand', 'You could lose −$180k a week.'],
    ['billions', 'You could lose −$180 billion a week.'],
    ['vague amounts', 'Sales could halve.'],
    ['vague counts', 'Hundreds fewer visits.'],
    ['a multiple', 'Visits could rise −3x.'],
    ['a sign split off by letters', 'Revenue may change by +kr 180.'],
  ])('rejects %s', (_, text) => {
    expect(unknownNumbers(text, facts, names)).not.toEqual([]);
  });

  it('does not let a location name hide digits inside a number', () => {
    expect(unknownNumbers('Change: −$1800.', facts, [...names, '0'])).toEqual(['−$1800']);
  });

  it.each(['SEK', 'DKK', 'PLN', 'ZAR', 'HUF', 'BRL', 'CHF', 'JPY', 'GBP'])('keeps the sign with %s amounts', (currency) => {
    const data = input({ currency });
    const lines = narrativeFacts(data);
    const loss = lines.join(' ').match(/\u2212[^\d]*180/)![0];
    expect(unknownNumbers(`Change: ${loss}.`, lines, names)).toEqual([]);
    expect(unknownNumbers(`Change: ${loss.replace('\u2212', '+')}.`, lines, names)).not.toEqual([]);
  });

  it('allows digits that are part of a location name', () => {
    expect(unknownNumbers('Pier 39 Taproom loses the most.', facts, names)).toEqual([]);
  });
});

describe('template', () => {
  it.each([
    ['everything', input()],
    ['no sales figures', input({ delta: { ...input().delta, revenue_cents: null }, by_location: [] })],
    ['a single location', input({
      delta: { ...input().delta, retention: { '4': null, '12': null } }, by_location: [],
    })],
    ['no accuracy record, normal confidence', input({
      confidence: { level: 'normal', reasons: [] },
      calibration: { holdout_weeks: 0, mape_revenue: null, coverage_p10_p90: null },
    })],
    ['other currency', input({ currency: 'EUR' })],
  ])('passes its own number check with %s', (_, data) => {
    const text = templateNarrative(data);
    expect(unknownNumbers(text, narrativeFacts(data), names)).toEqual([]);
    const paragraphs = text.split('\n\n');
    expect(paragraphs.length).toBeGreaterThanOrEqual(2);
    expect(paragraphs.length).toBeLessThanOrEqual(4);
  });

  it('says probably when a place could go either way', () => {
    const data = input({ by_location: [{ name: 'Office Park', revenue_cents: r(-400, 4_000, 10_500), orders: null, effect: 'gains' }] });
    expect(templateNarrative(data)).toContain('Office Park probably gains.');
    expect(templateNarrative(input())).toContain('Office Park gains.');
  });

  it('puts what happens to regulars next to changing nothing, not as a share near 100%', () => {
    expect(templateNarrative(input())).toContain('After 12 weeks, 6 fewer to 1 more of every 100 regulars would still be coming than without the change, most likely 3 fewer.');
    const none = input({ delta: { ...input().delta, retention: { '4': null, '12': r(-0.004, 0, 0.001) } } });
    expect(templateNarrative(none)).toContain('about as many regulars would still be coming');
  });

  it('calls orders orders, and rounds both ends of a range alike', () => {
    const text = templateNarrative(input({ delta: { ...input().delta, revenue_cents: r(-2_457, 20_624, 32_350), orders: r(-21.2, -11.2, -2.6) } }));
    expect(text).toContain('Orders a week could change by \u221221 to \u22123, most likely \u221211.');
    expect(text).not.toMatch(/visits/);
  });

  it('shows ranges, not single figures', () => {
    expect(templateNarrative(input())).toContain('−$180 to +$60');
  });
});

describe('writing', () => {
  const good = 'Weekly revenue could change by −$180 to +$60, most likely −$40.\n\nThe move is a rough estimate.';

  it('keeps a model summary that passes', async () => {
    const out = await writeNarrative(async () => good, input(), names);
    expect(out).toEqual({ text: good, source: 'llm' });
  });

  it('asks again once, then falls back to the template', async () => {
    const asked: string[] = [];
    const out = await writeNarrative(async (_, user) => { asked.push(user); return 'You will lose $999.'; }, input(), names);
    expect(asked).toHaveLength(2);
    expect(asked[1]).toContain('$999');
    expect(out).toEqual({ text: templateNarrative(input()), source: 'template' });
  });

  it('uses the second try when it passes', async () => {
    const answers = ['You will lose $999.', good];
    const out = await writeNarrative(async () => answers.shift()!, input(), names);
    expect(out.source).toBe('llm');
  });

  it.each<[string, () => Promise<string>]>([
    ['fails', async () => { throw new Error('timeout'); }], ['says nothing', async () => '  '],
    ['rambles', async () => Array(6).fill('Words.').join('\n\n')],
  ])('uses the template when the model %s', async (_, llm) => {
    expect((await writeNarrative(llm, input(), names)).source).toBe('template');
  });

  it('uses the template without a model', async () => {
    expect((await writeNarrative(null, input(), names)).source).toBe('template');
  });
});

describe('model settings', () => {
  it('is off without both a key and a model name', () => {
    expect(llmFromEnv({})).toBeNull();
    expect(llmFromEnv({ LLM_API_KEY: 'k' })).toBeNull();
  });

  it('refuses to send a key over plain http to another computer', () => {
    expect(() => llmFromEnv({ LLM_API_KEY: 'k', LLM_MODEL_NAME: 'm', LLM_BASE_URL: 'http://example.com/v1' })).toThrow(/https/);
  });

  it('calls an OpenAI-compatible endpoint', async () => {
    const sent: { url: string; init: RequestInit }[] = [];
    const llm = llmFromEnv({ LLM_API_KEY: 'k', LLM_MODEL_NAME: 'm', LLM_BASE_URL: 'https://llm.example/v1/' },
      (async (url: string, init: RequestInit) => {
        sent.push({ url, init });
        return Response.json({ choices: [{ message: { content: 'Hello.' } }] });
      }) as typeof fetch)!;
    expect(await llm('rules', 'facts')).toBe('Hello.');
    expect(sent[0]!.url).toBe('https://llm.example/v1/chat/completions');
    expect((sent[0]!.init.headers as Record<string, string>).authorization).toBe('Bearer k');
    expect(JSON.parse(sent[0]!.init.body as string)).toMatchObject({
      model: 'm', messages: [{ role: 'system', content: 'rules' }, { role: 'user', content: 'facts' }],
    });
  });

  it('fails on an error answer', async () => {
    const llm = llmFromEnv({ LLM_API_KEY: 'k', LLM_MODEL_NAME: 'm' },
      (async () => new Response('no', { status: 500 })) as typeof fetch)!;
    await expect(llm('a', 'b')).rejects.toThrow(/500/);
  });
});
