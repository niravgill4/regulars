import { expect, test } from 'vitest';
import { colors } from '../tokens.ts';

const luminance = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a: string, b: string) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
};

for (const mode of ['light', 'dark'] as const) {
  const c = colors[mode];
  test(`${mode}: text meets AA on the page and on washes, key numbers meet AAA`, () => {
    for (const bg of [c.paper, c.wash]) {
      for (const text of [c.ink, c['ink-2'], c.loss, c.gain]) expect(contrast(text, bg), `${text} on ${bg}`).toBeGreaterThanOrEqual(4.5);
      expect(contrast(c.ink, bg)).toBeGreaterThanOrEqual(7);
    }
    expect(contrast(c['on-accent'], c.accent)).toBeGreaterThanOrEqual(4.5);
  });
}

test('the brief\'s colors are used exactly', () => {
  expect(colors.light).toMatchObject({ paper: '#F7F5F0', ink: '#1A1A18', 'ink-2': '#6B6A64', accent: '#C2412D', gain: '#2F7A4B', range: '#D9D5CA' });
  expect(colors.dark).toMatchObject({ paper: '#121212', ink: '#EDEBE6', 'ink-2': '#9D9B94', accent: '#C2412D', range: '#3A3935' });
});
