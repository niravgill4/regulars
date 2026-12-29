// What one point-of-sale export looks like. One file per system sits next to this one.
import type { DateOrder, ImportField, ImportFormat, ImportKind } from '@regulars/contracts';

export type Preset = {
  format: ImportFormat;
  kind: ImportKind;
  /** Headings only this export has. A file with all of any one set is taken to be it. Lower case. */
  signatures: string[][];
  /** For each field, the headings that can hold it, best first. Lower case. */
  columns: Partial<Record<ImportField, string[]>>;
  /** The order to assume when no date in the file settles it. */
  dateOrder?: DateOrder;
  /** Rows to leave out. `values` are lower case and match the whole cell. */
  skip?: { headings: string[]; values: string[]; reason: string }[];
  /** Rows that give money back, so their amount counts against the day. `values` are lower case. */
  refunds?: { headings: string[]; values: string[] };
};
