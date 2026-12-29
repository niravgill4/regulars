// What the API asks of the forecast engine: JSON in, JSON out (docs/FORECAST.md). On your own
// computer it is a Python process (run.ts); on the web, a private Python service (hosted.ts).
export type Engine = (request: Record<string, unknown>) => Promise<any>;

export class EngineError extends Error {
  constructor(
    readonly code: 'not_enough_data' | 'invalid_change' | 'unavailable' | 'failed',
    message: string,
    readonly detail: { index?: number; missing?: { weeks: number; stops: number } } = {},
  ) {
    super(message);
  }
}

/** The engine's own error answer. Only the reasons meant for the owner are passed on. */
export function engineFailure(body: any) {
  const error = body?.error ?? {};
  const known = error.code === 'not_enough_data' || error.code === 'invalid_change';
  return new EngineError(known ? error.code : 'failed', known ? error.message : 'The forecast engine could not read the request.',
    { index: error.index, missing: error.missing });
}
