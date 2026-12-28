import { afterEach, describe, expect, it, vi } from 'vitest';
import { runWith, errorFrom, fake, generation } from './support';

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
    ['serverError', 'model'],
    ['dropped', 'program'],
    ['closed', 'program'],
    ['refusedOption', 'unusable'],
    ['ancient', 'outdated'],
    ['mute', 'unusable'],
  ])('%s becomes the error %s', async (scenario, kind) => {
    expect((await errorFrom(() => runWith(scenario))).kind).toBe(kind);
  });

  it('says what happened, and with which program, instead of only "try again"', async () => {
    const texts = async (scenario: string) => errorFrom(() => runWith(scenario));
    expect(await texts('ancient')).toMatchObject({ message: expect.stringMatching(/Claude Code 2\.1\.200, and the app needs 2\.1\.295 or newer/), command: 'claude update' });
    expect(await texts('mute')).toMatchObject({ message: expect.stringContaining(fake.command), command: expect.stringContaining('install.ps1'), details: expect.stringContaining('Exit code 9') });
    expect((await texts('dropped')).message).toBe('Claude Code said: internal failure');
    expect((await texts('dropped')).details).toMatch(/Exit code 3\nAnswer: internal failure\nClaude Code 2\.1\.357\n.+\nModel: the account's default/);
    expect((await texts('signedOut')).details).toBeUndefined();
    expect((await texts('closed')).message).toContain('exit code 7');
    expect((await texts('refusedOption')).message).toContain('--restricted');
    expect((await texts('serverError')).message).toContain('error 500');
    expect((await texts('model')).message).toContain('/model');
    expect((await texts('overload')).message).toContain('overloaded');
    expect((await texts('otherModel')).message).toContain('from Opus 5.6 to Sonnet 5.6');
  });

  it.each(['opus', 'opus[1m]', 'sonnet', 'haiku', 'fable', 'claude-opus-5-5', 'claude-sonnet-5-6', 'claude-haiku-5-5', 'claude-haiku-4-5-20251001', 'claude-fable-5-1', undefined])('works with the model %s', async (model) => {
    await expect(runWith('asked', { model })).resolves.toEqual(generation);
  });

  it('whoever chose only the family accepts its previous version, but never another family', async () => {
    vi.stubEnv('FAKE_ANSWERED_BY', 'claude-fable-5-1');
    await expect(runWith('asked', { model: 'fable' })).resolves.toEqual(generation);
    expect((await errorFrom(() => runWith('asked', { model: 'claude-fable-5-2' }))).kind).toBe('model');
    expect((await errorFrom(() => runWith('asked', { model: 'haiku' }))).kind).toBe('model');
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
