import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { Rascunhos } from '../src/main/rascunhos';
import { erroDe, pastaTemporaria } from './apoio';
import { interpretacao, pedido, respostas } from './heroi-dj';

const PASTA = 'C:\\jogo';
const versao = { criadaEm: '', titulo: 't', prompt: 'p', texto: 'p', termos_usados: [], effort_sugerido: 'low' as const, respostas };

it('fechar e abrir no meio das respostas não perde nada', () => {
  const dir = pastaTemporaria();
  const antes = new Rascunhos(dir);
  antes.escreverPedido(PASTA, pedido);
  antes.gravar(PASTA, { interpretacao });
  antes.responder(PASTA, { p1: { valor: '1' }, s4: { valor: 'livre', texto: 'até a metad' } });
  expect(new Rascunhos(dir).ler(PASTA)).toEqual(antes.ler(PASTA));
  expect(new Rascunhos(dir).ler(PASTA)).toMatchObject({ pedido, respostas: { p1: { valor: '1' }, s4: { valor: 'livre', texto: 'até a metad' } } });
  expect(new Rascunhos(dir).ler('C:\\outro').pedido).toBe('');
});

it('trava o pedido depois da interpretação e recusa resposta desconhecida', async () => {
  const r = new Rascunhos(pastaTemporaria());
  r.gravar(PASTA, { pedido, interpretacao });
  await erroDe(() => r.escreverPedido(PASTA, 'outro'));
  await erroDe(() => r.responder(PASTA, { s9: { valor: 'sim' } }));
  expect(r.ler(PASTA)).toMatchObject({ pedido, respostas: {} });
});

it('mudar o pedido descarta a interpretação, mantém o texto e guarda o prompt no histórico', () => {
  const dir = pastaTemporaria();
  const r = new Rascunhos(dir);
  r.gravar(PASTA, { pedido, interpretacao, respostas, versoes: [versao] });
  r.editarPrompt(PASTA, 'editado à mão');
  expect(r.mudarPedido(PASTA, true)).toMatchObject({ pedido, interpretacao: null, extra: null, respostas: {}, versoes: [] });
  const historico = fs.readdirSync(dir).find((f) => f.endsWith('.historico.jsonl'))!;
  expect(JSON.parse(fs.readFileSync(path.join(dir, historico), 'utf8'))).toMatchObject({ pedido, respostas, versoes: [{ prompt: 'p', texto: 'editado à mão' }] });
});

it('pedido novo começa em branco, e o anterior volta do histórico com as respostas, mesmo sem prompt', () => {
  const r = new Rascunhos(pastaTemporaria());
  r.gravar(PASTA, { pedido, lingua: 'en', interpretacao, respostas });
  expect(r.mudarPedido(PASTA, false)).toMatchObject({ pedido: '', interpretacao: null, respostas: {} });
  const [anterior] = r.historico(PASTA);
  expect(r.reabrir(PASTA, anterior!.id)).toMatchObject({ pedido, lingua: 'en', interpretacao, respostas, versoes: [] });
  // Só texto, sem nada interpretado, não enche o histórico.
  const vazio = new Rascunhos(pastaTemporaria());
  vazio.escreverPedido(PASTA, pedido);
  vazio.mudarPedido(PASTA, false);
  expect(vazio.historico(PASTA)).toEqual([]);
});

it('arquivo corrompido é separado, e não apagado', () => {
  const dir = pastaTemporaria();
  new Rascunhos(dir).escreverPedido(PASTA, pedido);
  const arquivo = path.join(dir, fs.readdirSync(dir)[0]!);
  fs.writeFileSync(arquivo, '{"rascunho": {"pedido": "cort');
  expect(new Rascunhos(dir).ler(PASTA).pedido).toBe('');
  const separado = fs.readdirSync(dir).find((f) => f.endsWith('.ilegivel'))!;
  expect(fs.readFileSync(path.join(dir, separado), 'utf8')).toContain('cort');
});

it('se o disco falhar, avisa e mantém as respostas na sessão', async () => {
  const dir = pastaTemporaria();
  const r = new Rascunhos(dir);
  r.gravar(PASTA, { pedido, interpretacao });
  const falha = vi.spyOn(fs, 'renameSync').mockImplementation(() => { throw Object.assign(new Error(), { code: 'ENOSPC' }); });
  expect((await erroDe(() => r.responder(PASTA, { p1: { valor: '0' } }))).tipo).toBe('gravacao');
  falha.mockRestore();
  expect(r.ler(PASTA).respostas).toEqual({ p1: { valor: '0' } });
});

describe('histórico', () => {
  const arquivo = (dir: string) => path.join(dir, fs.readdirSync(dir).find((f) => f.endsWith('.historico.jsonl'))!);
  /** Dois pedidos arquivados e um na tela. */
  function comTres() {
    const dir = pastaTemporaria();
    const r = new Rascunhos(dir);
    for (const texto of ['um', 'dois']) {
      r.gravar(PASTA, { pedido: texto, interpretacao, respostas, versoes: [versao] });
      r.mudarPedido(PASTA, true);
    }
    r.gravar(PASTA, { pedido: 'três', interpretacao, respostas: {}, versoes: [] });
    return { dir, r };
  }
  const pedidos = (r: Rascunhos) => r.historico(PASTA).map((i) => i.pedido);

  it('lista do mais recente para o mais antigo, só do próprio projeto', () => {
    const { r } = comTres();
    expect(pedidos(r)).toEqual(['dois', 'um']);
    expect(r.historico('C:\\outro')).toEqual([]);
  });

  it('reabrir troca com o pedido da tela sem perder nenhum', () => {
    const { dir, r } = comTres();
    const um = r.historico(PASTA)[1]!;
    expect(r.reabrir(PASTA, um.id)).toEqual({ id: um.id, pedido: 'um', interpretacao, extra: null, respostas, versoes: [versao] });
    const reaberto = new Rascunhos(dir);
    expect(reaberto.ler(PASTA).pedido).toBe('um');
    expect(pedidos(reaberto)).toEqual(['três', 'dois']);
    expect(reaberto.reabrir(PASTA, reaberto.historico(PASTA)[0]!.id)).toMatchObject({ pedido: 'três', respostas: {} });
    expect(pedidos(reaberto)).toEqual(['um', 'dois']);
  });

  it('excluir tira só o escolhido e mantém linhas ilegíveis', async () => {
    const { dir, r } = comTres();
    fs.appendFileSync(arquivo(dir), '{"cortad\n');
    const { id } = r.historico(PASTA)[0]!;
    r.excluir(PASTA, id);
    expect(pedidos(r)).toEqual(['um']);
    expect(fs.readFileSync(arquivo(dir), 'utf8')).toContain('{"cortad');
    await erroDe(() => r.reabrir(PASTA, id));
  });

  it('se o disco falhar ao guardar o atual, não reabre', async () => {
    const { r } = comTres();
    const falha = vi.spyOn(fs, 'appendFileSync').mockImplementation(() => { throw new Error('cheio'); });
    expect((await erroDe(() => r.reabrir(PASTA, r.historico(PASTA)[0]!.id))).tipo).toBe('gravacao');
    falha.mockRestore();
    expect(r.ler(PASTA).pedido).toBe('três');
  });
});
