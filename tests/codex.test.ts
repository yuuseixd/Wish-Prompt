import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Executavel } from '../src/main/claude';
import { ambienteCodex, catalogoSeguro, classificarCodex, esquemaEstrito, executarCodex, localizarCodex, verificarCodex } from '../src/main/codex';
import { cancelarLogin, entrar, sair } from '../src/main/login';
import { esquemaAnalise, esquemaGeracao, esquemaGeracaoFinal, esquemaInterpretacaoPedida, type Schema } from '../src/main/schema';
import { erroDe, geracao, pastaTemporaria } from './apoio';

let dir: string;
let projeto: string;
let exe: Executavel;
const lido = (nome: string) => JSON.parse(fs.readFileSync(path.join(dir, nome), 'utf8'));
const executar = (cenario: string, extra: { minutos?: number; sinal?: AbortSignal; ferramentas?: string; pasta?: null } = {}) => {
  vi.stubEnv('FALSO_CENARIO', cenario);
  return executarCodex({ exe, pasta: projeto, instrucoes: 'instruções com ação', entrada: 'pedido "com" ação %PATH%', schema: esquemaGeracao, effort: 'medium', ferramentas: 'Read', minutos: 1, sinal: new AbortController().signal, ...extra });
};

beforeEach(() => {
  dir = pastaTemporaria();
  projeto = pastaTemporaria('Loja ação');
  fs.writeFileSync(path.join(projeto, 'leia.txt'), 'conteúdo');
  fs.writeFileSync(path.join(projeto, '.env'), 'ISCA');
  exe = { comando: process.execPath, antes: [path.join(import.meta.dirname, 'falso-codex.mjs')], casa: path.join(dir, 'casa') };
  vi.stubEnv('FALSO_DIR', dir);
  vi.stubEnv('FALSO_SAIDA', JSON.stringify(geracao));
  vi.stubEnv('OPENAI_API_KEY', 'chave-falsa');
  vi.stubEnv('CODEX_HOME', 'pasta-pessoal');
});
afterEach(() => vi.unstubAllEnvs());

describe('executar', () => {
  it('lê o projeto só pelo leitor, sem terminal, sem edição e sem chave no ambiente', async () => {
    await expect(executar('ok')).resolves.toEqual({ ...geracao, nova_pergunta: null });
    const c = lido('chamada-codex.json');
    expect(c.entrada).toBe('pedido "com" ação %PATH%');
    expect(c.instrucoes).toContain('instruções com ação');
    expect(c.ferramentas).toEqual(['ler']);
    expect(c.leituras).toEqual({ 'leia.txt': 'conteúdo\n', '.env': 'NEGADO: arquivo protegido.' });
    expect(c.catalogo.models).toEqual([expect.objectContaining({ slug: 'gpt-6.3-astra', apply_patch_tool_type: null, shell_type: 'disabled', experimental_supported_tools: [] })]);
    expect(c.args).toEqual(expect.arrayContaining(['--ephemeral', '--ignore-user-config', '--ignore-rules', 'read-only', 'shell_tool', 'unified_exec', 'approval_policy="never"', 'cli_auth_credentials_store="keyring"']));
    // O Codex roda em uma pasta vazia, e nem o caminho do projeto chega a ele.
    expect(c.naPasta).toEqual([]);
    expect(c.args.join(' ')).not.toContain('Loja');
    expect(fs.existsSync(c.pasta)).toBe(false);
    expect(c.env.CODEX_HOME).toBe(exe.casa);
    expect(c.env.OPENAI_API_KEY).toBeUndefined();
    expect(c.args.join(' ')).not.toContain(c.env.WISH_PROMPT_LEITOR);
  });

  it('sem projeto, não recebe leitor nem instrução de como ler', async () => {
    await executar('ok', { pasta: null, ferramentas: '' });
    const c = lido('chamada-codex.json');
    expect(c.args.join(' ')).not.toContain('mcp_servers');
    expect(c.instrucoes).not.toContain('ARQUIVOS DO PROJETO');
    expect(c.env.WISH_PROMPT_LEITOR).toBeUndefined();
    expect(c.naPasta).toEqual([]);
  });

  it('libera listar e procurar só quando a etapa pede', async () => {
    await executar('ok', { ferramentas: 'Read,Glob,Grep' });
    expect(lido('chamada-codex.json').ferramentas).toEqual(['ler', 'listar', 'procurar']);
  });

  it.each([
    ['limite', 'limite'], ['limiteSemHora', 'limite'], ['semLogin', 'sem_login'], ['modelo', 'modelo'], ['rede', 'rede'], ['formatoRecusado', 'outro'], ['caiu', 'outro'],
    ['semFormato', 'resposta_invalida'], ['antigo', 'nao_instalado'],
  ])('%s vira o erro %s', async (cenario, tipo) => {
    expect((await erroDe(() => executar(cenario))).tipo).toBe(tipo);
  });

  it.each(['terminal', 'edicao'])('encerra na hora se o Codex tentar usar %s', async (cenario) => {
    expect((await erroDe(() => executar(cenario))).mensagem).toContain('ferramenta que o app não permite');
  });

  it('cancela e respeita o tempo limite', async () => {
    const controle = new AbortController();
    const chamada = erroDe(() => executar('preso', { sinal: controle.signal }));
    setTimeout(() => controle.abort(), 700);
    expect((await chamada).tipo).toBe('cancelado');
    expect((await erroDe(() => executar('preso', { minutos: 0.01 }))).tipo).toBe('tempo');
  });

  it('as mensagens falam do ChatGPT, com o horário quando ele vem', () => {
    expect(classificarCodex("You've hit your usage limit. Try again at 3:45 PM.").erro.mensagem).toContain('3:45 PM');
    expect(classificarCodex('last status: 401 Unauthorized').erro.titulo).toContain('ChatGPT');
    expect(classificarCodex('last status: 503').erro).toMatchObject({ tipo: 'modelo', titulo: expect.stringContaining('GPT') });
  });
});

