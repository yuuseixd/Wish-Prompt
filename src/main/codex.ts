import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Account, ErrorKind } from '../shared/types';
import type { Execution, Executable } from './claude';
import { Failure } from './errors';
import { openReader, type ToolCall, type FileReader } from './reader';
import { run } from './process';
import { aboutProgram, askProgram, isBefore, readVersion, requireVersion, unknownFailure } from './program';
import { isValid, type Schema } from './schema';

/** The first version with --no-subagents and --web-search, which help keep Codex read-only. */
const MINIMUM_VERSION = '0.179.0';
const KEY_VARIABLE = 'WISH_PROMPT_READER';

const failure = (kind: ErrorKind, message?: string) => new Failure(kind, message, 'chatgpt');

const PLATFORM = process.arch === 'arm64' ? ['codex-win32-arm64', 'aarch64-pc-windows-msvc'] : ['codex-win32-x64', 'x86_64-pc-windows-msvc'];

/** With more than one Codex on the PC, the one in the terminal may be the old one. In a tie, the PATH order wins. */
const newest = (matches: string[], version: (exe: string) => string | null) =>
  matches.map((exe) => ({ exe, version: version(exe) ?? '0' })).reduce((a, b) => (isBefore(a.version, b.version) ? b : a)).exe;

const versions = new Map<string, string | null>();
/** Asks again only when the file changes. */
function cachedVersion(exe: string, home: string): string | null {
  const key = `${exe}|${fs.statSync(exe).mtimeMs}`;
  if (!versions.has(key)) {
    let version: string | null = null;
    try {
      version = readVersion(execFileSync(exe, ['--version'], { cwd: os.tmpdir(), env: codexEnvironment(process.env, home), windowsHide: true, timeout: 5_000, stdio: ['ignore', 'pipe', 'ignore'], encoding: 'utf8' }));
    } catch {
      // A Codex that does not open goes last.
    }
    versions.set(key, version);
  }
  return versions.get(key)!;
}

/** Accepts the official installer and npm. npm's codex.cmd only runs through a shell, so the app uses the .exe that comes inside it. */
export function locateCodex(home: string, env: NodeJS.ProcessEnv = process.env, version = cachedVersion): Executable {
  const value = (name: string) => Object.entries(env).find(([k]) => k.toUpperCase() === name)?.[1] ?? '';
  const folders = value('PATH').split(path.delimiter).map((p) => p.trim().replace(/^"|"$/g, '')).filter((p) => path.isAbsolute(p));
  if (value('LOCALAPPDATA')) folders.push(path.join(value('LOCALAPPDATA'), 'Programs', 'OpenAI', 'Codex', 'bin'));
  if (value('APPDATA')) folders.push(path.join(value('APPDATA'), 'npm'));
  const [packageData, target] = PLATFORM as [string, string];
  const fromNpm = ['codex/node_modules/@openai', ''].map((middle) => path.join('node_modules', '@openai', middle, packageData, 'vendor', target, 'bin', 'codex.exe'));
  const matches = [...new Set(folders.flatMap((p) => ['codex.exe', ...fromNpm].map((e) => path.join(p, e))))].filter((p) => fs.existsSync(p));
  if (!matches.length) throw failure('not_installed');
  fs.mkdirSync(home, { recursive: true });
  const exe = matches.length === 1 ? matches[0]! : newest(matches, (p) => version(p, home));
  return { command: exe, before: [], home };
}

/** Removes keys that would bill per use and points to the app folder, which has no personal instructions or settings. */
export function codexEnvironment(env: NodeJS.ProcessEnv, home: string): NodeJS.ProcessEnv {
  const cleaned = Object.fromEntries(Object.entries(env).filter(([k]) => !/^(OPENAI_|CODEX_|AZURE_OPENAI)/i.test(k)));
  // With a proxy configured, the conversation with the reader must not leave the computer.
  return { ...cleaned, CODEX_HOME: home, NO_PROXY: [env.NO_PROXY ?? env.no_proxy, '127.0.0.1'].filter(Boolean).join(',') };
}

const setting = (key: string, value: unknown) => ['-c', `${key}=${JSON.stringify(value)}`];

