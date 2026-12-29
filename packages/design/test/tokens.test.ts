import { expect, test } from 'vitest';
import { colors as c, mapColors } from '../tokens.ts';

const luminance = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a: string, b: string) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
};

test('text meets AA wherever it is used, and key numbers meet AAA', () => {
  for (const bg of [c.paper, c.wash, c.tint]) {
    for (const text of [c.ink, c['ink-2'], c['ink-3'], c['accent-ink'], c.gain, c.loss]) expect(contrast(text, bg), `${text} on ${bg}`).toBeGreaterThanOrEqual(4.5);
    expect(contrast(c.ink, bg)).toBeGreaterThanOrEqual(7);
  }
  for (const [text, bg] of [[c.paper, c.ink], [c.paper, c.accent], [c['note-ink'], c.note], [c['rail-ink'], c.rail], [c.paper, c['rail-on']], [mapColors.label, mapColors.road]] as const) {
    expect(contrast(text, bg), `${text} on ${bg}`).toBeGreaterThanOrEqual(4.5);
  }
});

test('marks that carry meaning stand out from the page', () => {
  for (const mark of [c.accent, c.ink, c['ink-3']]) expect(contrast(mark, c.paper)).toBeGreaterThanOrEqual(3);
});
