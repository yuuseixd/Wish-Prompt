import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { LOCALE } from '../shared/text';
import type { Account } from '../shared/types';
import { Failure } from './errors';
import { claudeModelName } from './model';
import { run } from './process';
import { isValid } from './schema';
import { READ_DENIED } from './sensitive';

/** With no choice from the person, Claude Code uses the account's default model. */
export const DEFAULT_MODEL = 'default';

/** In tests, `prefixArgs` points to the script that simulates Claude Code. */
export interface Executable {
  command: string;
  before: string[];
  /** What the person chose in Claude Code or Codex. Missing: the default of each one. */
  model?: string;
  /** The person agreed to pay as they go. Without this, an API key is refused, so nobody with a subscription is billed by mistake. */
  acceptsUsage?: boolean;
  /** When it is Codex: a folder just for the app, with the ChatGPT sign-in kept apart from the one used in other programs. */
  home?: string;
}

export function locateClaude(env: NodeJS.ProcessEnv = process.env, home = os.homedir()): Executable {
  const pathValue = Object.entries(env).find(([k]) => k.toUpperCase() === 'PATH')?.[1] ?? '';
  const folders = pathValue.split(path.delimiter).map((p) => p.trim().replace(/^"|"$/g, '')).filter((p) => path.isAbsolute(p));
  folders.push(path.join(home, '.local', 'bin'));
  const exe = folders.map((p) => path.join(p, 'claude.exe')).find((p) => fs.existsSync(p));
  if (exe) return { command: exe, before: [] };
  if (folders.some((p) => fs.existsSync(path.join(p, 'claude.cmd')))) {
    throw new Failure(
      'not_installed',
      'Claude Code was installed through npm on this PC (claude.cmd), and the app can\'t start that version safely. Install the Windows version with the command below and click "Check again".',
    );
  }
  throw new Failure('not_installed');
}

/** Removes credentials that would override the subscription and variables inherited from another Claude Code session. */
export function cleanEnvironment(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  return Object.fromEntries(
    Object.entries(env).filter(([k]) => /^CLAUDE_CONFIG_DIR$/i.test(k) || !/^(ANTHROPIC_|CLAUDE)/i.test(k)),
  );
}

// Read rules also apply to Grep and Glob. Claude Code ignores Grep(...) rules.
export function buildArgs(o: { model?: string; effort: string; schema: object; instructionsFile: string; allowedTools: string }): string[] {
  return [
    '-p',
    '--model', o.model ?? DEFAULT_MODEL,
    '--effort', o.effort,
    '--safe-mode',
    '--restricted',
    '--strict-mcp-config',
    '--tools', o.allowedTools,
    '--permission-mode', 'dontAsk',
    '--permission-prompts', 'none',
    '--no-session-persistence',
    // stream-json rather than json: it shows which credential was used and reports retries right away.
    '--output-format', 'stream-json', '--verbose',
    '--json-schema', JSON.stringify(o.schema),
    '--append-system-prompt-file', o.instructionsFile,
    '--disallowedTools', 'mcp__*', ...READ_DENIED.map((p) => `Read(${p})`),
  ];
}

interface Status {
  loggedIn?: boolean;
  authMethod?: string;
  subscriptionType?: string | null;
}

function readStatus(stdout: string): Status | null {
  try {
    return JSON.parse(stdout) as Status | null;
  } catch {
    return null;
  }
}

/** The status also carries email and organization. The app only reads the sign-in method and the plan. */
export function verifyLogin(exe: Executable, env: NodeJS.ProcessEnv = process.env): Promise<Account> {
  const model = exe.model ? claudeModelName(exe.model) : null;
  return new Promise((resolve, reject) => {
    execFile(
      exe.command,
      [...exe.before, 'auth', 'status'],
      { cwd: os.tmpdir(), env: cleanEnvironment(env), windowsHide: true, timeout: 20_000 },
      // When signed out the exit code is 1, but the JSON still comes.
      (_error, stdout) => {
        const status = readStatus(stdout);
        if (!status) reject(new Failure('other', 'Claude Code didn\'t report whether you are signed in. Run "claude auth status" in a terminal to see why.'));
        else if (!status.loggedIn) reject(new Failure('signed_out'));
        else if (status.authMethod === 'claude.ai') resolve({ billing: 'subscription', plan: status.subscriptionType ?? null, model });
        else if (exe.acceptsUsage) resolve({ billing: 'usage', plan: null, model });
        else reject(new Failure('api_key'));
      },
    );
  });
}

interface HookEvent {
  type?: string;
  subtype?: string;
  apiKeySource?: string;
  model?: string;
  attempt?: number;
  error?: string;
  error_status?: number | null;
  api_error_status?: number | null;
  usage_limit?: { resets_at?: number };
  rate_limit_info?: { status?: string; resetsAt?: number };
  message?: { model?: string };
  is_error?: boolean;
  result?: string;
  structured_output?: unknown;
}