/** The sign-in is kept encrypted in Windows Credential Manager, and only with a ChatGPT account: API keys are not allowed. */
export const CODEX_LOGIN = [...setting('cli_auth_credentials_store', 'keyring'), ...setting('forced_login_method', 'chatgpt')];

export const TURNED_OFF = [
  'shell_tool', 'unified_exec', 'hooks', 'plugins', 'apps', 'browser_use', 'browser_use_external', 'in_app_browser', 'computer_use', 'image_generation',
  'multi_agent', 'view_image', 'sleep_tool', 'tool_suggest', 'shell_snapshot', 'memories', 'remote_plugin', 'skill_mcp_dependency_install', 'goals',
];

/** No telemetry and no outside instructions. */
export const NO_TRACE = [
  ...setting('project_doc_max_bytes', 0),
  ...setting('include_environment_context', false),
  ...setting('skills.include_instructions', false),
  ...setting('skills.bundled.enabled', false),
  ...setting('analytics.enabled', false),
  ...setting('feedback.enabled', false),
  ...setting('otel.metrics_exporter', 'none'),
];

export function codexArgs(o: { model: string; effort: string; outputSchema: string; instructions: string; catalog: string; reader?: Pick<FileReader, 'url'>; folder: string }): string[] {
  return [
    'exec', '--json', '--ephemeral', '--ignore-user-config', '--ignore-rules', '--skip-git-repo-check', '--no-subagents',
    '--web-search', 'disabled', '--sandbox', 'read-only',
    // An empty folder: Codex never touches the project, which only arrives through the app's reader.
    '-C', o.folder,
    '--output-schema', o.outputSchema,
    ...TURNED_OFF.flatMap((f) => ['--disable', f]),
    '-m', o.model,
    ...CODEX_LOGIN,
    ...setting('model_reasoning_effort', o.effort),
    ...setting('model_catalog_json', o.catalog),
    ...setting('model_instructions_file', o.instructions),
    ...setting('approval_policy', 'never'),
    ...NO_TRACE,
    ...(o.reader ? [
      ...setting('mcp_servers.reader.url', o.reader.url),
      ...setting('mcp_servers.reader.bearer_token_env_var', KEY_VARIABLE),
      ...setting('mcp_servers.reader.required', true),
    ] : []),
    '-',
  ];
}

interface CodexModel {
  slug: string;
  display_name?: string;
  visibility?: string;
  priority?: number;
  default_reasoning_level?: string;
  supported_reasoning_levels?: { effort: string }[];
}

/** The model the person chose in Codex. With no choice, the first one Codex offers. Undefined: this version does not know it. */
export function pickModel(raw: string, chosen?: string): CodexModel | undefined {
  let models: CodexModel[] = [];
  try {
    models = (JSON.parse(raw) as { models?: CodexModel[] }).models ?? [];
  } catch {
    return undefined;
  }
  if (chosen) return models.find((m) => m.slug === chosen);
  return models.filter((m) => m.visibility === 'list').sort((a, b) => (a.priority ?? Infinity) - (b.priority ?? Infinity))[0];
}

/** Leaves only the model in use in Codex's own catalog, with no terminal and no file editing. */
export const safeCatalog = (model: CodexModel): object => ({ models: [{ ...model, apply_patch_tool_type: null, shell_type: 'disabled', experimental_supported_tools: [] }] });

/** Checks that this Codex will do, before spending any call. */
async function checkCodex(exe: Executable): Promise<{ model: CodexModel; version: string }> {
  const [{ stdout: raw }, about] = await Promise.all([askQuestion(exe, ['debug', 'models', '--bundled']), askQuestion(exe, ['--version'])]);
  const updateCommand = /[\\/]node_modules[\\/]/.test(exe.command) ? 'npm install -g @openai/codex@latest' : undefined;
  const version = requireVersion('chatgpt', exe, about, MINIMUM_VERSION, updateCommand);
  const model = pickModel(raw, exe.model);
  if (!model) {
    throw new Failure('outdated', exe.model ? `Codex ${version} doesn't have the model ${exe.model}, which is chosen in your Codex. Update it with the command below, or pick another with /model in Codex, and click "Check again".` : `Codex ${version} didn't list any model. Update it with the command below and click "Check again".`, 'chatgpt', updateCommand);
  }
  // Without these fields there is no guarantee that the tools were turned off.
  if (!('apply_patch_tool_type' in model) || !('shell_type' in model)) throw failure('unusable', `Codex ${version} changed its format, and the app can no longer limit what it does, so it won't use it. Look for a new version of Wish Prompt.`);
  return { model, version };
}

