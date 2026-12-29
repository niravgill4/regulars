# Design tokens
`tokens.ts` is the only place colors, radii, spacing and motion are defined. The web app turns it into CSS variables, and Tailwind classes such as `bg-paper` and `text-ink-2` read those.

## Added to Part 7.2
- `loss` and `gain` in dark mode. The brief's red and green reach only about 3.6:1 on `#121212`, below its own 4.5:1 rule, so text uses lighter versions. The red button keeps the brief's red.
- `on-accent`: the light background color, used as text on the red button.
- `wash`: a small surface change for pressed and selected areas, which the brief allows in place of a border.

## Rules
- Red is for the primary action and for losses. Errors use ink, a bold line and an icon, not red.
- Typeface: Hanken Grotesk, regular and bold, shipped with the app so it works offline. Its figures are all one width by default and its zero is plain, which keeps large sums easy to read.
