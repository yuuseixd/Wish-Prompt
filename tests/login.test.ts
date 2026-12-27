import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { verificarLogin } from '../src/main/claude';
import { cancelarLogin, entrar, sair } from '../src/main/login';
import { erroDe, falso, pastaTemporaria } from './apoio';

let dir: string;
const navegador = (resposta: string) => fs.writeFileSync(path.join(dir, 'navegador'), resposta);
const chamada = async () => {
  const arquivo = path.join(dir, 'login-chamada.json');
  await vi.waitFor(() => expect(fs.readFileSync(arquivo, 'utf8')).toMatch(/}$/), 5000);
  return JSON.parse(fs.readFileSync(arquivo, 'utf8')) as { args: string[]; pid: number; env: string[] };
};
const vivo = (pid: number) => {
  try {
    return process.kill(pid, 0);
  } catch {
    return false;
  }
};

beforeEach(() => {
  dir = pastaTemporaria();
  vi.stubEnv('FALSO_DIR', dir);
  vi.stubEnv('FALSO_CENARIO', 'deslogado');
  vi.stubEnv('ANTHROPIC_API_KEY', 'chave-falsa');
});
afterEach(() => vi.unstubAllEnvs());

describe('entrar', () => {
  it.each([['assinatura', '--claudeai'], ['uso', '--console']] as const)('%s usa o login oficial com %s, sem chave no ambiente', async (cobranca, opcao) => {
    navegador('aceitou');
    await entrar(falso, cobranca);
    const { args, env } = await chamada();
    expect(args).toEqual(['auth', 'login', opcao]);
    expect(env).not.toContain('ANTHROPIC_API_KEY');
    await expect(verificarLogin({ ...falso, aceitaUso: true })).resolves.toMatchObject({ cobranca });
  });

  it('recusa no navegador vira erro e a pessoa continua sem conta', async () => {
    navegador('recusou');
    expect((await erroDe(() => entrar(falso, 'assinatura'))).tipo).toBe('login');
    expect((await erroDe(() => verificarLogin(falso))).tipo).toBe('sem_login');
  });

  it('cancelar encerra o processo, e só um login roda por vez', async () => {
    const primeiro = erroDe(() => entrar(falso, 'assinatura'));
    const { pid } = await chamada();
    expect((await erroDe(() => entrar(falso, 'uso'))).tipo).toBe('ocupado');
    cancelarLogin();
    expect((await primeiro).tipo).toBe('cancelado');
    expect(vivo(pid)).toBe(false);
  });

  it('desiste depois do tempo limite', async () => {
    const erro = await erroDe(() => entrar(falso, 'assinatura', 0.005));
    expect(erro).toMatchObject({ tipo: 'login', mensagem: expect.stringContaining('minutos') });
  });

  it('explica quando o programa não inicia', async () => {
    expect((await erroDe(() => entrar({ comando: path.join(dir, 'nao-existe.exe'), antes: [] }, 'assinatura'))).tipo).toBe('login');
  });
});

it('sair apaga o login', async () => {
  navegador('aceitou');
  await entrar(falso, 'assinatura');
  await sair(falso);
  expect((await erroDe(() => verificarLogin(falso))).tipo).toBe('sem_login');
});
