import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { ALTERACAO, PADRAO } from '../src/main/config';
import { carregarContexto, compartilhar, conferirAnalise, ignorarNoGit, resolverConflito, salvarAnalise, salvarEdicao } from '../src/main/contexto';
import { citado, fotografar } from '../src/main/fotografia';
import { lerManifesto, versaoPrincipal } from '../src/main/manifestos';
import { Rascunhos } from '../src/main/rascunhos';
import { Tradutor } from '../src/main/tradutor';
import type { EstadoAnalise } from '../src/shared/tipos';
import { analise, erroDe, falso, pastaTemporaria } from './apoio';

const git = (pasta: string, ...args: string[]) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd: pasta, stdio: 'pipe' });
function escrever(pasta: string, nome: string, texto: string) {
  fs.mkdirSync(path.dirname(path.join(pasta, nome)), { recursive: true });
  fs.writeFileSync(path.join(pasta, nome), texto);
}
const mover = (pasta: string, de: string, para: string) => {
  fs.mkdirSync(path.dirname(path.join(pasta, para)), { recursive: true });
  fs.renameSync(path.join(pasta, de), path.join(pasta, para));
};
const pacote = (extra: object = {}) => JSON.stringify({ name: 'loja', version: '1.0.0', main: 'src/index.ts', scripts: { dev: 'vite', test: 'vitest' }, dependencies: { react: '^18.2.0' }, ...extra });

/** Projeto com 40 arquivos, para um arquivo a mais não passar do limite de 20%. */
async function projeto(comGit = true) {
  const pasta = pastaTemporaria();
  if (comGit) git(pasta, 'init', '-q');
  escrever(pasta, '.gitignore', 'saida/\nnode_modules/\n');
  escrever(pasta, 'package.json', pacote());
  escrever(pasta, 'vite.config.ts', 'export default {}');
  escrever(pasta, 'src/index.ts', 'inicio');
  escrever(pasta, 'src/saldo.ts', 'regra do saldo');
  for (let i = 0; i < 35; i++) escrever(pasta, `src/telas/tela ${i}.ts`, `tela ${i}`);
  await analisar(pasta);
  return pasta;
}
const analisar = async (pasta: string) => salvarAnalise(pasta, analise, await fotografar(pasta));
const textos = (e: EstadoAnalise) => ('mudancas' in e ? e.mudancas.map((m) => `${m.tipo}: ${m.texto}`) : e.estado);
const mudancas = async (pasta: string) => textos(await conferirAnalise(pasta));

describe.each([true, false])('continua em dia (git: %s)', (comGit) => {
  it('sem mudança e com edição comum, contando os arquivos editados', async () => {
    const pasta = await projeto(comGit);
    expect(await conferirAnalise(pasta)).toEqual({ estado: 'em_dia', mudancas: [], editados: 0, outros: 0 });
    escrever(pasta, 'src/index.ts', 'outro texto');
    escrever(pasta, 'src/telas/tela 1.ts', 'mais texto');
    expect(await conferirAnalise(pasta)).toEqual({ estado: 'em_dia', mudancas: [], editados: 2, outros: 0 });
  });

  it('com node_modules, build, cache, log e .wish-prompt mexidos', async () => {
    const pasta = await projeto(comGit);
    for (const nome of ['node_modules/x/package.json', 'dist/app.js', 'build/a/b.js', '.cache/c', 'logs/hoje.txt', 'erro.log', 'src/node_modules/y/i.js', '.wish-prompt/nota.md']) escrever(pasta, nome, '{}');
    expect(await conferirAnalise(pasta)).toEqual({ estado: 'em_dia', mudancas: [], editados: 0, outros: 0 });
  });
});

