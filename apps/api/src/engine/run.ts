// The one door to the forecast engine: JSON in, JSON out (docs/FORECAST.md). Locally it starts
// Python. A hosted build can replace localEngine with a call to a Python function.
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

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

const PACKAGE = fileURLToPath(new URL('../../../../packages/forecast', import.meta.url));

export function localEngine({ command = 'uv', args = ['run', '--frozen', 'python', '-m', 'regulars_forecast'],
  cwd = PACKAGE, timeoutMs = 5 * 60_000 } = {}): Engine {
  return (request) => new Promise((resolve, reject) => {
    // Its own process group, so a time limit stops Python too and not only the uv that started it.
    const child = spawn(command, args, { cwd, stdio: ['pipe', 'pipe', 'ignore'], detached: process.platform !== 'win32' });
    const chunks: Buffer[] = [];
    let late = false;
    const timer = setTimeout(() => {
      late = true;
      try {
        process.kill(-child.pid!, 'SIGKILL');
      } catch {
        child.kill('SIGKILL'); // Windows has no process groups.
      }
    }, timeoutMs);
    child.on('error', () => {
      clearTimeout(timer);
      reject(new EngineError('unavailable', 'The forecast engine could not be started.'));
    });
    child.stdout.on('data', (chunk: Buffer) => chunks.push(chunk));
    child.stdin.on('error', () => {}); // The exit code below says what happened.
    child.on('close', (code) => {
      clearTimeout(timer);
      if (late) return reject(new EngineError('failed', 'The forecast engine took too long.'));
      let body: any;
      try {
        body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      } catch {
        return reject(new EngineError('failed', `The forecast engine stopped without an answer (exit ${code}).`));
      }
      if (code === 0) return resolve(body);
      const error = body?.error ?? {};
      const known = error.code === 'not_enough_data' || error.code === 'invalid_change';
      reject(new EngineError(known ? error.code : 'failed', known ? error.message : 'The forecast engine could not read the request.',
        { index: error.index, missing: error.missing }));
    });
    child.stdin.end(JSON.stringify(request));
  });
}
