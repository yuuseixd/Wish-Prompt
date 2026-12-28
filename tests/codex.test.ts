import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Executable } from '../src/main/claude';
import { codexEnvironment, classifyCodex, strictSchema, runCodex, locateCodex, verifyCodex } from '../src/main/codex';
import { cancelLogin, signIn, signOut } from '../src/main/login';
import { analysisSchema, generationSchema, finalGenerationSchema, requestedInterpretationSchema, type Schema } from '../src/main/schema';
import { errorFrom, generation, tempFolder } from './support';

let dir: string;
let project: string;
let exe: Executable;
const readSoFar = (name: string) => JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8'));
const runWith = (scenario: string, extra: { minutes?: number; signal?: AbortSignal; allowedTools?: string; folder?: null } = {}) => {
  vi.stubEnv('FAKE_SCENARIO', scenario);
  return runCodex({ exe, folder: project, instructions: 'instructions with café', input: 'request "with" café %PATH%', schema: generationSchema, effort: 'medium', allowedTools: 'Read', minutes: 1, signal: new AbortController().signal, ...extra });
};

beforeEach(() => {
  dir = tempFolder();
  project = tempFolder('Café store');
  fs.writeFileSync(path.join(project, 'readme.txt'), 'content');
  fs.writeFileSync(path.join(project, '.env'), 'BAIT');
  exe = { command: process.execPath, before: [path.join(import.meta.dirname, 'fakes/codex.mjs')], home: path.join(dir, 'home') };
  vi.stubEnv('FAKE_DIR', dir);
  vi.stubEnv('FAKE_OUTPUT', JSON.stringify(generation));
  vi.stubEnv('OPENAI_API_KEY', 'fake-key');
  vi.stubEnv('CODEX_HOME', 'personal-folder');
});
afterEach(() => vi.unstubAllEnvs());

describe('runWith', () => {
  it('reads the project only through the reader, with no terminal, no editing and no key in the environment', async () => {
    await expect(runWith('ok')).resolves.toEqual({ ...generation, new_question: null });
    const c = readSoFar('codex-call.json');
    expect(c.input).toBe('request "with" café %PATH%');
    expect(c.instructions).toContain('instructions with café');
    expect(c.allowedTools).toEqual(['read']);
    expect(c.readings).toEqual({ 'readme.txt': 'content\n', '.env': 'DENIED: protected file.' });
    expect(c.catalog.models).toEqual([expect.objectContaining({ slug: 'gpt-6.3-astra', apply_patch_tool_type: null, shell_type: 'disabled', experimental_supported_tools: [] })]);
    expect(c.args).toEqual(expect.arrayContaining(['--ephemeral', '--ignore-user-config', '--ignore-rules', 'read-only', 'shell_tool', 'unified_exec', 'approval_policy="never"', 'cli_auth_credentials_store="keyring"']));
    // Codex runs in an empty folder, and not even the project path reaches it.
    expect(c.inFolder).toEqual([]);
    expect(c.args.join(' ')).not.toContain('Store');
    expect(fs.existsSync(c.folder)).toBe(false);
    expect(c.env.CODEX_HOME).toBe(exe.home);
    expect(c.env.OPENAI_API_KEY).toBeUndefined();
    expect(c.args.join(' ')).not.toContain(c.env.WISH_PROMPT_READER);
  });

  it('without a project, gets no reader and no instructions on how to read', async () => {
    await runWith('ok', { folder: null, allowedTools: '' });
    const c = readSoFar('codex-call.json');
    expect(c.args.join(' ')).not.toContain('mcp_servers');
    expect(c.instructions).not.toContain('PROJECT FILES');
    expect(c.env.WISH_PROMPT_READER).toBeUndefined();
    expect(c.inFolder).toEqual([]);
  });

  it('allows list and search only when the step asks for them', async () => {
    await runWith('ok', { allowedTools: 'Read,Glob,Grep' });
    expect(readSoFar('codex-call.json').allowedTools).toEqual(['read', 'list', 'search']);
  });

  it.each([
    ['limit', 'limit'], ['limitWithoutTime', 'limit'], ['withoutLogin', 'signed_out'], ['model', 'model'], ['network', 'network'], ['formatRejected', 'program'], ['dropped', 'program'],
    ['withoutFormat', 'invalid_answer'], ['old', 'outdated'], ['mute', 'unusable'], ['withoutFields', 'unusable'],
  ])('%s becomes the error %s', async (scenario, kind) => {
    expect((await errorFrom(() => runWith(scenario))).kind).toBe(kind);
  });

  it.each([['terminal', 'command_execution'], ['edit', 'file_change'], ['otherTool', 'tool_call made_up'], ['readsSource', 'mcp_tool_call read_mcp_resource'], ['listsElsewhere', 'mcp_tool_call list_mcp_resources']])('stops right away if Codex tries to use %s, and says which tool it was', async (scenario, name) => {
    const error = await errorFrom(() => runWith(scenario));
    expect(error).toMatchObject({ kind: 'program', message: expect.stringContaining(`a tool the app doesn't allow (${name})`), details: expect.stringContaining(`Refused tool: ${name}`) });
    expect(JSON.stringify(error)).not.toContain('.env');
  });

  it('lets a model list the sources, which reads nothing', async () => {
    await expect(runWith('lists')).resolves.toBeTruthy();
  });

  it('cancels and respects the time limit', async () => {
    const controller = new AbortController();
    const call = errorFrom(() => runWith('stuck', { signal: controller.signal }));
    setTimeout(() => controller.abort(), 700);
    expect((await call).kind).toBe('canceled');
    expect((await errorFrom(() => runWith('stuck', { minutes: 0.01 }))).kind).toBe('timeout');
  });

  it('the messages talk about ChatGPT, with the time when it comes', () => {
    expect(classifyCodex("You've hit your usage limit. Try again at 3:45 PM.").error.message).toContain('3:45 PM');
    expect(classifyCodex('You have reached your limit').error.kind).toBe('limit');
    expect(classifyCodex('last status: 401 Unauthorized').error.title).toContain('ChatGPT');
    expect(classifyCodex('last status: 503').error).toMatchObject({ kind: 'model', message: expect.stringContaining("OpenAI's servers failed (error 503)") });
    expect(classifyCodex("The 'x' model is not supported when using Codex with a ChatGPT account.").error.message).toContain('/model');
    expect(classifyCodex("error: unexpected argument '--no-subagents' found").error).toMatchObject({ kind: 'unusable', message: expect.stringContaining('--no-subagents') });
    expect(classifyCodex('WARNING: some warning\nError: the disk is on fire').error.message).toBe('Codex said: Error: the disk is on fire');
    expect(classifyCodex('', 5).error.message).toContain('exit code 5');
  });
});

