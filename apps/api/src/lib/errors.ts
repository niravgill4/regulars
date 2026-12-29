import type { ApiError } from '@regulars/contracts';
import type { ZodType, z } from 'zod';

type Status = 400 | 401 | 403 | 404 | 409 | 413 | 415 | 429 | 500 | 503;

export class HttpError extends Error {
  constructor(
    readonly status: Status,
    readonly code: ApiError['error']['code'],
    message: string,
    readonly extra: Pick<ApiError['error'], 'fields' | 'existing_id' | 'missing'> = {},
  ) {
    super(message);
  }
}

export const notFound = (what: string) => new HttpError(404, 'not_found', `That ${what} was not found.`);
export const invalid = (fields: Record<string, string>) =>
  new HttpError(400, 'invalid_request', 'Some of the details need fixing.', { fields });

export function parse<T extends ZodType>(schema: T, value: unknown): z.output<T> {
  const result = schema.safeParse(value);
  if (result.success) return result.data;
  const fields: Record<string, string> = {};
  for (const issue of result.error.issues) {
    const keys = issue.code === 'unrecognized_keys' ? issue.keys : [issue.path.join('.') || 'body'];
    for (const key of keys) fields[key] ??= issue.code === 'unrecognized_keys' ? 'This field is not allowed.' : issue.message;
  }
  throw invalid(fields);
}
