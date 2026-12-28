import { expect, it } from 'vitest';
import { errorFrom } from './support';
import { scenario, turnedOn } from './dictation-support';

it('a hook that does not respond keeps dictation from being ready, and "Speak" tries to open again', async () => {
  const { dictation, mutate } = scenario({ withoutHook: true });
  const error = await errorFrom(() => dictation.start());
  expect(error).toMatchObject({ kind: 'dictation', message: "The hook that delivers the text to the app didn't respond." });
  expect(dictation.state.phase).toBe('failed');
  mutate({ speech: 'now it works' });
  await dictation.begin();
  expect(turnedOn(dictation)).toBe(true);
}, 30_000);

it('when dictation stops by itself, gives the reason and does not lose what was already said', async () => {
  const { dictation, events } = scenario({ speech: 'deploy the branch', stopsAlone: true });
  await dictation.begin();
  await expect.poll(() => events.find((e) => e.kind === 'stopped'), { timeout: 5000 }).toEqual({ kind: 'stopped', reason: 'The connection to the voice service dropped.' });
  expect(await dictation.stop()).toBe('deploy the branch');
});

it('a blocked microphone and silence have their own errors', async () => {
  const a = scenario({ withoutMicrophone: true });
  expect((await errorFrom(() => a.dictation.begin())).message).toContain('Windows blocked the microphone');
  a.mutate({});
  const b = scenario({ speech: '' });
  await b.dictation.begin();
  expect((await errorFrom(() => b.dictation.stop())).kind).toBe('no_speech');
});

it('canceling turns off the microphone, discards the speech and leaves it ready for the next one', async () => {
  const { dictation, texts, read } = scenario({ speech: 'this must not arrive anywhere' });
  await dictation.begin();
  await expect.poll(() => texts().length, { timeout: 5000 }).toBeGreaterThan(2);
  await dictation.cancel();
  expect(dictation.state.phase).toBe('ready');
  expect(read('dictation-sent.txt')).not.toContain('this');
  await dictation.begin();
});

it('canceling before the microphone turns on keeps it from turning on later', async () => {
  const { dictation, texts, events } = scenario({ speech: 'nobody may hear this' });
  const beginning = errorFrom(() => dictation.begin());
  await dictation.cancel();
  expect((await beginning).kind).toBe('canceled');
  await dictation.start();
  for (const waiting of [0, 15, 40]) {
    const after = dictation.begin().catch(() => undefined);
    await new Promise((r) => setTimeout(r, waiting));
    await dictation.cancel();
    await after;
    events.length = 0;
    await new Promise((r) => setTimeout(r, 250));
    expect(texts()).toEqual([]);
    expect(turnedOn(dictation)).toBe(false);
  }
  expect(events.some((e) => e.kind === 'stopped')).toBe(false);
  await dictation.begin();
  expect(turnedOn(dictation)).toBe(true);
});

it('turning it off while it opens is not a failure and does not break the next opening', async () => {
  const { dictation, events } = scenario({ speech: 'hi' });
  const first = errorFrom(() => dictation.start());
  await new Promise((r) => setTimeout(r, 300));
  dictation.turnOff();
  const second = dictation.start();
  expect((await first).kind).toBe('canceled');
  await second;
  expect(dictation.state.phase).toBe('ready');
  expect(events.some((e) => e.kind === 'state' && e.state.phase === 'failed')).toBe(false);
});