describe('format', () => {
  const check = (s: Schema) => {
    if (s.properties) {
      expect(s.additionalProperties).toBe(false);
      expect(s.required).toEqual(Object.keys(s.properties));
    }
    for (const child of [...Object.values(s.properties ?? {}), ...(s.items ? [s.items] : []), ...(s.anyOf ?? [])]) check(child);
  };
  it.each(Object.entries({ analysisSchema, generationSchema, finalGenerationSchema, requestedInterpretationSchema }))("%s follows OpenAI's rules", (_, s) => check(strictSchema(s)));

  it('the optional field accepts null, and the original schema does not change', () => {
    expect(strictSchema(generationSchema).properties!.new_question!.anyOf).toEqual([expect.objectContaining({ type: 'object' }), { type: 'null' }]);
    expect(generationSchema.required).not.toContain('new_question');
  });

});

describe('model', () => {
  const usedModel = () => { const { args, catalog } = readSoFar('codex-call.json'); return [args[args.indexOf('-m') + 1], catalog.models.map((m: { slug: string }) => m.slug), args.find((a: string) => a.startsWith('model_reasoning_effort'))]; };

  it('uses the one chosen in Codex, with an effort it accepts; with no choice, the first one Codex offers', async () => {
    await runWith('ok');
    expect(usedModel()).toEqual(['gpt-6.3-astra', ['gpt-6.3-astra'], 'model_reasoning_effort="medium"']);
    exe.model = 'gpt-6.2-sol';
    await runWith('ok');
    expect(usedModel()).toEqual(['gpt-6.2-sol', ['gpt-6.2-sol'], 'model_reasoning_effort="low"']);
  });

  it('the account check already gives the version found, the one needed and where Codex is', async () => {
    vi.stubEnv('FAKE_SCENARIO', 'old');
    const error = await errorFrom(() => verifyCodex(exe));
    expect(error).toMatchObject({ kind: 'outdated', command: expect.stringContaining('install.ps1') });
    for (const t of ['0.178.0', '0.179.0', exe.command]) expect(error.message).toContain(t);
  });

  it('a model this Codex does not have is explained, not replaced by another', async () => {
    exe.model = 'gpt-9-futuro';
    expect(await errorFrom(() => runWith('ok'))).toMatchObject({ kind: 'outdated', message: expect.stringContaining('gpt-9-futuro') });
    expect(fs.existsSync(path.join(dir, 'codex-call.json'))).toBe(false);
  });
});