describe('não conta como alteração', () => {
  it('o que está no .gitignore, mesmo quando entra nele depois', async () => {
    const pasta = await projeto();
    escrever(pasta, 'saida/a.txt', 'x');
    fs.mkdirSync(path.join(pasta, 'saida/vazia'));
    expect(await mudancas(pasta)).toEqual([]);
    escrever(pasta, '.gitignore', 'saida/\nnode_modules/\nsrc/telas/\n');
    expect(await mudancas(pasta)).toEqual([]);
  });

  it('salvar sem mudar o texto, trocar o fim de linha ou fazer commit', async () => {
    const pasta = await projeto();
    escrever(pasta, 'vite.config.ts', 'export default {}');
    fs.utimesSync(path.join(pasta, 'vite.config.ts'), 1, 1);
    git(pasta, 'add', '-A');
    git(pasta, 'commit', '-qm', 'um');
    expect(await conferirAnalise(pasta)).toMatchObject({ estado: 'em_dia', editados: 0 });
  });

  it('versão menor de dependência e versão do próprio pacote', async () => {
    const pasta = await projeto();
    escrever(pasta, 'package.json', pacote({ version: '2.0.0', dependencies: { react: '^18.9.1' } }));
    expect(await mudancas(pasta)).toEqual([]);
  });

  it('poucos arquivos novos em pasta que já existe', async () => {
    const pasta = await projeto();
    escrever(pasta, 'src/telas/nova.ts', 'nova');
    expect(await conferirAnalise(pasta)).toMatchObject({ estado: 'em_dia', outros: 1 });
  });

  it('o que o próprio app escreve no projeto', async () => {
    const pasta = await projeto();
    salvarEdicao(pasta, 'corrigido', carregarContexto(pasta)!.markdown);
    await ignorarNoGit(pasta);
    await compartilhar(pasta);
    expect(await conferirAnalise(pasta)).toEqual({ estado: 'em_dia', mudancas: [], editados: 0, outros: 0 });
  });

  it('package.json quebrado no meio de uma edição', async () => {
    const pasta = await projeto();
    escrever(pasta, 'package.json', '{ "name": ');
    expect(await mudancas(pasta)).toEqual([]);
  });
});

describe('alteração importante, listada exatamente', () => {
  const casos: [string, (pasta: string) => void, string[]][] = [
    ['pasta principal criada, mesmo vazia', (p) => fs.mkdirSync(path.join(p, 'servidor')), ['pasta: Criada: servidor']],
    ['pasta de segundo nível criada', (p) => escrever(p, 'src/api/rota.ts', 'r'), ['pasta: Criada: src/api']],
    ['pasta com subpasta aparece uma vez', (p) => escrever(p, 'servidor/api/rota.ts', 'r'), ['pasta: Criada: servidor']],
    ['pasta renomeada', (p) => mover(p, 'src/telas', 'src/paginas'), ['pasta: Renomeada: src/telas para src/paginas', 'volume: 35 de 40 arquivos criados, removidos ou movidos']],
    ['pasta removida', (p) => fs.rmSync(path.join(p, 'src/telas'), { recursive: true }), ['pasta: Removida: src/telas', 'volume: 35 de 40 arquivos criados, removidos ou movidos']],
    ['dependência adicionada', (p) => escrever(p, 'package.json', pacote({ dependencies: { react: '^18.2.0', zod: '^4.0.0' } })), ['dependencia: Adicionada: zod ^4.0.0 (package.json)']],
    ['dependência removida', (p) => escrever(p, 'package.json', pacote({ dependencies: {} })), ['dependencia: Removida: react ^18.2.0 (package.json)']],
    ['versão principal trocada', (p) => escrever(p, 'package.json', pacote({ dependencies: { react: '^19.0.0' } })), ['dependencia: Alterada: react, de ^18.2.0 para ^19.0.0 (package.json)']],
    ['comando alterado', (p) => escrever(p, 'package.json', pacote({ scripts: { dev: 'vite --host', test: 'vitest' } })), ['comando: Alterado: dev, de vite para vite --host (package.json)']],
    ['ponto de entrada alterado', (p) => escrever(p, 'package.json', pacote({ main: 'src/app.ts' })), ['entrada: Alterado: main, de src/index.ts para src/app.ts (package.json)']],
    ['configuração de build alterada', (p) => escrever(p, 'vite.config.ts', 'export default { base: 1 }'), ['configuracao: Alterada: vite.config.ts']],
    ['configuração de build criada', (p) => escrever(p, 'tsconfig.json', '{}'), ['configuracao: Criada: tsconfig.json']],
    // O contexto de exemplo cita src/saldo.ts:10 e src/index.ts.
    ['arquivo citado que sumiu', (p) => fs.rmSync(path.join(p, 'src/saldo.ts')), ['citado: Sumiu: src/saldo.ts']],
    ['arquivo citado que mudou de lugar', (p) => mover(p, 'src/saldo.ts', 'src/telas/saldo.ts'), ['citado: Mudou de lugar: src/saldo.ts para src/telas/saldo.ts']],
  ];

  it.each(casos)('%s', async (_nome, mudar, esperado) => {
    const pasta = await projeto();
    mudar(pasta);
    expect((await conferirAnalise(pasta)).estado).toBe('alterado');
    expect(await mudancas(pasta)).toEqual(esperado);
    await analisar(pasta);
    expect((await conferirAnalise(pasta)).estado).toBe('em_dia');
  });

  it('respeita o limite de arquivos: 20% ainda é verde, acima disso não', async () => {
    const pasta = await projeto();
    expect(ALTERACAO.limiteDeArquivos).toBe(0.2);
    for (let i = 0; i < 8; i++) escrever(pasta, `src/telas/nova ${i}.ts`, `nova ${i}`);
    expect(await conferirAnalise(pasta)).toMatchObject({ estado: 'em_dia', outros: 8 });
    escrever(pasta, 'src/telas/nova 8.ts', 'nova 8');
    expect(await conferirAnalise(pasta)).toMatchObject({ estado: 'alterado', mudancas: [{ tipo: 'volume', texto: '9 de 40 arquivos criados, removidos ou movidos', detalhes: expect.arrayContaining(['Criado: src/telas/nova 8.ts']) }] });
  });
});

