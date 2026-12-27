import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { copiarImagens, imagensDoPrompt } from '../src/main/imagens';
import { montarPrompt } from '../src/main/prompt';
import type { Rascunho, Versao } from '../src/shared/tipos';
import { erroDe, geracao, pastaTemporaria } from './apoio';
import { interpretacao, respostas } from './heroi-dj';

const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex');
const JPG = Buffer.from('ffd8ffe000104a46494600010100000100', 'hex');

function projeto(...arquivos: string[]) {
  const pasta = pastaTemporaria();
  for (const a of arquivos) {
    fs.mkdirSync(path.dirname(path.join(pasta, a)), { recursive: true });
    fs.writeFileSync(path.join(pasta, a), a.endsWith('png') ? PNG : JPG);
  }
  return pasta;
}
function rascunho(prompt: string, imagens?: string[], mais: Partial<Rascunho> = {}): Rascunho {
  const versao: Versao = { criadaEm: '', titulo: 't', prompt, texto: prompt, termos_usados: [], effort_sugerido: 'low', respostas: mais.respostas ?? {}, ...(imagens && { imagens }) };
  return { id: 'r', pedido: 'p', interpretacao: null, extra: null, respostas: {}, versoes: [versao], ...mais };
}
const nomes = (pasta: string, r: Rascunho) => imagensDoPrompt(pasta, r).map((i) => `${i.numero} ${i.caminho}`);

describe('imagens do prompt', () => {
  it('acha as citadas no texto, na ordem, inclusive em prompt gerado antes deste recurso', () => {
    const pasta = projeto('docs/b.png', 'docs/a.jpg', 'docs/Folha 2.png');
    const prompt = 'Use `docs/b.png`, (docs\\a.jpg) e "docs/Folha 2.png". Repita docs/b.png. Salve em docs/nova.png.';
    expect(nomes(pasta, rascunho(prompt, undefined, { interpretacao: { ...interpretacao, perguntas: [], premissas: [], ajustes: [], arquivos_relevantes: ['docs/Folha 2.png', 'docs/a.jpg'] } }))).toEqual(['1 docs/b.png', '2 docs/a.jpg', '3 docs/Folha 2.png']);
    expect(nomes(pasta, { ...rascunho(''), versoes: [] })).toEqual([]);
    expect(nomes(pasta, rascunho('Siga docs/b.png. E docs/a.jpg.bak não é imagem.'))).toEqual(['1 docs/b.png']);
  });

  it('usa a ordem da IA, mantém o número do anexo e junta as citadas', () => {
    const pasta = projeto('a.png', 'b.png', 'c.png');
    expect(nomes(pasta, rascunho('Attachment 1 and attachment 3. See c.png and b.png.', ['b.png', 'sumiu.png', './a.png']))).toEqual(['1 b.png', '3 a.png', '4 c.png']);
  });

  it('recusa o que está fora do projeto, o que não é imagem e atalho para fora', () => {
    const pasta = projeto('a.png');
    const fora = projeto('segredo.png');
    fs.writeFileSync(path.join(pasta, 'chave.png'), 'SENHA=1');
    fs.writeFileSync(path.join(pasta, '.env'), PNG);
    fs.mkdirSync(path.join(pasta, 'pasta.png'));
    fs.symlinkSync(fora, path.join(pasta, 'atalho'), 'junction');
    const ruins = [path.join(fora, 'segredo.png'), path.relative(pasta, path.join(fora, 'segredo.png')), 'atalho/segredo.png', 'chave.png', '.env', 'pasta.png', '', '\0.png'];
    expect(nomes(pasta, rascunho(ruins.join(' '), ruins))).toEqual([]);
  });

  it('imagem de um item recusado não acompanha, a não ser que o prompt a cite', () => {
    const pasta = projeto('x.png');
    const ajustes = [{ ...interpretacao.ajustes[0]!, texto_no_prompt: 'Siga a imagem x.png.' }];
    const mais = { interpretacao: { ...interpretacao, perguntas: [], premissas: [], ajustes }, respostas: { a1: { valor: 'nao' } } };
    expect(nomes(pasta, rascunho('Faça.', ['x.png'], mais))).toEqual([]);
    expect(nomes(pasta, rascunho('Apague x.png.', ['x.png'], mais))).toEqual(['1 x.png']);
    expect(nomes(pasta, rascunho('Faça.', ['x.png'], { ...mais, respostas: { a1: { valor: 'sim' } } }))).toEqual(['1 x.png']);
  });

  it('copia só as escolhidas, sem sobra da vez anterior e sem tocar nos originais', async () => {
    const pasta = projeto('docs/a.png', 'fotos/a.png');
    const destino = path.join(pastaTemporaria(), 'anexos');
    const imagens = imagensDoPrompt(pasta, rascunho('docs/a.png fotos/a.png'));
    expect(copiarImagens(destino, imagens).map((c) => path.basename(c))).toEqual(['1-a.png', '2-a.png']);
    copiarImagens(destino, imagens.slice(1));
    expect(fs.readdirSync(destino)).toEqual(['2-a.png']);
    expect(fs.readFileSync(path.join(pasta, 'docs/a.png'))).toEqual(PNG);
    expect((await erroDe(() => copiarImagens(destino, []))).tipo).toBe('imagens');
  });
});

it('itens seguidos da mesma lista ficam sem linha em branco no meio', () => {
  const r = { ...rascunho(''), interpretacao, respostas };
  const montar = (...textos: string[]) => montarPrompt(r, [...textos.map((texto) => ({ texto, origens: ['pedido'] })), ...geracao.partes.slice(1), { texto: '', origens: ['a2'] }], 'pt-BR').split('\n\n').slice(0, -1).join('\n\n');
  expect(montar('Objetivo.', 'Feito quando:\n- a', '- b', '- c\n- d', 'Fim.')).toBe('Objetivo.\n\nFeito quando:\n- a\n- b\n- c\n- d\n\nFim.');
  expect(montar('1. a', '2. b', '- c', '**Nota** d')).toBe('1. a\n2. b\n\n- c\n\n**Nota** d');
});
