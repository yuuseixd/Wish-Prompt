import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { compartilhar, jaCompartilhado } from '../src/main/contexto';
import { jaEntregue, lerDicionario, salvarDicionario } from '../src/main/dicionario';
import { Projetos } from '../src/main/projetos';
import { erroDe, pastaTemporaria } from './apoio';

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
  it('copia o original na primeira vez, guarda a edição e permite restaurar', () => {
    const arquivo = path.join(pastaTemporaria(), 'dicionario.md');
    const { texto, original } = lerDicionario(arquivo, 'pt-BR');
    expect(texto).toBe(original);
    expect(original).toContain('Causa raiz');
    salvarDicionario(arquivo, '# Meu dicionário');
    expect(lerDicionario(arquivo, 'pt-BR')).toEqual({ texto: '# Meu dicionário', original });
    salvarDicionario(arquivo, original);
    expect(lerDicionario(arquivo, 'pt-BR').texto).toBe(original);
    expect(lerDicionario(path.join(pastaTemporaria(), 'dicionario.en.md'), 'en').original).toContain('| Root cause |');
  });

  it('quem nunca editou recebe o dicionário novo, e quem editou fica com o seu', () => {
    const arquivo = path.join(pastaTemporaria(), 'dicionario.md');
    const anterior = fs.readFileSync(path.join(import.meta.dirname, 'dicionario-anterior.md'), 'utf8').replaceAll('\r\n', '\n');
    for (const versao of [anterior, `\uFEFF${anterior.replaceAll('\n', '\r\n')}`]) {
      fs.writeFileSync(arquivo, versao);
      const { texto, original } = lerDicionario(arquivo, 'pt-BR');
      expect(texto).toBe(original);
      expect(texto).toContain('| Fonte primária |');
      expect(fs.readFileSync(arquivo, 'utf8')).toBe(original);
    }
    const editado = `${anterior}\n| Meu termo | x | y |\n`;
    fs.writeFileSync(arquivo, editado);
    expect(lerDicionario(arquivo, 'pt-BR').texto).toBe(editado);
    expect(fs.readFileSync(arquivo, 'utf8')).toBe(editado);
  });

  it('os dois dicionários estão na lista de entregues e têm os mesmos termos', () => {
    const [pt, en] = (['pt-BR', 'en'] as const).map((l) => lerDicionario(path.join(pastaTemporaria(), 'd.md'), l).original);
    // Falhou aqui? O dicionário mudou: acrescente o código dele em ENTREGUES, sem tirar os antigos.
    expect([jaEntregue(pt!), jaEntregue(en!)]).toEqual([true, true]);
    const temas = (texto: string) => texto.split('\n## ').slice(1).map((t) => t.split('\n').filter((l) => l.startsWith('| ')).map((l) => l.split(' | ').length));
    expect(temas(en!)).toEqual(temas(pt!));
    const nomes = [...pt!.matchAll(/^\| (.+?) \|/gm)].map((m) => m[1]!).filter((n) => !['Termo', '---', 'Evite'].includes(n));
    expect(new Set(nomes).size).toBe(nomes.length);
  });

  it('recusa dicionário vazio', async () => {
    const arquivo = path.join(pastaTemporaria(), 'dicionario.md');
    await erroDe(() => salvarDicionario(arquivo, ' \n'));
    expect(fs.existsSync(arquivo)).toBe(false);
  });
});
