// The account: what is stored, downloading it, deleting it, and what may leave the app. See docs/API.md.
import { z } from 'zod';

/** Everything must be asked for on purpose: a stray request deletes nothing. */
export const accountDelete = z.strictObject({
  confirm: z.literal(true, { error: 'Confirm that you want to delete everything.' }),
});

export const privacyPatch = z.strictObject({
  weather_lookup: z.boolean().optional(),
  ai_summaries: z.boolean().optional(),
});

export type AccountDelete = z.input<typeof accountDelete>;
export type PrivacyPatch = z.input<typeof privacyPatch>;

/** What is stored for the signed-in account, so a confirmation can say what will be lost. */
export type AccountData = {
  email: string;
  /** Business names, in the order of the vendor list. */
  businesses: string[];
  trucks: number;
  locations: number;
  stops: number;
  /** Dates of the oldest and newest stop. */
  first_stop: string | null;
  last_stop: string | null;
  /** Saved what-ifs. */
  plans: number;
  card_visits: number;
};

export type PrivacySettings = {
  /** New stops get their weather from a weather service, which is sent the rounded place and the date. */
  weather_lookup: boolean;
  /** A language model may write result summaries. It is sent worded figures and location names. */
  ai_summaries: boolean;
  /** False when the app has no language model set up, so summaries are templates either way. */
  ai_summaries_configured: boolean;
};
