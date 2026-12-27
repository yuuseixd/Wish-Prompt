import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { limparAmbiente, localizarClaude, montarArgumentos, verificarLogin } from '../src/main/claude';
import { erroDe, executar, falso, pastaTemporaria, geracao } from './apoio';

afterEach(() => vi.unstubAllEnvs());

describe('comando', () => {
  it('limita as ferramentas à leitura e protege arquivos sensíveis', () => {
    const args = montarArgumentos({ effort: 'medium', schema: { type: 'object' }, arquivoInstrucoes: 'C:\\a b\\i.md', ferramentas: 'Read,Glob,Grep' });
    const valor = (opcao: string) => args[args.indexOf(opcao) + 1];
    expect(valor('--model')).toBe('claude-opus-5-6');
    expect(valor('--tools')).toBe('Read,Glob,Grep');
    expect(valor('--permission-mode')).toBe('dontAsk');
    expect(args).toEqual(expect.arrayContaining(['--safe-mode', '--restricted', '--strict-mcp-config', '--no-session-persistence']));
    expect(args.slice(args.indexOf('--disallowedTools') + 1)).toEqual(expect.arrayContaining(['mcp__*', 'Read(.env)', 'Read(.env.*)', 'Read(*.pem)']));
    expect(args).not.toContain('--bare');
  });

  it('remove chaves e variáveis de outra sessão, sem perder o resto', () => {
    const env = limparAmbiente({ ANTHROPIC_API_KEY: 'x', anthropic_auth_token: 'x', ANTHROPIC_BASE_URL: 'x', CLAUDECODE: '1', CLAUDE_CODE_USE_BEDROCK: '1', CLAUDE_CONFIG_DIR: 'c', Path: 'p', HTTPS_PROXY: 'h' });
    expect(env).toEqual({ CLAUDE_CONFIG_DIR: 'c', Path: 'p', HTTPS_PROXY: 'h' });
  });

  it('entrega o pedido por stdin sem alterar, em pasta com caracteres especiais', async () => {
    vi.stubEnv('ANTHROPIC_API_KEY', 'chave-falsa');
    const pasta = pastaTemporaria();
    const entrada = 'ação "aspas" \'simples\' `crase` %PATH% $env:X & | > ^ 🙂\nlinha 2';
    await expect(executar('ok', { pasta, entrada })).resolves.toEqual(geracao);
    const chamada = JSON.parse(fs.readFileSync(path.join(pasta, 'chamada.json'), 'utf8'));
    expect(chamada.entrada).toBe(entrada);
    expect(chamada.args.join(' ')).not.toContain('aspas');
    expect(chamada.textoInstrucoes).toBe('instruções com ação');
    expect(chamada.env).not.toContain('ANTHROPIC_API_KEY');
    expect(fs.existsSync(path.dirname(chamada.instrucoes))).toBe(false);
  });
});

describe('localizar', () => {
  it('acha o claude.exe no PATH e no local padrão', () => {
    const casa = pastaTemporaria();
    const bin = path.join(casa, '.local', 'bin');
    fs.mkdirSync(bin, { recursive: true });
    fs.writeFileSync(path.join(bin, 'claude.exe'), '');
    expect(localizarClaude({}, casa).comando).toBe(path.join(bin, 'claude.exe'));
    expect(localizarClaude({ Path: `"${bin}"` }, os.tmpdir()).comando).toBe(path.join(bin, 'claude.exe'));
  });

  it('explica quando só existe o claude.cmd e quando não existe nada', async () => {
    const pasta = pastaTemporaria();
    expect((await erroDe(() => localizarClaude({ PATH: pasta }, pasta))).tipo).toBe('nao_instalado');
    fs.writeFileSync(path.join(pasta, 'claude.cmd'), '');
    const erro = await erroDe(() => localizarClaude({ PATH: pasta }, pasta));
    expect(erro).toMatchObject({ tipo: 'nao_instalado', mensagem: expect.stringContaining('claude.cmd') });
  });
});

describe('login', () => {
  it.each([['chave', 'chave_api'], ['deslogado', 'sem_login'], ['ilegivel', 'outro']])('%s vira o erro %s', async (cenario, tipo) => {
    vi.stubEnv('FALSO_CENARIO', cenario);
    expect((await erroDe(() => verificarLogin(falso))).tipo).toBe(tipo);
  });

  it('aceita a assinatura e só lê a forma de login e o plano', async () => {
    vi.stubEnv('FALSO_CENARIO', 'ok');
    await expect(verificarLogin(falso)).resolves.toEqual({ cobranca: 'assinatura', plano: 'pro' });
  });

  it('aceita chave de API só depois do ok da pessoa', async () => {
    vi.stubEnv('FALSO_CENARIO', 'chave');
    await expect(verificarLogin({ ...falso, aceitaUso: true })).resolves.toEqual({ cobranca: 'uso', plano: null });
  });
});
