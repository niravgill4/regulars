// Shared rules for records created with a client-chosen id.
import { createHash } from 'node:crypto';
import { HttpError } from './errors.ts';

const canonical = (value: unknown): string =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? `{${Object.entries(value).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, v]) => `${JSON.stringify(k)}:${canonical(v)}`).join(',')}}`
    : JSON.stringify(value);

export const hashCreate = (body: unknown) => createHash('sha256').update(canonical(body)).digest('hex');

export const idConflict = () => new HttpError(409, 'id_conflict', 'That id is already used by a different record.');

/**
 * A create that was already applied returns the stored record, so an offline queue can resend safely.
 * The same id with different content is a conflict.
 */
export function replayed<T extends { create_hash: string; vendor_id?: string }>(existing: T | undefined, hash: string, vendorId?: string): T | undefined {
  if (!existing) return undefined;
  if (existing.create_hash === hash && existing.vendor_id === vendorId) return existing;
  throw idConflict();
}

export function publicRow<T extends { create_hash: string }>(row: T): Omit<T, 'create_hash'> {
  const { create_hash: _, ...rest } = row;
  return rest;
}
