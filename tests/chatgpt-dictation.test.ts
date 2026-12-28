import fs from 'node:fs';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ChatgptDictation } from '../src/main/chatgptDictation';
import type { DictationEvent } from '../src/shared/types';
import { errorFrom, tempFolder } from './support';

let dir: string;
let dictation: ChatgptDictation;
let events: DictationEvent[];
const steps = (data: object) => fs.writeFileSync(path.join(dir, 'chatgpt-dictation.json'), JSON.stringify(data));
const call = () => JSON.parse(fs.readFileSync(path.join(dir, 'chatgpt-dictation-call.json'), 'utf8')) as { pid: number; args: string[]; env: Record<string, string>; inFolder: string[]; requests: { id?: number; method?: string; params?: Record<string, unknown>; error?: object }[] };
const requests = (methodName: string) => call().requests.filter((p) => p.method === methodName);
const texts = () => events.flatMap((e) => (e.kind === 'text' ? [e.text] : []));
const didStop = () => events.find((e) => e.kind === 'stopped');
const alive = (pid: number) => { try { process.kill(pid, 0); return true; } catch { return false; } };

beforeEach(() => {
  dir = tempFolder();
  vi.stubEnv('FAKE_DIR', dir);
  vi.stubEnv('OPENAI_API_KEY', 'fake-key');
  events = [];
  dictation = new ChatgptDictation(() => ({ command: process.execPath, before: [path.join(import.meta.dirname, 'fakes/codex.mjs')], home: path.join(dir, 'home') }), path.join(dir, 'dictation'), (e) => events.push(e));
});
afterEach(() => {
  dictation.shutDown();
  vi.unstubAllEnvs();
});

it('shows only what the person said, goes on after the pause and interrupts the task the model starts', async () => {
  steps({ words: [' Delete', ' the', ' files', ' .'], after: [' And', ' leave it', ' blue', ' , please'] });
  expect(await dictation.begin('OFFER')).toBe('ANSWER');
  await vi.waitFor(() => expect(texts().at(-1)).toBe('Delete the files. And leave it blue, please'));
  expect(texts().slice(0, 3)).toEqual(['Delete', 'Delete the', 'Delete the files']);
  expect(await dictation.stop()).toBe('Delete the files. And leave it blue, please');
  expect(requests('turn/interrupt').map((p) => p.params)).toEqual([{ threadId: 't1', turnId: 'task' }]);
  await vi.waitFor(() => expect(requests('thread/realtime/stop')).toHaveLength(1));
  expect(didStop()).toBeUndefined();
  expect(dictation.state.phase).toBe('ready');
});

it('opens Codex with no terminal, no model, in an empty folder and with no API key', async () => {
  await dictation.begin('OFFER');
  const c = call();
  expect(c.args).toEqual(expect.arrayContaining(['app-server', 'shell_tool', 'unified_exec', 'cli_auth_credentials_store="keyring"', 'forced_login_method="chatgpt"', 'analytics.enabled=false']));
  expect(c.inFolder).toEqual([]);
  expect(c.env.OPENAI_API_KEY).toBeUndefined();
  expect(c.env.CODEX_HOME).toBe(path.join(dir, 'home'));
  expect(requests('thread/start')[0]!.params).toMatchObject({ ephemeral: true, sandbox: 'read-only', approvalPolicy: 'never', model: 'wish-prompt-no-model' });
  expect(requests('thread/realtime/start')[0]!.params).toMatchObject({ transport: { type: 'webrtc', sdp: 'OFFER' }, includeStartupContext: false });
});

it.each([['the task cannot be interrupted', { doesNotInterrupt: true }], ['the model tries to use a tool', { toolCall: true }]])('closes everything when %s', async (_name, extra) => {
  steps({ words: [' hi'], ...extra });
  await dictation.begin('OFFER');
  const { pid } = call();
  await vi.waitFor(() => expect(didStop()).toMatchObject({ reason: 'Codex tried to act during dictation and was closed.' }));
  expect(dictation.state.phase).toBe('failed');
  await vi.waitFor(() => expect(alive(pid)).toBe(false));
});

it('denies any approval Codex asks for', async () => {
  steps({ words: [' hi'], approve: true });
  await dictation.begin('OFFER');
  await vi.waitFor(() => expect(call().requests).toContainEqual({ id: 99, error: { code: -32601, message: 'not supported' } }));
});

it('when signed out, gives the reason, and "Speak" tries again', async () => {
  fs.writeFileSync(path.join(dir, 'chatgpt-account.json'), '"signedOut"');
  expect((await errorFrom(() => dictation.start())).kind).toBe('signed_out');
  expect(dictation.state).toEqual({ phase: 'failed', reason: "You haven't signed in to ChatGPT in this app yet, or your sign-in expired." });
  expect((await errorFrom(() => dictation.begin('OFFER'))).kind).toBe('signed_out');
  fs.rmSync(path.join(dir, 'chatgpt-account.json'));
  await expect(dictation.begin('OFFER')).resolves.toBe('ANSWER');
});

it('a plan limit and a dropped connection become the right reason', async () => {
  steps({ error: "You've hit your usage limit. Try again at 3:45 PM." });
  expect((await errorFrom(() => dictation.begin('OFFER'))).kind).toBe('limit');
  // Whoever asked already got the error: a "stopped" would repeat the notice.
  expect(didStop()).toBeUndefined();
  steps({ words: [' hi'], drops: true });
  await dictation.begin('OFFER');
  await vi.waitFor(() => expect(didStop()).toBeDefined());
  await vi.waitFor(() => expect(events).toContainEqual({ kind: 'stopped', reason: 'The Codex used for dictation closed.' }));
  expect(dictation.state.phase).toBe('failed');
});

it('with no words, says it heard nothing', async () => {
  steps({ task: false });
  await dictation.begin('OFFER');
  expect((await errorFrom(() => dictation.stop())).kind).toBe('no_speech');
});

it('canceling before it opens keeps the call from starting, and dictation stays ready', async () => {
  const error = errorFrom(() => dictation.begin('OFFER'));
  await sleep(20);
  dictation.cancel();
  expect((await error).kind).toBe('canceled');
  expect(dictation.state.phase).toBe('ready');
  expect(requests('thread/realtime/start')).toEqual([]);
  await expect(dictation.begin('OFFER')).resolves.toBe('ANSWER');
});

it('turning it off while it opens is not a failure, and opening again works', async () => {
  const first = errorFrom(() => dictation.start());
  dictation.turnOff();
  const second = dictation.start();
  expect((await first).kind).toBe('canceled');
  await second;
  expect(dictation.state.phase).toBe('ready');
  expect(events.some((e) => e.kind === 'state' && e.state.phase === 'failed')).toBe(false);
  const { pid } = call();
  dictation.turnOff();
  await vi.waitFor(() => expect(alive(pid)).toBe(false));
});
