import { afterEach, describe, expect, it, vi } from 'vitest';
import { executar, erroDe, geracao } from './apoio';

afterEach(() => vi.unstubAllEnvs());

describe('resposta', () => {
  it('junta linhas que chegam em pedaços', async () => {
    await expect(executar('quebrado')).resolves.toEqual(geracao);
  });

  it.each([
    ['semSaida', 'resposta_invalida'],
    ['chave', 'chave_api'],
    ['outroModeloInit', 'modelo'],
    ['outroModelo', 'modelo'],
    ['modelo', 'modelo'],
    ['sobrecarga', 'modelo'],
    ['deslogado', 'sem_login'],
    ['chaveInvalida', 'sem_login'],
    ['rede', 'rede'],
    ['caiu', 'outro'],
  ])('%s vira o erro %s', async (cenario, tipo) => {
    expect((await erroDe(() => executar(cenario))).tipo).toBe(tipo);
  });

  it('com a cobrança por uso aceita, a chave de API responde', async () => {
    await expect(executar('chaveOk', { aceitaUso: true })).resolves.toEqual(geracao);
    expect((await erroDe(() => executar('chaveOk'))).tipo).toBe('chave_api');
  });

  it('recusa JSON fora do schema', async () => {
    expect((await erroDe(() => executar('ok', { saida: { ...geracao, partes: [{ texto: 'a', origens: [] }] } }))).tipo).toBe('resposta_invalida');
    expect((await erroDe(() => executar('ok', { saida: { ...geracao, extra: 1 } }))).tipo).toBe('resposta_invalida');
  });

  it('informa quando o limite renova', async () => {
    const hora = new Intl.DateTimeFormat('pt-BR', { hour: '2-digit', minute: '2-digit' }).format(1798244400 * 1000);
    expect(await erroDe(() => executar('limiteEvento'))).toMatchObject({ tipo: 'limite', mensagem: expect.stringContaining(hora) });
    expect(await erroDe(() => executar('limiteTexto'))).toMatchObject({ tipo: 'limite', mensagem: expect.stringContaining('Mon 12:00am') });
    expect((await erroDe(() => executar('limiteSemHora'))).tipo).toBe('limite');
  });
});
