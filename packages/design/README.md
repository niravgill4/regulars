# Design tokens
`tokens.ts` is the only place colors, radii, motion and the logo's shapes are defined. The web app turns it into CSS variables, and Tailwind classes such as `bg-paper` and `text-ink-2` read those.

This is the desktop redesign the owner approved on 2026-12-29. It replaces Part 7.2 of the build prompt.

## Rules
- One accent, orange. It marks what is selected, changed or measured: sales columns, the plan, the chosen metric. Buttons are ink, not orange.
- Green and dark red are only for gains and losses, always next to a sign or a word.
- Errors use ink, a bold line and an icon.
- No gradients, glass, emoji, shadows on content or cards inside cards. Only panels floating over the map and drawers have a shadow.
- Light only. There is no dark version of this look yet.
- Typeface: Schibsted Grotesk, shipped with the app so it works offline. Its tabular setting also widens commas and points, so `globals.css` takes only the digits from it, through the `Digits` face.
- The logo is an R whose bowl is a food truck's awning. The awning is `#E4480F` on light and `#FF5A1F` on dark. SVG files: `apps/web/public/logo.svg` and `logo-dark.svg`.
