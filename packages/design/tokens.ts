// The one source for Regulars' look: the desktop redesign the owner approved on 2026-12-29.
// It replaces the colors, type and shapes in Part 7.2 of the build prompt. README.md has the rules.
export const colors = {
  paper: '#FFFFFF',
  ink: '#15191D',
  'ink-2': '#4D555C',
  'ink-3': '#626A71',
  accent: '#D63F0A',
  'accent-ink': '#B93407',
  'accent-soft': '#F0A184',
  tint: '#FDEEE7',
  gain: '#0F6D47',
  loss: '#A3123A',
  range: '#DFE3E3',
  line: '#E3E6E6',
  'line-2': '#C8CDCF',
  wash: '#F3F5F4',
  note: '#FDF3DC',
  'note-ink': '#5D4310',
  rail: '#15191D',
  'rail-on': '#2A3036',
  'rail-ink': '#A9B1B7',
} as const;

/** The street map. Kept apart because only the map uses these. */
export const mapColors = {
  ground: '#ECEEE9', road: '#FFFFFF', roadEdge: '#D9DCD8', motorway: '#FDFAF0', motorwayEdge: '#CFCDBF',
  water: '#A5CDE0', park: '#CBDFBD', building: '#EFECE4', label: '#5C646B', labelWater: '#3F7389',
  column: '#E4480F', columnSoft: '#F0A184', truck: '#FFFFFF', truckGlass: '#20262C',
} as const;

/** The mark: an R whose bowl is a food truck's awning. */
export const logo = {
  stem: 'M9 8h13v48H9zM29.500 37H43l13 19H42z',
  awning: 'M22 8h15.500C48 8 55 14 55 23v5a5.500 5.500 0 0 1-11 0a5.500 5.500 0 0 1-11 0a5.500 5.500 0 0 1-11 0z',
  awningOnLight: '#E4480F', awningOnDark: '#FF5A1F',
} as const;

export const radius = { panel: '14px', card: '12px', input: '9px', pill: '999px' } as const;
export const motion = { durationMs: 180, risePx: 6, easing: 'ease-out' } as const;
export const stroke = 1.7;
/** Below this the rail becomes a bar at the bottom and panels stack. globals.css uses the same number. */
export const wideFrom = 820;

/** The tokens as CSS variables. The web app puts this in its <head>. */
export const cssVariables = () =>
  `:root{color-scheme:light;${Object.entries(colors).map(([k, v]) => `--${k}:${v};`).join('')}` +
  `${Object.entries(radius).map(([k, v]) => `--r-${k}:${v};`).join('')}--dur:${motion.durationMs}ms;--rise:${motion.risePx}px}`;
