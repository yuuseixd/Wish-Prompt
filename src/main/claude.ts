import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { LOCALE } from '../shared/text';
import type { Account } from '../shared/types';
import { Failure } from './errors';
import { claudeModelName } from './model';
import { run } from './process';
import { aboutProgram, askProgram, requireVersion, unknownFailure } from './program';
import { isValid } from './schema';
import { READ_DENIED } from './sensitive';

/** With no choice from the person, Claude Code uses the account's default model. */
export const DEFAULT_MODEL = 'default';

/** --permission-prompts came in 2.1.259, but only from 2.1.295 on do --restricted and --tools hold for every built-in tool. */
const MINIMUM_VERSION = '2.1.295';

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

/** Checks that this Claude Code will do, before asking it anything else: an old one would take unknown words as a request. */
const checkClaude = async (exe: Executable, env: NodeJS.ProcessEnv) => requireVersion('claude', exe, await askProgram(exe, ['--version'], cleanEnvironment(env)), MINIMUM_VERSION, /[\\/]WinGet[\\/]/i.test(exe.command) ? 'winget upgrade Anthropic.ClaudeCode' : undefined);

/** The status also carries email and organization. The app only reads the sign-in method and the plan. */
export async function verifyLogin(exe: Executable, env: NodeJS.ProcessEnv = process.env): Promise<Account> {
  const model = exe.model ? claudeModelName(exe.model) : null;
  const version = await checkClaude(exe, env);
  // When signed out the exit code is 1, but the JSON still comes.
  const { stdout, problem } = await askProgram(exe, ['auth', 'status'], cleanEnvironment(env));
  const status = readStatus(stdout);
  if (!status) throw new Failure('unusable', 'Claude Code didn\'t report whether you are signed in. Run the command below in a terminal to see why, and click "Check again".', 'claude', 'claude auth status').note(problem, `Claude Code ${version}`, exe.command);
  if (!status.loggedIn) throw new Failure('signed_out');
  if (status.authMethod === 'claude.ai') return { billing: 'subscription', plan: status.subscriptionType ?? null, model };
  if (exe.acceptsUsage) return { billing: 'usage', plan: null, model };
  throw new Failure('api_key');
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
function classify(category: string | undefined, status: number | null | undefined, text: string, code: number | null, resetsOn?: number): Failure {
  if (resetsOn || category === 'rate_limit' || status === 429 || /hit your .*limit/i.test(text)) return limitFailure(resetsOn, text);
  if (category === 'authentication_failed' || category === 'oauth_org_not_allowed' || status === 401 || /not logged in|login expired|run \/login/i.test(text)) {
    return new Failure('signed_out');
  }
  if (/does not support this model/i.test(text)) return new Failure('outdated');
  if (category === 'overloaded' || status === 529 || /overloaded/i.test(text)) return new Failure('model', "Anthropic's servers are overloaded right now. Your request is still here; try again in a few minutes.");
  if (category === 'model_not_found' || status === 404 || /selected model/i.test(text)) {
    return new Failure('model', 'The model chosen in your Claude Code doesn\'t exist or isn\'t included in your account. Pick another with /model in Claude Code and try again.');
  }
  if (category === 'server_error' || (status ?? 0) >= 500) return new Failure('model', `Anthropic's servers failed${status ? ` (error ${status})` : ''}. This isn't a problem on your PC. Your request is still here; try again in a few minutes.`);
  if (/unable to connect|connection error|ENOTFOUND|ECONNREFUSED|ECONNRESET|ETIMEDOUT/i.test(text)) return new Failure('network');
  return unknownFailure('claude', text, code);
}

/**
 * One name may carry the date or the context size, and the other may not.
 * Whoever chose only the family, such as "fable", also accepts the previous version of it: Claude Code uses it when the newest isn't available.
 */
const sameModel = (used: string, announced: string, chosen = DEFAULT_MODEL) => {
  const [x, y] = [used, announced].map((m) => m.replace(/\[.*$|-\d{8}$/g, ''));
  const family = (m = '') => m.replace(/^claude-/, '').split('-')[0];
  return x === y || (!/\d/.test(chosen.replace(/\[.*$/, '')) && family(x) === family(y));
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
  const version = await checkClaude(o.exe, process.env);
  const temporary = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'wish-prompt-'));
  try {
    const instructionsFile = path.join(temporary, 'instructions.md');
    await fs.promises.writeFile(instructionsFile, o.instructions, 'utf8');
    const empty = path.join(temporary, 'empty');
    await fs.promises.mkdir(empty);
    return await converse(o, o.folder ?? empty, buildArgs({ model: o.exe.model, effort: o.effort, schema: o.schema, instructionsFile, allowedTools: o.allowedTools }));
  } catch (e) {
    throw aboutProgram(e, 'claude', o.exe, version, o.exe.model);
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
        if (usedModel && usedModel !== '<synthetic>' && !sameModel(usedModel, model, o.exe.model)) {
          interrupt(new Failure('model', `Claude Code switched from ${claudeModelName(model)} to ${claudeModelName(usedModel)} by itself, so the app stopped it. ${claudeModelName(model)} may be overloaded or out of your plan. Try again in a few minutes, or pick another with /model in Claude Code.`));
        }
      } else if (e.type === 'result') {
        final = e;
      }
    },
    conclude(code, stderr) {
      if (!final || final.is_error !== false || code !== 0) {
        const text = final?.result || stderr;
        const status = final?.api_error_status;
        throw classify(category, status, text, code, resetsOn).note(code === null ? null : `Exit code ${code}`, status ? `Status ${status}` : null, text.trim() && `Answer: ${text.trim().slice(-1000)}`);
      }
      if (!isValid(o.schema, final.structured_output ?? null)) throw new Failure('invalid_answer');
      return final.structured_output;
    },
    notOpened: (disappeared) => (disappeared ? new Failure('not_installed') : new Failure('unusable', `Windows couldn't start Claude Code. An antivirus may be blocking this file: ${o.exe.command}`)),
  });
}
