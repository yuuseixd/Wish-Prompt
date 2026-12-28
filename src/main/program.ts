import { execFile } from 'node:child_process';
import os from 'node:os';
import type { Ai } from '../shared/types';
import type { Executable } from './claude';
import { Failure } from './errors';

export const PROGRAMS: Record<Ai, string> = { claude: 'Claude Code', chatgpt: 'Codex' };

export const readVersion = (output: string) => /\b\d+\.\d+\.\d+/.exec(output)?.[0] ?? null;
export const isBefore = (a: string, b: string) => a.localeCompare(b, 'en', { numeric: true }) < 0;

export interface ProgramAnswer {
  stdout: string;
  stderr: string;
  /** Why the program ended badly. Null when it ended well. */
  problem: string | null;
}

/** A short question that never reaches the AI, such as the version. */
export function askProgram(exe: Executable, args: string[], env: NodeJS.ProcessEnv): Promise<ProgramAnswer> {
  return new Promise((resolve) => {
    const failed = (e: { code?: unknown; killed?: boolean }) => (e.killed ? 'No answer in 20 seconds' : typeof e.code === 'number' ? `Exit code ${e.code}` : `Windows error ${String(e.code)}`);
    try {
      execFile(exe.command, [...exe.before, ...args], { cwd: os.tmpdir(), env, windowsHide: true, timeout: 20_000, maxBuffer: 32_000_000 }, (error, stdout, stderr) => resolve({ stdout, stderr, problem: error && failed(error) }));
    } catch (e) {
      // A damaged file or one made for another processor fails before it even starts.
      resolve({ stdout: '', stderr: '', problem: failed(e as NodeJS.ErrnoException) });
    }
  });
}

/** The version, or the reason why this program will not do. */
export function requireVersion(ai: Ai, exe: Executable, { stdout, problem }: ProgramAnswer, minimum: string, updateCommand?: string): string {
  const name = PROGRAMS[ai];
  const version = readVersion(stdout);
  if (!version) {
    throw new Failure('unusable', `${name} didn't answer when the app asked for its version. The installation may be damaged, or an antivirus may be blocking this file: ${exe.command}. Install it again with the command below and click "Check again".`, ai).note(problem);
  }
  if (isBefore(version, minimum)) {
    throw new Failure('outdated', `This PC has ${name} ${version}, and the app needs ${minimum} or newer. Update it with the command below and click "Check again". It is at ${exe.command}`, ai, updateCommand);
  }
  return version;
}

/** What the program said when it ended badly, once no known reason matched. */
export function unknownFailure(ai: Ai, text: string, code?: number | null): Failure {
  const name = PROGRAMS[ai];
  const refused = /(?:unknown option|unexpected argument) '([^']{1,60})'/i.exec(text)?.[1];
  if (refused) return new Failure('unusable', `This ${name} doesn't accept the option ${refused}, which the app needs. Look for a new version of Wish Prompt, or update ${name} with the command below.`, ai);
  // Codex prints warnings before the error, and they would hide it.
  const lines = text.split('\n').filter((l) => l.trim());
  const errors = lines.filter((l) => !/^\s*warning\b/i.test(l));
  const summary = (errors.length ? errors : lines).join(' ').replace(/\s+/g, ' ').trim().slice(0, 300);
  if (summary) return new Failure('program', `${name} said: ${summary}`, ai);
  return new Failure('program', `It gave no reason${typeof code === 'number' ? ` (exit code ${code})` : ''}. Open ${name} in a terminal to see whether it works there, and try again.`, ai);
}

/** Says which program failed, so whoever helps doesn't have to guess. */
export function aboutProgram(e: unknown, ai: Ai, exe: Executable, version: string, model: string | undefined): unknown {
  if (!(e instanceof Failure)) return e;
  // The others already say everything, such as signing in or waiting for the limit.
  if (!['program', 'unusable', 'model', 'network', 'timeout', 'invalid_answer'].includes(e.error.kind)) delete e.error.details;
  else e.note(`${PROGRAMS[ai]} ${version}`, exe.command, `Model: ${model ?? "the account's default"}`);
  return e;
}