describe('formato', () => {
  const conferir = (s: Schema) => {
    if (s.properties) {
      expect(s.additionalProperties).toBe(false);
      expect(s.required).toEqual(Object.keys(s.properties));
    }
    for (const filho of [...Object.values(s.properties ?? {}), ...(s.items ? [s.items] : []), ...(s.anyOf ?? [])]) conferir(filho);
  };
  it.each(Object.entries({ esquemaAnalise, esquemaGeracao, esquemaGeracaoFinal, esquemaInterpretacaoPedida }))('%s cumpre as regras da OpenAI', (_, s) => conferir(esquemaEstrito(s)));

  it('o campo opcional aceita null, e o esquema original não muda', () => {
    expect(esquemaEstrito(esquemaGeracao).properties!.nova_pergunta!.anyOf).toEqual([expect.objectContaining({ type: 'object' }), { type: 'null' }]);
    expect(esquemaGeracao.required).not.toContain('nova_pergunta');
  });

  it('recusa um Codex em que não dá para desligar a edição', async () => {
    expect((await erroDe(() => catalogoSeguro('{"models":[{"slug":"gpt-6.3-astra"}]}'))).comando).toContain('install.ps1');
    expect((await erroDe(() => catalogoSeguro('texto'))).tipo).toBe('nao_instalado');
  });
});

describe('localizar', () => {
  const criar = (...partes: string[]) => {
    const arquivo = path.join(dir, ...partes);
    fs.mkdirSync(path.dirname(arquivo), { recursive: true });
    fs.writeFileSync(arquivo, '');
    return arquivo;
  };
  it('acha pelo PATH, pelo instalador oficial e dentro do pacote do npm', async () => {
    expect((await erroDe(() => localizarCodex(exe.casa!, { Path: dir }))).titulo).toBe('Codex não encontrado');
    const pacote = process.arch === 'arm64' ? ['codex-win32-arm64', 'vendor', 'aarch64-pc-windows-msvc'] : ['codex-win32-x64', 'vendor', 'x86_64-pc-windows-msvc'];
    const npm = criar('npm', 'node_modules', '@openai', 'codex', 'node_modules', '@openai', ...pacote, 'bin', 'codex.exe');
    expect(localizarCodex(exe.casa!, { APPDATA: dir })).toEqual({ comando: npm, antes: [], casa: exe.casa });
    const oficial = criar('Programs', 'OpenAI', 'Codex', 'bin', 'codex.exe');
    expect(localizarCodex(exe.casa!, { LOCALAPPDATA: dir, APPDATA: dir }).comando).toBe(oficial);
    const noPath = criar('bin', 'codex.exe');
    expect(localizarCodex(exe.casa!, { Path: `.;"${path.join(dir, 'bin')}"`, LOCALAPPDATA: dir }).comando).toBe(noPath);
  });

  it('ambiente: sem chaves, com a pasta do app e sem proxy para o leitor', () => {
    expect(ambienteCodex({ OPENAI_API_KEY: 'x', codex_api_key: 'x', CODEX_HOME: 'pessoal', NO_PROXY: 'a.com', Path: 'p' }, 'casa')).toEqual({ Path: 'p', CODEX_HOME: 'casa', NO_PROXY: 'a.com,127.0.0.1' });
  });
});

describe('login', () => {
  const navegador = (resposta: string) => fs.writeFileSync(path.join(dir, 'navegador'), resposta);

  it('entra pelo login oficial, guarda no cofre do Windows e sai só deste app', async () => {
    vi.stubEnv('FALSO_CENARIO', 'deslogado');
    expect(await erroDe(() => verificarCodex(exe))).toMatchObject({ tipo: 'sem_login', titulo: expect.stringContaining('ChatGPT') });
    navegador('aceitou');
    await entrar(exe, 'assinatura');
    const { args, env } = lido('login-chatgpt.json');
    expect(args).toEqual(['login', '-c', 'cli_auth_credentials_store="keyring"', '-c', 'forced_login_method="chatgpt"']);
    expect(env.CODEX_HOME).toBe(exe.casa);
    expect(env.OPENAI_API_KEY).toBeUndefined();
    await expect(verificarCodex(exe)).resolves.toEqual({ ia: 'chatgpt', cobranca: 'assinatura', plano: null });
    await sair(exe);
    expect((await erroDe(() => verificarCodex(exe))).tipo).toBe('sem_login');
  });

  it('chave de API não vale como login, e resposta estranha é explicada', async () => {
    vi.stubEnv('FALSO_CENARIO', 'chave');
    expect((await erroDe(() => verificarCodex(exe))).tipo).toBe('sem_login');
    vi.stubEnv('FALSO_CENARIO', 'ilegivel');
    expect((await erroDe(() => verificarCodex(exe))).tipo).toBe('outro');
  });

  it('recusar e cancelar não deixam login', async () => {
    navegador('recusou');
    expect(await erroDe(() => entrar(exe, 'assinatura'))).toMatchObject({ tipo: 'login', mensagem: expect.stringContaining('OpenAI') });
    const chamada = erroDe(() => entrar(exe, 'assinatura'));
    setTimeout(cancelarLogin, 500);
    expect((await chamada).tipo).toBe('cancelado');
  });
});
