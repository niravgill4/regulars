// The engine on your own computer: a Python process per request. The web build uses hosted.ts.
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { EngineError, engineFailure, type Engine } from './types.ts';

export { EngineError, type Engine };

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
      reject(engineFailure(body));
    });
    child.stdin.end(JSON.stringify(request));
  });
}
