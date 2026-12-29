// A quick engine call made while the owner waits, with its failures turned into API errors.
import { EngineError } from '../engine/types.ts';
import { HttpError, invalid } from '../lib/errors.ts';
import type { AppDeps } from './context.ts';

export async function askEngine({ engine }: AppDeps, request: Record<string, unknown>) {
  try {
    return await engine(request);
  } catch (error) {
    if (!(error instanceof EngineError)) throw error;
    if (error.code === 'invalid_change') throw invalid({ [`changes.${error.detail.index ?? 0}`]: error.message });
    console.error('Engine call failed:', error.code);
    throw new HttpError(503, 'engine_unavailable', 'The forecast engine is not available. Please try again.');
  }
}
