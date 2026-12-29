// The one source for Regulars' look. Values follow Part 7.2 of the build prompt.
// Entries marked "added" are not in 7.2; README.md says why each one exists.
export const colors = {
  light: {
    paper: '#F7F5F0',
    ink: '#1A1A18',
    'ink-2': '#6B6A64',
    accent: '#C2412D',
    'on-accent': '#F7F5F0', // added
    loss: '#C2412D',
    gain: '#2F7A4B',
    range: '#D9D5CA',
    line: 'rgb(26 26 24 / 0.08)',
    wash: '#F4F1EA', // added
  },
  dark: {
    paper: '#121212',
    ink: '#EDEBE6',
    'ink-2': '#9D9B94',
    accent: '#C2412D',
    'on-accent': '#F7F5F0', // added
    loss: '#EC7A67', // added
    gain: '#62B583', // added
    range: '#3A3935',
    line: 'rgb(237 235 230 / 0.08)',
    wash: '#1D1D1C', // added
  },
} as const;

export const radius = { card: '14px', input: '10px', pill: '999px' } as const;
export const space = { unit: 8, pageMobile: 20, pageDesktop: 48 } as const;
export const type = {
  bodyPx: 17, bodyLineHeight: 1.5, labelPx: 13, headlineNumberPx: [40, 56],
  weights: { regular: 400, bold: 700 },
} as const;
export const motion = { durationMs: 200, risePx: 8, easing: 'ease-out' } as const;
export const stroke = 1.5;

const vars = (set: Record<string, string>) => Object.entries(set).map(([k, v]) => `--${k}:${v};`).join('');

/** The tokens as CSS variables. The web app puts this in its <head>. */
export const cssVariables = () =>
  `:root{color-scheme:light;${vars(colors.light)}${Object.entries(radius).map(([k, v]) => `--r-${k}:${v};`).join('')}` +
  `--dur:${motion.durationMs}ms;--rise:${motion.risePx}px}` +
  `@media (prefers-color-scheme:dark){:root{color-scheme:dark;${vars(colors.dark)}}}`;
