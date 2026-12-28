import { execFile, spawn, spawnSync, type ChildProcess, type ChildProcessWithoutNullStreams } from 'node:child_process';
import path from 'node:path';
import { Failure } from './errors';

export const TASKKILL = path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'taskkill.exe');
let currentChild: ChildProcess | null = null;

export function killTree(child: ChildProcess): void {
  if (!child.pid || child.exitCode !== null) return;
  execFile(TASKKILL, ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true }, (error) => {
    if (error) child.kill();
  });
}

/** Used when closing the app: waits for the process tree to end. */
export function shutDownOnQuit(): void {
  if (currentChild?.pid && currentChild.exitCode === null) {
    spawnSync(TASKKILL, ['/PID', String(currentChild.pid), '/T', '/F'], { windowsHide: true, timeout: 5000 });
  }
}

export interface ProcessInfo<HookEvent> {
  command: string;
  args: string[];
  cwd: string;
  env: NodeJS.ProcessEnv;
  input: string;
  minutes: number;
  signal: AbortSignal;
  /** Receives every JSON line of the output. `interrupt` ends everything with that failure. */
  handle(event: HookEvent, interrupt: (failure: Failure) => void): void;
  /** Called at the end if nothing interrupted. Throws Failure when the answer is no good. */
  conclude(code: number | null, stderr: string): unknown;
  /** Failures for when the program is gone and for when Windows can't open it. */
  notOpened(disappeared: boolean): Failure;
}

/** Runs a program that answers in JSON lines, with cancellation and a time limit. */
export function run<HookEvent>(o: ProcessInfo<HookEvent>): Promise<unknown> {
  return new Promise((resolve, reject) => {
    if (o.signal.aborted) return reject(new Failure('canceled'));

    let child: ChildProcessWithoutNullStreams;
    try {
      child = spawn(o.command, o.args, { cwd: o.cwd, env: o.env, shell: false, windowsHide: true });
    } catch {
      return reject(o.notOpened(false));
    }
    currentChild = child;

    let reason: Failure | null = null;
    let stderr = '';
    let rest = '';
    let finished = false;
    let waiting: NodeJS.Timeout | undefined;

    const finish = (code: number | null) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      clearTimeout(waiting);
      o.signal.removeEventListener('abort', onCancel);
      if (currentChild === child) currentChild = null;
      if (reason) return reject(reason);
      try {
        resolve(o.conclude(code, stderr));
      } catch (e) {
        reject(e);
      }
    };

    const interrupt = (failure: Failure) => {
      if (reason || finished) return;
      reason = failure;
      killTree(child);
      // Only frees the screen after the process ends, with a ceiling so it can't hang.
      waiting = setTimeout(() => finish(null), 5000);
    };

    const onCancel = () => interrupt(new Failure('canceled'));
    o.signal.addEventListener('abort', onCancel, { once: true });
    const timer = setTimeout(
      () => interrupt(new Failure('timeout', (o.minutes === 1 ? 'It took longer than 1 minute and was stopped. Your request is still here.' : `It took longer than ${o.minutes} minutes and was stopped. Your request is still here.`))),
      o.minutes * 60_000,
    );

    const handleLine = (line: string) => {
      if (!line.trim()) return;
      let event: unknown;
      try {
        event = JSON.parse(line);
      } catch {
        return;
      }
      if (event && typeof event === 'object') o.handle(event as HookEvent, interrupt);
    };

    child.stdout.setEncoding('utf8').on('data', (part: string) => {
      const lines = (rest + part).split('\n');
      rest = lines.pop() ?? '';
      lines.forEach(handleLine);
    });
    child.stderr.setEncoding('utf8').on('data', (part: string) => {
      stderr = (stderr + part).slice(-2000);
    });
    child.on('error', (error: NodeJS.ErrnoException) => {
      reason ??= o.notOpened(error.code === 'ENOENT');
      finish(null);
    });
    child.on('close', (code) => {
      handleLine(rest);
      finish(code);
    });
    // If the process dies before reading everything, the useful error arrives through the close event.
    child.stdin.on('error', () => undefined);
    child.stdin.end(o.input, 'utf8');
  });
}
