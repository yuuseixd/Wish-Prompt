import { createHash } from 'node:crypto';
import { once } from 'node:events';
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { readConfig, DEFAULTS } from '../src/main/config';
import { adoptOldContext, alreadyShared, checkAnalysis, loadContext, saveAnalysis } from '../src/main/context';
import { Drafts } from '../src/main/drafts';
import { convertUserData } from '../src/main/legacy';
import { Projects } from '../src/main/projects';
import { takeSnapshot } from '../src/main/snapshot';
import { outdated, status } from '../src/shared/confirmation';
import { NO_PROJECT } from '../src/shared/types';
import { analysis, errorFrom, tempFolder } from './support';

// Files exactly as version 0.19 wrote them.
const FOLDER = 'C:\\Lojas\\padaria';
const sha = (text: string) => createHash('sha256').update(text).digest('hex');
const nameOf = (folder: string) => sha(folder.toLowerCase()).slice(0, 32);
const respostas = { p1: { valor: '1' }, p2: { valor: 'livre', texto: 'sim' }, s1: { valor: 'sim' }, a1: { valor: 'nao' }, a2: { valor: 'livre', texto: 'outro texto' } };
const pergunta = (id: string) => ({ id, texto: 'imagem', opcoes: ['sim', 'nao'], recomendada: 1, motivo: 'agente' });
const rascunho = {
  id: 'r1', pedido: 'codigo', escolha: ['codigo', 'imagem', 'video'], lingua: 'outra',
  interpretacao: {
    entendimento: 'e', perguntas: [pergunta('p1'), pergunta('p2')], premissas: [{ id: 's1', texto: 'livre' }],
    ajustes: [
      { id: 'a1', texto_no_prompt: 'T', motivo: 'm', recomendado: true, risco: 'r' },
      { id: 'a2', texto_no_prompt: 'U', motivo: 'm', recomendado: false, risco: null },
    ],
    avisos: ['aviso'], arquivos_relevantes: ['src/a.js'],
  },
  entregas: ['codigo', 'documento', 'outro'], fatos: [{ id: 'f1', texto: 'F', arquivo: 'src/a.js' }], extra: null, respostas,
  versoes: [{ criadaEm: '2026-12-01T10:00:00.000Z', idioma: 'pt-BR', destino: 'externo', titulo: 'T', prompt: 'P', texto: 'P2', termos_usados: [{ termo: 'Causa raiz', motivo: 'm' }], effort_sugerido: 'high', imagens: ['docs/b.png'], respostas }],
};

