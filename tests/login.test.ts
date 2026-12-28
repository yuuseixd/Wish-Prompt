import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { verifyLogin } from '../src/main/claude';
import { cancelLogin, signIn, signOut } from '../src/main/login';
import { errorFrom, fake, tempFolder } from './support';

let dir: string;
const browser = (answer: string) => fs.writeFileSync(path.join(dir, 'browser'), answer);
const call = async () => {
  const file = path.join(dir, 'login-call.json');
  await vi.waitFor(() => expect(fs.readFileSync(file, 'utf8')).toMatch(/}$/), 5000);
  return JSON.parse(fs.readFileSync(file, 'utf8')) as { args: string[]; pid: number; env: string[] };
};
const alive = (pid: number) => {
  try {
    return process.kill(pid, 0);
  } catch {
    return false;
  }
};

beforeEach(() => {
  dir = tempFolder();
  vi.stubEnv('FAKE_DIR', dir);
  vi.stubEnv('FAKE_SCENARIO', 'signedOut');
  vi.stubEnv('ANTHROPIC_API_KEY', 'fake-key');
});
afterEach(() => vi.unstubAllEnvs());

describe('signIn', () => {
  it.each([['subscription', '--claudeai'], ['usage', '--console']] as const)('%s uses the official sign-in with %s, with no key in the environment', async (billing, option) => {
    browser('accepted');
    await signIn(fake, billing);
    const { args, env } = await call();
    expect(args).toEqual(['auth', 'login', option]);
    expect(env).not.toContain('ANTHROPIC_API_KEY');
    await expect(verifyLogin({ ...fake, acceptsUsage: true })).resolves.toMatchObject({ billing });
  });

  it('declining in the browser becomes an error and the person stays signed out', async () => {
    browser('declined');
    expect((await errorFrom(() => signIn(fake, 'subscription'))).kind).toBe('login');
    expect((await errorFrom(() => verifyLogin(fake))).kind).toBe('signed_out');
  });

  it('canceling stops the process, and only one sign-in runs at a time', async () => {
    const first = errorFrom(() => signIn(fake, 'subscription'));
    const { pid } = await call();
    expect((await errorFrom(() => signIn(fake, 'usage'))).kind).toBe('busy');
    cancelLogin();
    expect((await first).kind).toBe('canceled');
    expect(alive(pid)).toBe(false);
  });

  it('gives up after the time limit', async () => {
    const error = await errorFrom(() => signIn(fake, 'subscription', 0.005));
    expect(error).toMatchObject({ kind: 'login', message: expect.stringContaining('minutes') });
  });

  it('explains when the program does not start', async () => {
    expect((await errorFrom(() => signIn({ command: path.join(dir, 'does-not-exist.exe'), before: [] }, 'subscription'))).kind).toBe('login');
  });
});

it('signing out deletes the sign-in', async () => {
  browser('accepted');
  await signIn(fake, 'subscription');
  await signOut(fake);
  expect((await errorFrom(() => verifyLogin(fake))).kind).toBe('signed_out');
});