describe('locate', () => {
  const create = (...parts: string[]) => {
    const file = path.join(dir, ...parts);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, '');
    return file;
  };
  it('finds it through the PATH, the official installer and inside the npm package', async () => {
    expect((await errorFrom(() => locateCodex(exe.home!, { Path: dir }))).title).toBe('Codex not found');
    const packageData = process.arch === 'arm64' ? ['codex-win32-arm64', 'vendor', 'aarch64-pc-windows-msvc'] : ['codex-win32-x64', 'vendor', 'x86_64-pc-windows-msvc'];
    const npm = create('npm', 'node_modules', '@openai', 'codex', 'node_modules', '@openai', ...packageData, 'bin', 'codex.exe');
    expect(locateCodex(exe.home!, { APPDATA: dir })).toEqual({ command: npm, before: [], home: exe.home });
    const official = create('Programs', 'OpenAI', 'Codex', 'bin', 'codex.exe');
    expect(locateCodex(exe.home!, { LOCALAPPDATA: dir, APPDATA: dir }).command).toBe(official);
    const inPath = create('bin', 'codex.exe');
    expect(locateCodex(exe.home!, { Path: `.;"${path.join(dir, 'bin')}"`, LOCALAPPDATA: dir }).command).toBe(inPath);
  });

  it('with more than one Codex, uses the newest, and the first one in a tie', () => {
    const [a, b, c] = ['a', 'b', 'c'].map((p) => create(p, 'codex.exe')) as [string, string, string];
    const Path = [a, b, c].map((p) => path.dirname(p)).join(';');
    const com = (v: Record<string, string | null>) => locateCodex(exe.home!, { Path }, (p) => v[path.basename(path.dirname(p))] ?? null).command;
    expect(com({ a: '0.99.0', b: '0.180.0', c: '0.180.0' })).toBe(b);
    expect(com({ a: null, b: null, c: '0.9.0' })).toBe(c);
    expect(com({})).toBe(a);
  });

  it('environment: no keys, with the app folder and no proxy for the reader', () => {
    expect(codexEnvironment({ OPENAI_API_KEY: 'x', codex_api_key: 'x', CODEX_HOME: 'personal', NO_PROXY: 'a.com', Path: 'p' }, 'home')).toEqual({ Path: 'p', CODEX_HOME: 'home', NO_PROXY: 'a.com,127.0.0.1' });
  });
});

describe('login', () => {
  const browser = (answer: string) => fs.writeFileSync(path.join(dir, 'browser'), answer);

  it('signs in through the official flow, stores in the Windows vault and signs out only of this app', async () => {
    vi.stubEnv('FAKE_SCENARIO', 'signedOut');
    expect(await errorFrom(() => verifyCodex(exe))).toMatchObject({ kind: 'signed_out', title: expect.stringContaining('ChatGPT') });
    browser('accepted');
    await signIn(exe, 'subscription');
    const { args, env } = readSoFar('chatgpt-login.json');
    expect(args).toEqual(['login', '-c', 'cli_auth_credentials_store="keyring"', '-c', 'forced_login_method="chatgpt"']);
    expect(env.CODEX_HOME).toBe(exe.home);
    expect(env.OPENAI_API_KEY).toBeUndefined();
    await expect(verifyCodex(exe)).resolves.toEqual({ ai: 'chatgpt', billing: 'subscription', plan: null, model: 'GPT-6.3-ASTRA' });
    await signOut(exe);
    expect((await errorFrom(() => verifyCodex(exe))).kind).toBe('signed_out');
  });

  it('an API key does not count as a sign-in, and a strange reply is explained', async () => {
    vi.stubEnv('FAKE_SCENARIO', 'key');
    expect((await errorFrom(() => verifyCodex(exe))).kind).toBe('signed_out');
    vi.stubEnv('FAKE_SCENARIO', 'unreadable');
    expect(await errorFrom(() => verifyCodex(exe))).toMatchObject({ kind: 'unusable', command: 'codex login status' });
  });

  it('declining and canceling leave no sign-in behind', async () => {
    browser('declined');
    expect(await errorFrom(() => signIn(exe, 'subscription'))).toMatchObject({ kind: 'login', message: expect.stringContaining('OpenAI') });
    const call = errorFrom(() => signIn(exe, 'subscription'));
    setTimeout(cancelLogin, 500);
    expect((await call).kind).toBe('canceled');
  });
});
