import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { compartilhar, jaCompartilhado } from '../src/main/contexto';
import { dicionario } from '../src/main/dicionario';
import { Projetos } from '../src/main/projetos';
import { pastaTemporaria } from './apoio';

const escrever = (pasta: string, nome: string, texto: string) => {
  fs.mkdirSync(path.dirname(path.join(pasta, nome)), { recursive: true });
  fs.writeFileSync(path.join(pasta, nome), texto);
};

describe('compartilhar com outros agentes', () => {
  it('acrescenta a linha uma vez, sem mexer no resto', async () => {
    const pasta = pastaTemporaria();
    expect(jaCompartilhado(pasta)).toBe(false);
    escrever(pasta, 'CLAUDE.md', '# Regras\r\nUse tabs');
    await compartilhar(pasta);
    await compartilhar(pasta);
    expect(fs.readFileSync(path.join(pasta, 'CLAUDE.md'), 'utf8')).toBe('# Regras\r\nUse tabs\r\n@.wish-prompt/CONTEXTO.md\r\n');
    expect(jaCompartilhado(pasta)).toBe(true);
  });

  it('cria o CLAUDE.md quando não existe', async () => {
    const pasta = pastaTemporaria();
    await compartilhar(pasta);
    expect(fs.readFileSync(path.join(pasta, 'CLAUDE.md'), 'utf8')).toBe('@.wish-prompt/CONTEXTO.md\n');
  });
});

describe('projetos recentes', () => {
  const p = (nome: string) => ({ pasta: `C:\\${nome}`, nome, contexto: null });

  it('põe o último aberto na frente, sem repetir, e esquece só da lista', () => {
    const dir = pastaTemporaria();
    const projetos = new Projetos(dir);
    for (const nome of ['a', 'b', 'a']) projetos.registrar(p(nome));
    expect(new Projetos(dir).listar().map((x) => x.nome)).toEqual(['a', 'b']);
    projetos.esquecer('C:\\a');
    expect(projetos.listar().map((x) => x.nome)).toEqual(['b']);
  });

  it('aproveita o último projeto guardado pela Fase 1', () => {
    const dir = pastaTemporaria();
    fs.writeFileSync(path.join(dir, 'estado.json'), JSON.stringify({ ultimaPasta: 'C:\\loja' }));
    expect(new Projetos(dir).listar()).toEqual([{ pasta: 'C:\\loja', nome: 'loja', analisadoEm: null }]);
  });
});

describe('dicionário', () => {
  it('os dois dicionários têm os mesmos termos', () => {
    const [pt, en] = [dicionario('pt-BR'), dicionario('en')];
    expect(pt).toContain('| Causa raiz |');
    expect(en).toContain('| Root cause |');
    const temas = (texto: string) => texto.split('\n## ').slice(1).map((t) => t.split('\n').filter((l) => l.startsWith('| ')).map((l) => l.split(' | ').length));
    expect(temas(en)).toEqual(temas(pt));
    const nomes = [...pt.matchAll(/^\| (.+?) \|/gm)].map((m) => m[1]!).filter((n) => !['Termo', '---', 'Evite'].includes(n));
    expect(new Set(nomes).size).toBe(nomes.length);
  });
});