describe('base de comparação', () => {
  it('análise antiga fica neutra e volta a comparar depois de analisar', async () => {
    const pasta = pastaTemporaria();
    escrever(pasta, 'a.ts', 'a');
    salvarAnalise(pasta, analise);
    expect(await conferirAnalise(pasta)).toEqual({ estado: 'sem_base' });
    await analisar(pasta);
    expect((await conferirAnalise(pasta)).estado).toBe('em_dia');
  });

  it('fotografia ilegível ou de outra análise nunca vira verde', async () => {
    const pasta = await projeto();
    const arquivo = path.join(pasta, '.wish-prompt', 'fotografia.json');
    const boa = JSON.parse(fs.readFileSync(arquivo, 'utf8'));
    for (const ruim of ['{', JSON.stringify({ ...boa, analisadoEm: '2020-01-01T00:00:00.000Z' })]) {
      fs.writeFileSync(arquivo, ruim);
      expect(await conferirAnalise(pasta)).toEqual({ estado: 'sem_base' });
    }
  });

  it.each(['rede', 'semSaida'])('análise que falha (%s) mantém o estado anterior', async (cenario) => {
    const pasta = await projeto();
    fs.mkdirSync(path.join(pasta, 'servidor'));
    vi.stubEnv('FALSO_DIR', pastaTemporaria());
    vi.stubEnv('FALSO_CENARIO', cenario);
    const t = new Tradutor(() => falso, () => PADRAO, new Rascunhos(pastaTemporaria()), () => '', () => 'en');
    await erroDe(() => t.analisar(pasta, false));
    vi.unstubAllEnvs();
    expect(await mudancas(pasta)).toEqual(['pasta: Criada: servidor']);
  });

  it('com contexto editado, o vermelho só sai depois da decisão, e o texto da pessoa fica', async () => {
    const pasta = await projeto();
    salvarEdicao(pasta, 'meu texto', carregarContexto(pasta)!.markdown);
    fs.mkdirSync(path.join(pasta, 'servidor'));
    expect((await analisar(pasta)).tipo).toBe('conflito');
    expect((await conferirAnalise(pasta)).estado).toBe('alterado');
    expect(resolverConflito(pasta, false).markdown).toBe('meu texto');
    expect((await conferirAnalise(pasta)).estado).toBe('em_dia');
  });

  it('pasta apagada é erro, e não projeto alterado', async () => {
    const pasta = await projeto();
    const base = await fotografar(pasta);
    fs.rmSync(pasta, { recursive: true, force: true });
    await expect(fotografar(pasta, base)).rejects.toThrow();
  });
});