describe('data saved up to version 0.19', () => {
  const userData = () => {
    const dir = tempFolder();
    const write = (name: string, value: unknown) => fs.writeFileSync(path.join(dir, name), typeof value === 'string' ? value : JSON.stringify(value));
    for (const name of ['pedidos', 'ditado', 'anexos', 'codex']) fs.mkdirSync(path.join(dir, name));
    write('codex/config.toml', 'x');
    write('ditado/x', 'x');
    write('projetos.json', [{ pasta: '*sem projeto*', nome: 'Just Prompt', analisadoEm: null }, { pasta: FOLDER, nome: 'Padaria', analisadoEm: '2026-12-01T10:00:00.000Z' }]);
    write('preferencias.json', { tema: 'dark', voz: 'ia', fala: 'pt', idioma: 'pt-BR', ia: 'chatgpt', aceitaUso: true });
    write('config.json', { effortTraducao: 'low', minutosAnalise: 30 });
    write(`pedidos/${nameOf(FOLDER)}.json`, { pasta: FOLDER, rascunho });
    write(`pedidos/${nameOf(FOLDER)}.historico.jsonl`, `${JSON.stringify({ arquivadoEm: '2026-12-02T10:00:00.000Z', pasta: FOLDER, ...rascunho, id: 'r0' })}\n{quebrada\n`);
    write(`pedidos/${nameOf('*sem projeto*')}.json`, { pasta: '*sem projeto*', rascunho: { id: 'j', pedido: 'um site', interpretacao: null, extra: null, respostas: {}, versoes: [] } });
    return dir;
  };
  const read = (dir: string, name: string) => JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8'));

  it('projects, preferences and limits keep their values', () => {
    const dir = userData();
    convertUserData(dir);
    expect(new Projects(dir).list()).toEqual([{ folder: NO_PROJECT, name: 'Just Prompt', analyzedAt: null }, { folder: FOLDER, name: 'Padaria', analyzedAt: '2026-12-01T10:00:00.000Z' }]);
    expect(read(dir, 'preferences.json')).toEqual({ theme: 'dark', voice: 'ai', speech: 'pt', promptLanguage: 'pt-BR', ai: 'chatgpt', acceptsUsage: true });
    expect(readConfig(path.join(dir, 'config.json'))).toEqual({ ...DEFAULTS, promptEffort: 'low', analysisMinutes: 30 });
    // Nothing is left under the old names, and the ChatGPT sign-in folder stays in place.
    expect(fs.readdirSync(dir).sort()).toEqual(['codex', 'config.json', 'preferences.json', 'projects.json', 'requests']);
    expect(fs.readFileSync(path.join(dir, 'codex/config.toml'), 'utf8')).toBe('x');
  });

  it('requests, answers, versions and history survive, and what the person wrote is not touched', () => {
    const dir = userData();
    convertUserData(dir);
    const drafts = new Drafts(path.join(dir, 'requests'));
    const r = drafts.read(FOLDER);
    expect(r).toEqual({
      id: 'r1', request: 'codigo', choice: ['code', 'image', 'video'], language: 'other',
      interpretation: {
        understanding: 'e',
        questions: ['p1', 'p2'].map((id) => ({ id, text: 'imagem', choices: ['sim', 'nao'], recommendedOption: 1, reason: 'agente' })),
        assumptions: [{ id: 's1', text: 'livre' }],
        suggestions: [{ id: 'a1', prompt_text: 'T', reason: 'm', recommended: true, risk: 'r' }, { id: 'a2', prompt_text: 'U', reason: 'm', recommended: false, risk: null }],
        notices: ['aviso'], relevant_files: ['src/a.js'],
      },
      deliverables: ['code', 'document', 'other'], facts: [{ id: 'f1', text: 'F', file: 'src/a.js' }], extra: null,
      answers: { p1: { value: '1' }, p2: { value: 'free', text: 'sim' }, s1: { value: 'yes' }, a1: { value: 'no' }, a2: { value: 'free', text: 'outro texto' } },
      versions: [{
        createdAt: '2026-12-01T10:00:00.000Z', promptLanguage: 'pt-BR', destination: 'external', title: 'T', prompt: 'P', text: 'P2',
        terms_used: [{ term: 'Causa raiz', reason: 'm' }], suggested_effort: 'high', images: ['docs/b.png'], answers: r.answers,
      }],
    });
    expect(status(r)).toMatchObject({ done: 5, total: 5, missing: null, risks: 1 });
    expect(outdated(r)).toBe(false);
    expect(drafts.history(FOLDER)).toMatchObject([{ id: 'r0', archivedAt: '2026-12-02T10:00:00.000Z', request: 'codigo' }]);
    expect(fs.readFileSync(path.join(dir, 'requests', `${nameOf(FOLDER)}.history.jsonl`), 'utf8')).toContain('{quebrada\n');
    expect(drafts.read(NO_PROJECT).request).toBe('um site');
    expect(drafts.reopen(FOLDER, 'r0').request).toBe('codigo');
  });

  it('runs again without changing anything, and does not write over current data', () => {
    const dir = userData();
    convertUserData(dir);
    const all = () => fs.readdirSync(dir, { recursive: true, encoding: 'utf8' }).filter((f) => fs.statSync(path.join(dir, f)).isFile()).map((f) => [f, fs.readFileSync(path.join(dir, f), 'utf8')]);
    const before = all();
    convertUserData(dir);
    expect(all()).toEqual(before);
    fs.writeFileSync(path.join(dir, 'projetos.json'), '[]');
    convertUserData(dir);
    expect(new Projects(dir).list()).toHaveLength(2);
    convertUserData(tempFolder());
  });

  it('a damaged file stays where it is and does not stop the others', () => {
    const dir = userData();
    fs.writeFileSync(path.join(dir, 'projetos.json'), '{');
    fs.writeFileSync(path.join(dir, 'pedidos', `${nameOf(FOLDER)}.json`), '{');
    convertUserData(dir);
    expect(fs.readFileSync(path.join(dir, 'projetos.json'), 'utf8')).toBe('{');
    expect(fs.readdirSync(path.join(dir, 'pedidos'))).toEqual([`${nameOf(FOLDER)}.json`]);
    expect(new Drafts(path.join(dir, 'requests')).history(FOLDER)).toHaveLength(1);
    expect(read(dir, 'preferences.json').theme).toBe('dark');
  });

  it('the very first versions saved only the last project', () => {
    const dir = tempFolder();
    fs.writeFileSync(path.join(dir, 'estado.json'), JSON.stringify({ ultimaPasta: 'C:\\store' }));
    convertUserData(dir);
    expect(new Projects(dir).list()).toEqual([{ folder: 'C:\\store', name: 'store', analyzedAt: null }]);
  });
});