/** Not every model accepts every level. */
const acceptedEffort = ({ supported_reasoning_levels: levels, default_reasoning_level: fallback }: CodexModel, request: string) =>
  !levels || !fallback || levels.some((n) => n.effort === request) ? request : fallback;

const askQuestion = (exe: Executable, args: string[]) => askProgram(exe, args, codexEnvironment(process.env, exe.home!));

/** Codex only says whether someone is signed in and how. It doesn't report the plan. */
export async function verifyCodex(exe: Executable): Promise<Account> {
  const [{ stdout, stderr, problem }, { model, version }] = await Promise.all([askQuestion(exe, ['login', 'status', ...CODEX_LOGIN]), checkCodex(exe)]);
  const state = `${stdout}\n${stderr}`;
  if (/logged in using chatgpt/i.test(state)) return { ai: 'chatgpt', billing: 'subscription', plan: null, model: model.display_name ?? model.slug };
  if (/not logged in|logged in using|api key/i.test(state)) throw failure('signed_out');
  throw new Failure('unusable', 'Codex didn\'t report whether you are signed in. Run the command below in a terminal to see why, and click "Check again".', 'chatgpt', 'codex login status').note(problem, `Codex ${version}`, exe.command);
}

/** OpenAI only accepts a format where every field is required. What was optional now accepts null. */
export function strictSchema(s: Schema): Schema {
  if (Array.isArray(s.type) && s.properties) {
    return { anyOf: [strictSchema({ ...s, type: s.type.find((t) => t !== 'null') }), { type: 'null' }] };
  }
  const strict = { ...s };
  if (s.items) strict.items = strictSchema(s.items);
  if (s.properties) {
    strict.properties = Object.fromEntries(Object.entries(s.properties).map(([k, v]) => [k, strictSchema(v)]));
    strict.required = Object.keys(s.properties);
    strict.additionalProperties = false;
  }
  return strict;
}

interface HookEvent {
  type?: string;
  message?: string;
  error?: { message?: string };
  item?: { type?: string; text?: string; server?: string; tool?: string };
}

