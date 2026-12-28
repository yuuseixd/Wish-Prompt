import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanEnvironment, locateClaude, buildArgs, verifyLogin } from '../src/main/claude';
import { errorFrom, runWith, fake, tempFolder, generation } from './support';

afterEach(() => vi.unstubAllEnvs());

describe('command', () => {
  it('limits the tools to reading and protects sensitive files', () => {
    const args = buildArgs({ model: 'opus', effort: 'medium', schema: { type: 'object' }, instructionsFile: 'C:\\a b\\i.md', allowedTools: 'Read,Glob,Grep' });
    const value = (option: string) => args[args.indexOf(option) + 1];
    expect(value('--model')).toBe('opus');
    expect(value('--tools')).toBe('Read,Glob,Grep');
    expect(value('--permission-mode')).toBe('dontAsk');
    expect(args).toEqual(expect.arrayContaining(['--safe-mode', '--restricted', '--strict-mcp-config', '--no-session-persistence']));
    expect(args.slice(args.indexOf('--disallowedTools') + 1)).toEqual(expect.arrayContaining(['mcp__*', 'Read(.env)', 'Read(.env.*)', 'Read(*.pem)']));
    expect(args).not.toContain('--bare');
  });

  it('removes keys and variables from another session without losing the rest', () => {
    const env = cleanEnvironment({ ANTHROPIC_API_KEY: 'x', anthropic_auth_token: 'x', ANTHROPIC_BASE_URL: 'x', CLAUDECODE: '1', CLAUDE_CODE_USE_BEDROCK: '1', CLAUDE_CONFIG_DIR: 'c', Path: 'p', HTTPS_PROXY: 'h' });
    expect(env).toEqual({ CLAUDE_CONFIG_DIR: 'c', Path: 'p', HTTPS_PROXY: 'h' });
  });

  it('delivers the request through stdin unchanged, in a folder with special characters', async () => {
    vi.stubEnv('ANTHROPIC_API_KEY', 'fake-key');
    const folder = tempFolder();
    const input = 'café "quotes" \'single\' `backtick` %PATH% $env:X & | > ^ 🙂\nline 2';
    await expect(runWith('ok', { folder, input })).resolves.toEqual(generation);
    const call = JSON.parse(fs.readFileSync(path.join(folder, 'call.json'), 'utf8'));
    expect(call.input).toBe(input);
    expect(call.args.join(' ')).not.toContain('quotes');
    expect(call.args[call.args.indexOf('--model') + 1]).toBe('default');
    expect(call.instructionsText).toBe('instructions with café');
    expect(call.env).not.toContain('ANTHROPIC_API_KEY');
    expect(fs.existsSync(path.dirname(call.instructions))).toBe(false);
  });
});

describe('locate', () => {
  it('finds claude.exe in the PATH and in the default location', () => {
    const home = tempFolder();
    const bin = path.join(home, '.local', 'bin');
    fs.mkdirSync(bin, { recursive: true });
    fs.writeFileSync(path.join(bin, 'claude.exe'), '');
    expect(locateClaude({}, home).command).toBe(path.join(bin, 'claude.exe'));
    expect(locateClaude({ Path: `"${bin}"` }, os.tmpdir()).command).toBe(path.join(bin, 'claude.exe'));
  });

  it('explains when there is only claude.cmd and when there is nothing', async () => {
    const folder = tempFolder();
    expect((await errorFrom(() => locateClaude({ PATH: folder }, folder))).kind).toBe('not_installed');
    fs.writeFileSync(path.join(folder, 'claude.cmd'), '');
    const error = await errorFrom(() => locateClaude({ PATH: folder }, folder));
    expect(error).toMatchObject({ kind: 'not_installed', message: expect.stringContaining('claude.cmd') });
  });
});

describe('damaged installation', () => {
  it('a file that is not a program becomes a clear message, not a Windows code', async () => {
    const folder = tempFolder();
    const command = path.join(folder, 'claude.exe');
    fs.writeFileSync(command, 'not a program');
    expect(await errorFrom(() => verifyLogin({ command, before: [] }))).toMatchObject({ kind: 'unusable', message: expect.stringContaining(command), details: expect.stringContaining('Windows error') });
  });

  it('an old one installed with WinGet gets the WinGet command', async () => {
    const winget = path.join(tempFolder(), 'WinGet');
    fs.symlinkSync(path.dirname(process.execPath), winget, 'junction');
    const command = path.join(winget, path.basename(process.execPath));
    vi.stubEnv('FAKE_SCENARIO', 'ancient');
    expect(await errorFrom(() => verifyLogin({ command, before: fake.before }))).toMatchObject({ kind: 'outdated', command: 'winget upgrade Anthropic.ClaudeCode' });
  });
});

describe('login', () => {
  it.each([['key', 'api_key'], ['signedOut', 'signed_out'], ['unreadable', 'unusable'], ['ancient', 'outdated'], ['mute', 'unusable']])('%s becomes the error %s', async (scenario, kind) => {
    vi.stubEnv('FAKE_SCENARIO', scenario);
    expect((await errorFrom(() => verifyLogin(fake))).kind).toBe(kind);
  });

  it('accepts the subscription and reads only the sign-in type and the plan', async () => {
    vi.stubEnv('FAKE_SCENARIO', 'ok');
    await expect(verifyLogin(fake)).resolves.toEqual({ billing: 'subscription', plan: 'pro', model: null });
    await expect(verifyLogin({ ...fake, model: 'claude-opus-5-6' })).resolves.toMatchObject({ model: 'Opus 5.6' });
  });

  it('accepts an API key only after the person agrees', async () => {
    vi.stubEnv('FAKE_SCENARIO', 'key');
    await expect(verifyLogin({ ...fake, acceptsUsage: true })).resolves.toEqual({ billing: 'usage', plan: null, model: null });
  });
});
