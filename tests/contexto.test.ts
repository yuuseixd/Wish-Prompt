import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { adotarPastaNova, carregarContexto, conferirAnalise, ignorarNoGit, jaCompartilhado, resolverConflito, salvarAnalise, salvarEdicao } from '../src/main/contexto';
import { fotografar } from '../src/main/fotografia';
import { analise, erroDe, pastaTemporaria } from './apoio';

const md = (pasta: string) => path.join(pasta, '.wish-prompt', 'CONTEXTO.md');
const nova = { ...analise, resumo: 'Resumo novo.' };

describe('contexto salvo', () => {
  it('é reaproveitado em outra abertura', () => {
    const pasta = pastaTemporaria();
    expect(carregarContexto(pasta)).toBeNull();
    expect(salvarAnalise(pasta, analise)).toMatchObject({ tipo: 'salvo', perguntarGitignore: false });
    const contexto = carregarContexto(pasta);
    expect(contexto).toMatchObject({ nome: 'Loja', editado: false });
    expect(contexto?.markdown).toContain('O saldo nunca fica negativo (src/saldo.ts:10)');
    expect(contexto?.markdown).not.toContain('testar');
  });

  it('troca sozinho quando não houve edição, mesmo com CRLF', () => {
    const pasta = pastaTemporaria();
    salvarAnalise(pasta, analise);
    fs.writeFileSync(md(pasta), `\uFEFF${fs.readFileSync(md(pasta), 'utf8').replaceAll('\n', '\r\n')}`);
    expect(carregarContexto(pasta)?.editado).toBe(false);
    expect(salvarAnalise(pasta, nova).tipo).toBe('salvo');
  });

  it('nunca sobrescreve a edição sem confirmação', () => {
    const pasta = pastaTemporaria();
    salvarAnalise(pasta, analise);
    fs.writeFileSync(md(pasta), 'minha correção\n');
    expect(carregarContexto(pasta)).toMatchObject({ editado: true, markdown: 'minha correção\n' });

    expect(salvarAnalise(pasta, nova)).toMatchObject({ tipo: 'conflito', atual: 'minha correção\n' });
    expect(fs.readFileSync(md(pasta), 'utf8')).toBe('minha correção\n');

    expect(resolverConflito(pasta, false)).toMatchObject({ editado: true, markdown: 'minha correção\n', resumo: 'Resumo novo.' });
    expect(salvarAnalise(pasta, nova).tipo).toBe('conflito');
    expect(resolverConflito(pasta, true)).toMatchObject({ editado: false, resumo: 'Resumo novo.' });
    expect(fs.readFileSync(md(pasta), 'utf8')).toContain('Resumo novo.');
  });

  it('protege a edição mesmo se o contexto.json estiver corrompido', () => {
    const pasta = pastaTemporaria();
    salvarAnalise(pasta, analise);
    fs.writeFileSync(md(pasta), 'minha correção\n');
    fs.writeFileSync(path.join(pasta, '.wish-prompt', 'contexto.json'), '{');
    expect(carregarContexto(pasta)).toBeNull();
    expect(salvarAnalise(pasta, nova).tipo).toBe('conflito');
  });

  it('não substitui um arquivo que mudou durante a comparação', async () => {
    const pasta = pastaTemporaria();
    salvarAnalise(pasta, analise);
    fs.writeFileSync(md(pasta), 'edição 1\n');
    salvarAnalise(pasta, nova);
    fs.writeFileSync(md(pasta), 'edição 2\n');
    expect((await erroDe(() => resolverConflito(pasta, true))).tipo).toBe('contexto');
    expect(fs.readFileSync(md(pasta), 'utf8')).toBe('edição 2\n');
  });

  it('salva a edição feita no app, mas não por cima de uma edição externa', async () => {
    const pasta = pastaTemporaria();
    salvarAnalise(pasta, analise);
    const original = carregarContexto(pasta)!.markdown;
    expect(salvarEdicao(pasta, 'pelo app', original)).toMatchObject({ editado: true, markdown: 'pelo app' });
    expect((await erroDe(() => salvarEdicao(pasta, 'outro', original))).tipo).toBe('contexto');
  });

  it('não grava através de atalho para fora do projeto', async () => {
    const pasta = pastaTemporaria();
    const fora = pastaTemporaria('fora');
    fs.symlinkSync(fora, path.join(pasta, '.wish-prompt'), 'junction');
    expect((await erroDe(() => salvarAnalise(pasta, analise))).tipo).toBe('contexto');
    expect(fs.readdirSync(fora)).toEqual([]);
  });
});