export function classifyCodex(text: string, code?: number | null): Failure {
  if (/usage limit|usage_limit|(?:hit|reached) your .{0,20}limit|rate.?limit|insufficient_quota|status:? 429/i.test(text)) {
    const reported = /try again (?:at|in) ([^\n."]{1,60})/i.exec(text)?.[1]?.trim();
    return failure('limit', reported ? `Reset time reported by ChatGPT: ${reported}. Your request is still here.` : undefined);
  }
  if (/not logged in|sign in again|access token|\b401\b/i.test(text)) return failure('signed_out');
  if (/at capacity|overloaded/i.test(text)) return failure('model', "This model is at capacity on OpenAI's servers right now. Your request is still here; try again in a few minutes, or pick another with /model in Codex.");
  if (/not supported when using|model_not_found|does not exist|\b404\b/i.test(text)) return failure('model', "The model chosen in your Codex doesn't exist or isn't included in your ChatGPT plan. Pick another with /model in Codex and try again.");
  const status = /\b5\d\d\b/.exec(text)?.[0];
  if (status) return failure('model', `OpenAI's servers failed (error ${status}). This isn't a problem on your PC. Your request is still here; try again in a few minutes.`);
  if (/network|error sending request|dns|connect|stream disconnected|timed out/i.test(text)) return failure('network');
  return unknownFailure('chatgpt', text, code);
}

/** Shell, file editing and web search have other types. */
const ALLOWED = ['agent_message', 'reasoning', 'todo_list', 'error'];
const allowed = ({ type = '', tool = '', server }: NonNullable<HookEvent['item']>) =>
  // "exec" and "wait" are Codex's isolated JavaScript, with no disk or network. The reader is called through it.
  ALLOWED.includes(type) || (type === 'tool_call' && ['exec', 'wait'].includes(tool)) || (type === 'mcp_tool_call' && server === 'reader') ||
  // Codex's own, and they only list: the reader is the only source there, and it has nothing to list. Reading a source stays blocked.
  (type === 'mcp_tool_call' && server === 'codex' && ['list_mcp_resources', 'list_mcp_resource_templates'].includes(tool));

const HOW_TO_READ = `
PROJECT FILES
The project is not in your current folder. Read its files only with the tools of the reader server, using
paths relative to the project root. A file with a password or key is denied; do not try another route.
`;

export async function runCodex(o: Execution): Promise<unknown> {
  const home = o.exe.home!;
  const temporary = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'wish-prompt-'));
  let reader: FileReader | undefined;
  let version = '';
  try {
    const keep = async (name: string, content: string) => {
      const file = path.join(temporary, name);
      await fs.promises.writeFile(file, content, 'utf8');
      return file;
    };
    const empty = path.join(temporary, 'empty');
    await fs.promises.mkdir(empty);
    const checked = await checkCodex(o.exe);
    const { model } = checked;
    version = checked.version;
    const catalog = await keep('catalog.json', JSON.stringify(safeCatalog(model)));
    const allowedTools: ToolCall[] = o.allowedTools === 'Read' ? ['read'] : ['read', 'list', 'search'];
    // Without a project there is no reader: Codex has nothing to open.
    if (o.folder !== null) reader = await openReader(o.folder, allowedTools);
    const args = codexArgs({
      model: model.slug,
      effort: acceptedEffort(model, o.effort),
      outputSchema: await keep('schema.json', JSON.stringify(strictSchema(o.schema as Schema))),
      instructions: await keep('instructions.md', `${o.instructions}\n${reader ? HOW_TO_READ : ''}`),
      catalog, reader, folder: empty,
    });
    let answer = '';
    let error = '';
    let complete = false;
    return await run<HookEvent>({
      command: o.exe.command,
      args: [...o.exe.before, ...args],
      cwd: empty,
      env: { ...codexEnvironment(process.env, home), ...(reader && { [KEY_VARIABLE]: reader.key }) },
      input: o.input,
      minutes: o.minutes,
      signal: o.signal,
      handle(e, interrupt) {
        if (e.item && !allowed(e.item)) {
          // Only the type and the name: what the model wanted to do with it may carry pieces of the request.
          const name = [e.item.type, e.item.tool].filter(Boolean).join(' ').slice(0, 80);
          interrupt(failure('program', `The model ${model.display_name ?? model.slug} tried to use a tool the app doesn't allow (${name}), so the app stopped it. Your request is still here. Try again, or pick another model with /model in Codex.`).note(`Refused tool: ${name}`));
        } else if (e.type === 'item.completed' && e.item?.type === 'agent_message') answer = e.item.text ?? '';
        else if (e.type === 'turn.completed') complete = true;
        else if (e.type === 'turn.failed') error = e.error?.message ?? error;
        else if (e.type === 'error') error = e.message ?? error;
      },
      conclude(code, stderr) {
        if (!complete || code !== 0) {
          const text = (error || stderr).trim();
          throw classifyCodex(text, code).note(code === null ? null : `Exit code ${code}`, text && `Answer: ${text.slice(-1000)}`);
        }
        let data: unknown = null;
        try {
          data = JSON.parse(answer);
        } catch {
          // Falls through to the validation below.
        }
        if (!isValid(o.schema, data)) throw failure('invalid_answer');
        return data;
      },
      notOpened: (disappeared) => (disappeared ? failure('not_installed') : failure('unusable', `Windows couldn't start Codex. An antivirus may be blocking this file: ${o.exe.command}`)),
    });
  } catch (e) {
    throw version ? aboutProgram(e, 'chatgpt', o.exe, version, o.exe.model) : e;
  } finally {
    reader?.close();
    await fs.promises.rm(temporary, { recursive: true, force: true, maxRetries: 3 }).catch(() => undefined);
  }
}
