// Shared by the other contract files.
import { z } from 'zod';

export const localDate = z.iso.date();
export const localTime = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use a 24-hour time like 11:30.');
