import { execFile, spawn, spawnSync, type ChildProcess } from 'node:child_process';
import os from 'node:os';
import type { Billing } from '../shared/types';
import { cleanEnvironment, type Executable } from './claude';
import { codexEnvironment, CODEX_LOGIN } from './codex';
import { Failure } from './errors';
import { killTree, TASKKILL } from './process';

const MINUTES = 10;
let current: { child: ChildProcess; cancel: () => void } | null = null;

const aiOf = (exe: Executable) => (exe.home ? 'chatgpt' : 'claude');
const environment = (exe: Executable) => (exe.home ? codexEnvironment(process.env, exe.home) : cleanEnvironment(process.env));

/**
 * Opens the official Claude Code or Codex sign-in, which continues in the browser, and waits for it to finish.
 * Input and output are off: the app never sees the link, the code or the credential.
 */
export function signIn(exe: Executable, billing: Billing, minutes = MINUTES): Promise<void> {
  return new Promise((resolve, reject) => {
    if (current) return reject(new Failure('busy'));
    const child = spawn(exe.command, [...exe.before, ...(exe.home ? ['login', ...CODEX_LOGIN] : ['auth', 'login', billing === 'usage' ? '--console' : '--claudeai'])], {
      cwd: os.tmpdir(),
      env: environment(exe),
      shell: false,
      windowsHide: true,
      stdio: 'ignore',
    });
    let reason: Failure | null = null;
    const interrupt = (failure: Failure) => {
      reason ??= failure;
      killTree(child);
    };
    const timer = setTimeout(() => interrupt(new Failure('login', `Sign-in took longer than ${MINUTES} minutes and was stopped. Try again.`, aiOf(exe))), minutes * 60_000);
    current = { child, cancel: () => interrupt(new Failure('canceled')) };
    const finish = (failure: Failure | null) => {
      clearTimeout(timer);
      if (current?.child === child) current = null;
      if (failure) reject(failure);
      else resolve();
    };
    child.once('error', () => finish(new Failure('login', `Windows couldn't start ${exe.home ? 'Codex' : 'Claude Code'}. An antivirus may be blocking this file: ${exe.command}`, aiOf(exe))));
    child.once('exit', (code) => finish(reason ?? (code === 0 ? null : new Failure('login', exe.home ? `Codex closed the sign-in before it finished (exit code ${code}). Try again. You sign in through your browser, on OpenAI's website.` : `Claude Code closed the sign-in before it finished (exit code ${code}). Try again. If the browser doesn't open, run the command below in a terminal and click "Check again".`, aiOf(exe)))));
  });
}

export function cancelLogin(): void {
  current?.cancel();
}

/** Used when closing the app. */
export function endLogin(): void {
  if (current?.child.pid) spawnSync(TASKKILL, ['/PID', String(current.child.pid), '/T', '/F'], { windowsHide: true, timeout: 5000 });
}

export function signOut(exe: Executable): Promise<void> {
  return new Promise((resolve, reject) => {
    execFile(exe.command, [...exe.before, ...(exe.home ? ['logout', ...CODEX_LOGIN] : ['auth', 'logout'])], { cwd: os.tmpdir(), env: environment(exe), windowsHide: true, timeout: 20_000 }, (error) => {
      if (error) reject(exe.home ? new Failure('login', "Codex couldn't sign out. Try again.", 'chatgpt') : new Failure('login', 'Claude Code couldn\'t sign out. Try again, or run "claude auth logout" in a terminal.'));
      else resolve();
    });
  });
}