function limitFailure(resetsOn: number | undefined, text: string): Failure {
  if (resetsOn) {
    const when = new Intl.DateTimeFormat(LOCALE, { weekday: 'long', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
    return new Failure('limit', `Your limit resets on ${when.format(resetsOn * 1000)}. Your request is still here.`);
  }
  const reported = /resets\s+([^\n·]+)/i.exec(text)?.[1]?.trim();
  return new Failure('limit', reported ? `Reset time reported by Claude: ${reported}. Your request is still here.` : undefined);
}

/** Turns a Claude Code failure into an error for the screen. `subtype` is ignored: it says "success" even on error. */
function classify(category: string | undefined, status: number | null | undefined, text: string, resetsOn?: number): Failure {
  if (resetsOn || category === 'rate_limit' || status === 429 || /hit your .*limit/i.test(text)) return limitFailure(resetsOn, text);
  if (category === 'authentication_failed' || category === 'oauth_org_not_allowed' || status === 401 || /not logged in|login expired|run \/login/i.test(text)) {
    return new Failure('signed_out');
  }
  if (/does not support this model/i.test(text)) return new Failure('outdated');
  if (['model_not_found', 'overloaded', 'server_error'].includes(category ?? '') || status === 404 || (status ?? 0) >= 500 || /selected model|overloaded/i.test(text)) {
    return new Failure('model');
  }
  if (/unable to connect|connection error|ENOTFOUND|ECONNREFUSED|ECONNRESET|ETIMEDOUT/i.test(text)) return new Failure('network');
  const summary = text.replace(/\s+/g, ' ').trim().slice(0, 200);
  return new Failure('other', summary ? `Claude Code replied: ${summary}` : 'Claude Code closed without replying. Try again.');
}

/** One name may carry the date or the context size, and the other may not. */
const sameModel = (a: string, b: string) => {
  const [x, y] = [a, b].map((m) => m.replace(/\[.*$|-\d{8}$/g, ''));
  return x === y;
};

export interface Execution {
  exe: Executable;
  /** Null when there is no project: the AI opens in an empty folder. */
  folder: string | null;
  instructions: string;
  input: string;
  schema: object;
  effort: string;
  /** Read-only tools: Read, Glob and Grep. Empty turns all of them off. */
  allowedTools: string;
  minutes: number;
  signal: AbortSignal;
}

export async function runClaude(o: Execution): Promise<unknown> {
  const temporary = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'wish-prompt-'));
  try {
    const instructionsFile = path.join(temporary, 'instructions.md');
    await fs.promises.writeFile(instructionsFile, o.instructions, 'utf8');
    const empty = path.join(temporary, 'empty');
    await fs.promises.mkdir(empty);
    return await converse(o, o.folder ?? empty, buildArgs({ model: o.exe.model, effort: o.effort, schema: o.schema, instructionsFile, allowedTools: o.allowedTools }));
  } finally {
    await fs.promises.rm(temporary, { recursive: true, force: true, maxRetries: 3 }).catch(() => undefined);
  }
}

function converse(o: Execution, folder: string, args: string[]): Promise<unknown> {
  let final: HookEvent | null = null;
  let category: string | undefined;
  let resetsOn: number | undefined;
  let model = '';
  return run<HookEvent>({
    command: o.exe.command,
    args: [...o.exe.before, ...args],
    cwd: folder,
    env: cleanEnvironment(process.env),
    input: o.input,
    minutes: o.minutes,
    signal: o.signal,
    handle(e, interrupt) {
      if (e.type === 'system' && e.subtype === 'init') {
        if (e.apiKeySource !== 'none' && !o.exe.acceptsUsage) interrupt(new Failure('api_key'));
        model = e.model ?? '';
      } else if (e.type === 'system' && e.subtype === 'api_retry') {
        // Claude Code retries up to 10 times, for more than a minute. Whatever can't fix itself stops early.
        const attempt = e.attempt ?? 0;
        if (e.usage_limit) interrupt(limitFailure(e.usage_limit.resets_at, ''));
        else if (attempt >= 2 && (e.error === 'authentication_failed' || e.error_status === 401)) interrupt(new Failure('signed_out'));
        else if (attempt >= 4 && e.error_status === null) interrupt(new Failure('network'));
      } else if (e.type === 'rate_limit_event') {
        resetsOn = e.rate_limit_info?.status === 'rejected' ? e.rate_limit_info.resetsAt : undefined;
      } else if (e.type === 'assistant') {
        if (e.error) category = e.error;
        const usedModel = e.message?.model;
        if (usedModel && usedModel !== '<synthetic>' && !sameModel(usedModel, model)) interrupt(new Failure('model'));
      } else if (e.type === 'result') {
        final = e;
      }
    },
    conclude(code, stderr) {
      if (!final || final.is_error !== false || code !== 0) throw classify(category, final?.api_error_status, final?.result ?? stderr, resetsOn);
      if (!isValid(o.schema, final.structured_output ?? null)) throw new Failure('invalid_answer');
      return final.structured_output;
    },
    notOpened: (disappeared) => (disappeared ? new Failure('not_installed') : new Failure('other', "Windows couldn't start Claude Code.")),
  });
}