describe('pasta com o nome antigo', () => {
  const antigo = (extra: (pasta: string) => void = () => undefined) => {
    const pasta = pastaTemporaria();
    salvarAnalise(pasta, analise);
    salvarEdicao(pasta, 'minha correção', carregarContexto(pasta)!.markdown);
    fs.renameSync(path.join(pasta, '.wish-prompt'), path.join(pasta, '.tradutor'));
    extra(pasta);
    return pasta;
  };
  const ler = (pasta: string, nome: string) => fs.readFileSync(path.join(pasta, nome), 'utf8');

  it('continua valendo antes da troca, e a troca leva a correção e as linhas que o app escreveu', async () => {
    const pasta = antigo((p) => {
      fs.writeFileSync(path.join(p, '.gitignore'), 'dist\r\n.tradutor/\r\n.tradutor-meu/\r\n');
      fs.writeFileSync(path.join(p, 'CLAUDE.md'), '# Regras\n@.tradutor/CONTEXTO.md\nA pasta .tradutor é do app\n');
    });
    expect(carregarContexto(pasta)).toMatchObject({ editado: true, markdown: 'minha correção' });
    await adotarPastaNova(pasta);
    expect(fs.existsSync(path.join(pasta, '.tradutor'))).toBe(false);
    expect(carregarContexto(pasta)).toMatchObject({ editado: true, markdown: 'minha correção' });
    expect(ler(pasta, '.gitignore')).toBe('dist\r\n.wish-prompt/\r\n.tradutor-meu/\r\n');
    expect(ler(pasta, 'CLAUDE.md')).toBe('# Regras\n@.wish-prompt/CONTEXTO.md\nA pasta .tradutor é do app\n');
    expect(jaCompartilhado(pasta)).toBe(true);
  });

  it('a troca não conta como projeto alterado', async () => {
    const pasta = pastaTemporaria();
    fs.writeFileSync(path.join(pasta, 'a.js'), '1');
    fs.writeFileSync(path.join(pasta, '.gitignore'), '.tradutor/\n');
    salvarAnalise(pasta, analise, await fotografar(pasta));
    fs.renameSync(path.join(pasta, '.wish-prompt'), path.join(pasta, '.tradutor'));
    await adotarPastaNova(pasta);
    expect(ler(pasta, '.gitignore')).toBe('.wish-prompt/\n');
    expect(await conferirAnalise(pasta)).toEqual({ estado: 'em_dia', mudancas: [], editados: 0, outros: 0 });
  });

  it('não mexe em pasta que não é do app, em atalho, nem quando a nova já existe', async () => {
    const alheia = pastaTemporaria();
    fs.mkdirSync(path.join(alheia, '.tradutor'));
    await adotarPastaNova(alheia);
    expect(fs.readdirSync(alheia)).toEqual(['.tradutor']);
    const atalho = pastaTemporaria();
    fs.symlinkSync(path.join(antigo(), '.tradutor'), path.join(atalho, '.tradutor'), 'junction');
    await adotarPastaNova(atalho);
    expect(fs.readdirSync(atalho)).toEqual(['.tradutor']);
    const duas = antigo((p) => fs.mkdirSync(path.join(p, '.wish-prompt')));
    await adotarPastaNova(duas);
    expect(fs.existsSync(path.join(duas, '.tradutor', 'contexto.json'))).toBe(true);
  });

  it('arquivo em outra codificação fica intacto', async () => {
    const latim = Buffer.from('n\xe3o\n.tradutor/\n', 'latin1');
    const pasta = antigo((p) => fs.writeFileSync(path.join(p, '.gitignore'), latim));
    await adotarPastaNova(pasta);
    expect(fs.readFileSync(path.join(pasta, '.gitignore')).equals(latim)).toBe(true);
  });
});

describe('gitignore', () => {
  it('pergunta só na primeira gravação em repositório Git', async () => {
    const pasta = pastaTemporaria();
    execFileSync('git', ['init', '-q'], { cwd: pasta });
    fs.writeFileSync(path.join(pasta, '.gitignore'), 'node_modules');
    expect(salvarAnalise(pasta, analise)).toMatchObject({ perguntarGitignore: true });
    expect(salvarAnalise(pasta, analise)).toMatchObject({ perguntarGitignore: false });
    await ignorarNoGit(pasta);
    await ignorarNoGit(pasta);
    expect(fs.readFileSync(path.join(pasta, '.gitignore'), 'utf8')).toBe('node_modules\n.wish-prompt/\n');
  });
});
