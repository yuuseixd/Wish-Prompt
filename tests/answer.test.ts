import { afterEach, describe, expect, it, vi } from 'vitest';
import { runWith, errorFrom, generation } from './support';

afterEach(() => vi.unstubAllEnvs());

describe('answer', () => {
  it('joins lines that arrive in pieces', async () => {
    await expect(runWith('broken')).resolves.toEqual(generation);
  });

  it.each([
    ['withoutOutput', 'invalid_answer'],
    ['key', 'api_key'],
    ['old', 'outdated'],
    ['otherModel', 'model'],
    ['model', 'model'],
    ['overload', 'model'],
    ['signedOut', 'signed_out'],
    ['invalidKey', 'signed_out'],
    ['network', 'network'],
    ['dropped', 'other'],
  ])('%s becomes the error %s', async (scenario, kind) => {
    expect((await errorFrom(() => runWith(scenario))).kind).toBe(kind);
  });

  it('with pay-as-you-go billing accepted, the API key answers', async () => {
    await expect(runWith('keyOk', { acceptsUsage: true })).resolves.toEqual(generation);
    expect((await errorFrom(() => runWith('keyOk'))).kind).toBe('api_key');
  });

  it('refuses JSON outside the schema', async () => {
    expect((await errorFrom(() => runWith('ok', { output: { ...generation, parts: [{ text: 'a', origins: [] }] } }))).kind).toBe('invalid_answer');
    expect((await errorFrom(() => runWith('ok', { output: { ...generation, extra: 1 } }))).kind).toBe('invalid_answer');
  });

  it('says when the limit resets', async () => {
    const time = new Intl.DateTimeFormat('en-US', { hour: '2-digit', minute: '2-digit' }).format(1798244400 * 1000);
    expect(await errorFrom(() => runWith('limitEvent'))).toMatchObject({ kind: 'limit', message: expect.stringContaining(time) });
    expect(await errorFrom(() => runWith('limitText'))).toMatchObject({ kind: 'limit', message: expect.stringContaining('Mon 12:00am') });
    expect((await errorFrom(() => runWith('limitWithoutTime'))).kind).toBe('limit');
  });
});
