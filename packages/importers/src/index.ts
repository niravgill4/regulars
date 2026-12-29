// Reading POS exports and the owner's own log. See README.md.
export { groupStops, type Assignment, type CardSale, type Grouped, type StopGroup } from './group.ts';
export { detect, PRESETS } from './presets/index.ts';
export type { Preset } from './presets/types.ts';
export { MAX_ROWS, readExport, UnreadableFile, type LoggedStop, type Reading, type ReadOptions, type Sale } from './read.ts';
export { STOPS_TEMPLATE } from './template.ts';
