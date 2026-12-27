import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { executar, erroDe, pastaTemporaria } from './apoio';

afterEach(() => vi.unstubAllEnvs());
const vivo = (pid: number) => { try { process.kill(pid, 0); return true; } catch { return false; } };

describe('interrupção', () => {
  async function pidsDe(pasta: string): Promise<number[]> {
    const arquivo = path.join(pasta, 'pids.json');
    await vi.waitFor(() => expect(JSON.parse(fs.readFileSync(arquivo, 'utf8'))).toHaveLength(2), { timeout: 8000 });
    return JSON.parse(fs.readFileSync(arquivo, 'utf8')) as number[];
  }

  it('cancelar encerra também os processos filhos', async () => {
    const pasta = pastaTemporaria();
    const controle = new AbortController();
    const erro = erroDe(() => executar('preso', { pasta, sinal: controle.signal }));
    const pids = await pidsDe(pasta);
    expect(pids.every(vivo)).toBe(true);
    controle.abort();
    expect((await erro).tipo).toBe('cancelado');
    await vi.waitFor(() => expect(pids.some(vivo)).toBe(false), { timeout: 3000 });
  });

  it('o tempo limite encerra e avisa', async () => {
    const pasta = pastaTemporaria();
    expect((await erroDe(() => executar('preso', { pasta, minutos: 0.03 }))).tipo).toBe('tempo');
    const pids = await pidsDe(pasta);
    await vi.waitFor(() => expect(pids.some(vivo)).toBe(false), { timeout: 3000 });
  });
});