describe('context saved up to version 0.19', () => {
  const DATE = '2026-12-01T10:00:00.000Z';
  const markdown = '# Loja\n\n## Comandos\n\n- rodar: npm start\n';
  const analise = {
    nome: 'Loja', resumo: 'R', stack: ['Node'], entradas: ['src/a.js'], comandos: { rodar: 'npm start', testar: null, compilar: null },
    estrutura: [{ caminho: 'src', funcao: 'nome' }], convencoes: ['c'], regras_de_negocio: [{ regra: 'r', evidencia: 'e' }], areas_sensiveis: ['s'], duvidas: ['d'],
  };
  /** Back to the old format, from what the app writes today. */
  const project = async (dirName: string, { md = markdown, extra = () => {} }: { md?: string; extra?: (folder: string) => void } = {}) => {
    const folder = tempFolder();
    fs.writeFileSync(path.join(folder, 'package.json'), '{"dependencies":{"texto":"1.0.0"},"scripts":{"nome":"x"}}');
    fs.writeFileSync(path.join(folder, 'arquivos'), '1');
    extra(folder);
    const { version, withGit, files, folders, manifests } = await takeSnapshot(folder);
    const dir = path.join(folder, dirName);
    fs.mkdirSync(dir);
    const old = Object.fromEntries(Object.entries(manifests).map(([f, m]) => [f, { dependencias: m.dependencies, comandos: m.commands, entradas: m.entry_points }]));
    fs.writeFileSync(path.join(dir, 'fotografia.json'), JSON.stringify({ analisadoEm: DATE, foto: { versao: version, comGit: withGit, arquivos: files, pastas: folders, manifestos: old } }));
    fs.writeFileSync(path.join(dir, 'contexto.json'), JSON.stringify({ versao: 1, analisadoEm: DATE, hashMarkdown: sha(markdown), lingua: 'pt-BR', analise }));
    fs.writeFileSync(path.join(dir, 'CONTEXTO.md'), md);
    return folder;
  };
  const read = (folder: string, name: string) => fs.readFileSync(path.join(folder, name), 'utf8');

  it('keeps the text, the data and the comparison with the project', async () => {
    const folder = await project('.wish-prompt');
    await adoptOldContext(folder);
    expect(loadContext(folder)).toEqual({ name: 'Loja', summary: 'R', analyzedAt: DATE, markdown, edited: false });
    expect(fs.readdirSync(path.join(folder, '.wish-prompt')).sort()).toEqual(['CONTEXT.md', 'context.json', 'snapshot.json']);
    expect(JSON.parse(read(folder, '.wish-prompt/context.json')).analysis).toMatchObject({ structure: [{ filePath: 'src', purpose: 'nome' }], business_rules: [{ rule: 'r', evidence: 'e' }] });
    expect(await checkAnalysis(folder)).toEqual({ state: 'up_to_date', changes: [], edited: 0, others: 0 });
    // The dependency really called "texto" keeps its name.
    fs.writeFileSync(path.join(folder, 'package.json'), '{"dependencies":{},"scripts":{"nome":"x"}}');
    expect(await checkAnalysis(folder)).toMatchObject({ state: 'changed', changes: [{ kind: 'dependency', text: expect.stringContaining('texto') }] });
  });

  it('the correction by the person stays, and a new analysis asks before replacing it', async () => {
    const folder = await project('.wish-prompt', { md: 'minha correção' });
    await adoptOldContext(folder);
    expect(loadContext(folder)).toMatchObject({ edited: true, markdown: 'minha correção' });
    expect(saveAnalysis(folder, analysis)).toMatchObject({ kind: 'conflict', current: 'minha correção' });
  });

  it.each(['.tradutor', '.wish-prompt'])('switches the lines the app wrote for %s, and that is not a project change', async (dirName) => {
    const folder = await project(dirName, {
      extra: (p) => {
        fs.writeFileSync(path.join(p, '.gitignore'), `dist\r\n${dirName}/\r\n.tradutor-meu/\r\n`);
        fs.writeFileSync(path.join(p, 'CLAUDE.md'), `# Rules\n@${dirName}/CONTEXTO.md\nThe .tradutor folder and CONTEXTO.md belong to the app\n`);
      },
    });
    await adoptOldContext(folder);
    expect(fs.existsSync(path.join(folder, '.tradutor'))).toBe(false);
    expect(loadContext(folder)).toMatchObject({ edited: false, markdown });
    expect(read(folder, '.gitignore')).toBe('dist\r\n.wish-prompt/\r\n.tradutor-meu/\r\n');
    expect(read(folder, 'CLAUDE.md')).toBe('# Rules\n@.wish-prompt/CONTEXT.md\nThe .tradutor folder and CONTEXTO.md belong to the app\n');
    expect(alreadyShared(folder)).toBe(true);
    expect(await checkAnalysis(folder)).toEqual({ state: 'up_to_date', changes: [], edited: 0, others: 0 });
  });

  it('a damaged analysis stays, and the text with corrections is still protected', async () => {
    const folder = await project('.wish-prompt', { md: 'minha correção' });
    fs.writeFileSync(path.join(folder, '.wish-prompt', 'contexto.json'), '{');
    await adoptOldContext(folder);
    expect(loadContext(folder)).toBeNull();
    expect(saveAnalysis(folder, analysis)).toMatchObject({ kind: 'conflict', current: 'minha correção' });
  });

  it("does not touch a folder that is not the app's, a link, or anything when the current one already exists", async () => {
    const foreign = tempFolder();
    fs.mkdirSync(path.join(foreign, '.tradutor'));
    await adoptOldContext(foreign);
    expect(fs.readdirSync(foreign)).toEqual(['.tradutor']);
    const shortcut = tempFolder();
    fs.symlinkSync(path.join(await project('.tradutor'), '.tradutor'), path.join(shortcut, '.tradutor'), 'junction');
    await adoptOldContext(shortcut);
    expect(fs.readdirSync(shortcut)).toEqual(['.tradutor']);
    const both = await project('.tradutor', { extra: (p) => fs.mkdirSync(path.join(p, '.wish-prompt')) });
    await adoptOldContext(both);
    expect(fs.existsSync(path.join(both, '.tradutor', 'contexto.json'))).toBe(true);
  });

  it('a file in another encoding stays intact', async () => {
    const latin = Buffer.from('n\xe3o\n.tradutor/\n', 'latin1');
    const folder = await project('.tradutor', { extra: (p) => fs.writeFileSync(path.join(p, '.gitignore'), latin) });
    await adoptOldContext(folder);
    expect(fs.readFileSync(path.join(folder, '.gitignore')).equals(latin)).toBe(true);
  });

  it('a file held by another program gives a clear reason, and the next opening finishes', async () => {
    const folder = await project('.tradutor');
    const { spawn } = await import('node:child_process');
    // On Windows, a folder that is another program's current directory can't be renamed.
    const holder = spawn(process.execPath, ['-e', 'process.stdout.write("x");setInterval(()=>{},1e3)'], { cwd: path.join(folder, '.tradutor') });
    await once(holder.stdout, 'data');
    expect(await errorFrom(() => adoptOldContext(folder))).toMatchObject({ kind: 'context', message: expect.stringContaining('open in another program') });
    holder.kill();
    await once(holder, 'close');
    await adoptOldContext(folder);
    expect(loadContext(folder)).toMatchObject({ markdown });
  });
});
