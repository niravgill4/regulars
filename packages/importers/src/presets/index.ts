import type { ImportFormat } from '@regulars/contracts';
import { clover } from './clover.ts';
import { generic } from './generic.ts';
import { square } from './square.ts';
import { stops } from './stops.ts';
import { sumup } from './sumup.ts';
import { toast } from './toast.ts';
import type { Preset } from './types.ts';

/** Checked in this order, so the narrower signatures come first. */
const ORDER: Preset[] = [square, toast, clover, sumup, stops];

export const PRESETS: Record<ImportFormat, Preset> = { square, toast, clover, sumup, stops, generic };

export function detect(headings: string[]): Preset {
  const have = new Set(headings.map((h) => h.trim().toLowerCase()));
  return ORDER.find((p) => p.signatures.some((s) => s.every((h) => have.has(h)))) ?? generic;
}
