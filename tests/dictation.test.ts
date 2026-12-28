import path from 'node:path';
import { expect, it } from 'vitest';
import { scenario, alive } from './dictation-support';

it('shows the words while the person speaks and delivers the final text through the hook', async () => {
  const speech = 'create a debounce hook in the search field';
  const { dictation, events, texts, read } = scenario({ speech });
  await dictation.start();
  expect(dictation.state).toEqual({ phase: 'ready', reason: null });
  await dictation.begin();
  await expect.poll(() => texts().at(-1), { timeout: 5000 }).toBe(speech);
  expect(new Set(texts()).size).toBeGreaterThan(4);
  expect(texts().every((t) => speech.startsWith(t))).toBe(true);
  expect(await dictation.stop()).toBe(speech);
  expect(events.some((e) => e.kind === 'stopped')).toBe(false);
  // The simulated program writes the record after getting the answer, and the app doesn't wait for that.
  const readFiles = () => read('dictation-sent.txt').trim().split('\n');
  await expect.poll(readFiles, { timeout: 5000 }).toHaveLength(2);
  const sent = readFiles();
  expect(sent[0]).toMatch(/^test-[0-9a-f]{8} => block$/);
  expect(sent[1]).toBe(`${speech} => block`);
  // A second recording starts from scratch.
  events.length = 0;
  await dictation.begin();
  await expect.poll(() => texts().at(-1), { timeout: 5000 }).toBe(speech);
  expect(await dictation.stop()).toBe(speech);
});

it('opens with no history, no tools, no project settings, and blocked if the hook fails', async () => {
  const { dictation, read } = scenario({});
  await dictation.start();
  const c = JSON.parse(read('dictation-call.json')) as { args: string[]; settings: { hooks: { UserPromptSubmit: { hooks: { url: string; onFailure: string }[] }[] }; voice: object }; pid: number; withoutHistory: string; cwd: string };
  expect(c.withoutHistory).toBe('1');
  expect(c.args[c.args.indexOf('--tools') + 1]).toBe('');
  expect(c.args[c.args.indexOf('--setting-sources') + 1]).toBe('');
  expect(c.settings.voice).toEqual({ enabled: true, mode: 'tap' });
  const [hookServer] = c.settings.hooks.UserPromptSubmit[0]!.hooks;
  expect(hookServer!.onFailure).toBe('block');
  expect(path.basename(c.cwd)).toBe('session');
  // Another program on the computer can't talk to the hook.
  expect((await fetch(hookServer!.url, { method: 'POST', body: '{"prompt":"intruder"}' })).status).toBe(403);
  dictation.shutDown();
  await expect.poll(() => alive(c.pid)).toBe(false);
  await expect(fetch(hookServer!.url)).rejects.toThrow();
});

it('listens in the language the person chose', async () => {
  const { dictation, read } = scenario({}, 'en');
  await dictation.start();
  expect((JSON.parse(read('dictation-call.json')) as { settings: { language: string } }).settings.language).toBe('en');
});

it("confirms trust only for the app's folder", async () => {
  const { dictation } = scenario({ trust: true });
  await dictation.start();
  expect(dictation.state.phase).toBe('ready');
});

it('a short phrase, which Claude does not send by itself, also arrives', async () => {
  const { dictation, texts } = scenario({ speech: 'fix this' });
  await dictation.begin();
  await expect.poll(() => texts().at(-1), { timeout: 5000 }).toBe('fix this');
  expect(await dictation.stop()).toBe('fix this');
});

it('works when Claude Code draws the field with ">", as in the app opened from the icon', async () => {
  const { dictation, texts, read } = scenario({ speech: 'if x > 3 show the error', trust: true, pointer: '>' });
  await dictation.begin();
  await expect.poll(() => texts().at(-1), { timeout: 5000 }).toBe('if x > 3 show the error');
  expect(await dictation.stop()).toBe('if x > 3 show the error');
  // And the terminal is always the same, no matter where the app was opened from.
  expect((JSON.parse(read('dictation-call.json')) as { term: string }).term).toBe('xterm-256color');
});