it('não executa programa configurado no .git do projeto', async () => {
  const pasta = await projeto();
  const prova = path.join(pasta, 'executou').replaceAll('\\', '/');
  git(pasta, 'config', 'core.fsmonitor', `touch '${prova.replaceAll("'", "'\\''")}'; false`);
  await conferirAnalise(pasta);
  expect(fs.existsSync(prova)).toBe(false);
});

it('não guarda hash de arquivo sensível', async () => {
  const pasta = await projeto(false);
  escrever(pasta, '.env', 'SENHA=1');
  escrever(pasta, 'chave.pem', 'x');
  const { arquivos } = await fotografar(pasta);
  expect(arquivos['.env']).toHaveLength(2);
  expect(arquivos['chave.pem']).toHaveLength(2);
  expect(arquivos['src/index.ts']).toHaveLength(3);
});

it('acha o caminho citado sem confundir com outro parecido', () => {
  expect(citado('regra (src/saldo.ts:10)', 'src/saldo.ts')).toBe(true);
  expect(citado('Veja src/saldo.ts.', 'src/saldo.ts')).toBe(true);
  expect(citado('app/[id]/(loja)/page.tsx', 'app/[id]/(loja)/page.tsx')).toBe(true);
  for (const texto of ['src/saldo.tsx', 'lib/src/saldo.ts', 'src/saldo.ts/x', 'xsrc/saldo.ts']) expect(citado(texto, 'src/saldo.ts'), texto).toBe(false);
});

describe('arquivos de dependências', () => {
  it.each([['^18.2.0', '18'], ['~1.2', '1'], ['>=4,<5', '4'], ['v2.1.0', '2'], ['roblox/roact@1.4.0', '1'], ['npm:react@19.0.0', '19'], ['latest', 'latest'], ['', '']])('versão principal de "%s" é "%s"', (versao, principal) => {
    expect(versaoPrincipal(versao)).toBe(principal);
  });

  it.each([
    ['requirements.txt', '# c\n-r base.txt\nDjango>=4.2,<5 # web\nuvicorn[standard]==0.30 ; python_version>"3"\n', { django: '>=4.2,<5', uvicorn: '==0.30' }],
    ['pyproject.toml', '[project]\ndependencies = [\n  "httpx>=0.27",\n  "uvicorn[standard]", # x\n]\n[project.optional-dependencies]\ndev = ["pytest>=8"]\n', { httpx: '>=0.27', uvicorn: '', pytest: '>=8' }],
    ['pyproject.toml', '[tool.poetry.dependencies]\npython = "^3.12"\nflask = { version = "^3.0", extras = ["async"] }\n', { python: '^3.12', flask: '^3.0' }],
    ['Cargo.toml', '[package]\nversion = "1.0.0"\n[dependencies]\nserde = { version = "1.0", features = ["derive"] }\n[dev-dependencies.insta]\nversion = "2"\n', { serde: '1.0', insta: '2' }],
    ['wally.toml', '[dependencies]\nRoact = "roblox/roact@1.4.0"\n', { Roact: 'roblox/roact@1.4.0' }],
    ['go.mod', 'module x\nrequire (\n\tgithub.com/a/b v1.2.3\n\tgithub.com/c/d v2.0.0 // indirect\n)\n', { 'github.com/a/b': 'v1.2.3' }],
    ['App.csproj', '<PackageReference Include="Serilog" Version="3.1.0" />', { Serilog: '3.1.0' }],
    ['composer.json', '{"require":{"php":">=8.2"}}', { php: '>=8.2' }],
  ])('lê %s', (nome, texto, dependencias) => {
    expect(lerManifesto(nome, texto)?.dependencias).toEqual(dependencias);
  });
});
