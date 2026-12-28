import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { runWith, errorFrom, tempFolder } from './support';

afterEach(() => vi.unstubAllEnvs());
const alive = (pid: number) => { try { process.kill(pid, 0); return true; } catch { return false; } };

describe('interruption', () => {
  async function pidsOf(folder: string): Promise<number[]> {
    const file = path.join(folder, 'pids.json');
    await vi.waitFor(() => expect(JSON.parse(fs.readFileSync(file, 'utf8'))).toHaveLength(2), { timeout: 8000 });
    return JSON.parse(fs.readFileSync(file, 'utf8')) as number[];
  }

  it('canceling also stops the child processes', async () => {
    const folder = tempFolder();
    const controller = new AbortController();
    const error = errorFrom(() => runWith('stuck', { folder, signal: controller.signal }));
    const pids = await pidsOf(folder);
    expect(pids.every(alive)).toBe(true);
    controller.abort();
    expect((await error).kind).toBe('canceled');
    await vi.waitFor(() => expect(pids.some(alive)).toBe(false), { timeout: 3000 });
  });

  it('the time limit stops it and says so', async () => {
    const folder = tempFolder();
    expect((await errorFrom(() => runWith('stuck', { folder, minutes: 0.03 }))).kind).toBe('timeout');
    const pids = await pidsOf(folder);
    await vi.waitFor(() => expect(pids.some(alive)).toBe(false), { timeout: 3000 });
  });
});
