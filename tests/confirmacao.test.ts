import { describe, expect, it } from 'vitest';
import { entradaGeracao, montarPrompt, normalizarInterpretacao } from '../src/main/prompt';
import { desatualizado, extraPendente, respostaValida, restantes, situacao } from '../src/shared/confirmacao';
import type { Rascunho } from '../src/shared/tipos';
import { erroDe, pastaTemporaria } from './apoio';
import { CORRIGIDA, EDITADO, geracao, interpretacao, pedido, respostas } from './heroi-dj';

const rascunho = (r: Partial<Rascunho> = {}): Rascunho => ({ id: 'r', pedido, interpretacao, extra: null, respostas, versoes: [], ...r });
const sem = (...ids: string[]) => Object.fromEntries(Object.entries(respostas).filter(([id]) => !ids.includes(id)));

describe('bloqueio', () => {
  it('conta perguntas, premissas e ajustes e diz o que falta', () => {
    expect(situacao(rascunho({ respostas: {} }))).toMatchObject({
      feitas: 0, total: 9, falta: 'Falta responder as perguntas 1, 2 e 3; responder as premissas 1, 2, 3 e 4; responder os ajustes 1 e 2.',
    });
    expect(situacao(rascunho({ respostas: sem('p3', 's4') }))).toMatchObject({ feitas: 7, total: 9, falta: 'Falta responder a pergunta 3; responder a premissa 4.' });
    expect(situacao(rascunho())).toMatchObject({ feitas: 9, falta: null });
  });

  it.each(Object.keys(respostas))('um único item aberto bloqueia: %s', (id) => {
    expect(situacao(rascunho({ respostas: sem(id) })).falta).not.toBeNull();
  });

  it.each(['p2', 's4', 'a2'])('texto livre só conta quando escrito: %s', (id) => {
    for (const texto of [undefined, '', '  \n']) {
      expect(situacao(rascunho({ respostas: { ...respostas, [id]: { valor: 'livre', texto } } })).falta).toMatch(/^Falta escrever o texto d/);
    }
  });

  it('recusar ajuste de segurança avisa sem bloquear', () => {
    const ajustes = interpretacao.ajustes.map((a) => ({ ...a, risco: 'sem volta' }));
    expect(situacao(rascunho({ interpretacao: { ...interpretacao, ajustes } }))).toMatchObject({ falta: null, riscos: 1 });
  });

  it('avisos não contam nem bloqueiam', () => {
    const avisos = ['a', 'b', 'c'];
    expect(situacao(rascunho({ interpretacao: { ...interpretacao, avisos } }))).toMatchObject({ total: 9, falta: null });
  });

  it('a pergunta extra bloqueia até ser respondida', () => {
    const extra = { ...interpretacao.perguntas[0]!, id: 'x1' };
    expect(situacao(rascunho({ extra }))).toMatchObject({ feitas: 9, total: 10, falta: 'Falta responder a pergunta 4.' });
    expect(extraPendente(rascunho({ extra }))).toBe(true);
    expect(extraPendente(rascunho({ extra, respostas: { ...respostas, x1: { valor: '0' } } }))).toBe(false);
  });
});

it('confirmar as restantes não alcança o que já foi tocado', () => {
  expect(restantes(rascunho({ respostas: { s1: { valor: 'nao' }, s2: { valor: 'livre' }, a1: { valor: 'nao' } } }), 'premissa')).toEqual(['s3', 's4']);
  expect(restantes(rascunho({ respostas: { a1: { valor: 'nao' } } }), 'ajuste')).toEqual(['a2']);
});

it('aceita só respostas que existem no item', () => {
  const r = rascunho();
  for (const [id, valor] of [['p1', '2'], ['p1', 'sim'], ['p1', '-1'], ['s1', '0'], ['a1', ''], ['x1', '0'], ['__proto__', 'sim']] as const) {
    expect(respostaValida(r, id, { valor }), `${id}=${valor}`).toBe(false);
  }
  expect(respostaValida(r, 'p1', { valor: '1' })).toBe(true);
});

it('marca o prompt como desatualizado e desmarca quando a mudança é desfeita', () => {
  const versao = { criadaEm: '', titulo: '', prompt: '', texto: '', termos_usados: [], effort_sugerido: 'low' as const, respostas };
  const com = (mudanca: Rascunho['respostas']) => desatualizado(rascunho({ versoes: [versao], respostas: { ...respostas, ...mudanca } }));
  expect(com({})).toBe(false);
  expect(com({ p1: { valor: '0' } })).toBe(true);
  expect(com({ a2: { valor: 'livre', texto: 'outro' } })).toBe(true);
  expect(com({ p1: { valor: '1', texto: 'rascunho não usado' } })).toBe(false);
});

describe('entrada da geração', () => {
  const bloco = (nome: string, r = rascunho()) => new RegExp(`<${nome}>\\n([\\s\\S]*?)\\n</${nome}>`).exec(entradaGeracao('contexto', r))?.[1];

  it('leva respostas como decisões, e a correção no lugar da premissa', () => {
    expect(bloco('respostas')).toContain('[p1] Quando o dinheiro deve cair?\nResposta: De uma vez no fim da rodada');
    expect(bloco('respostas')).toContain('Resposta: Um sapo taiko');
    expect(bloco('premissas_confirmadas')).toContain(`[s4] ${CORRIGIDA}`);
    expect(entradaGeracao('contexto', rascunho())).not.toContain('Arqueiro');
  });

  it('põe negados e recusados só na lista de proibidos', () => {
    const { premissas, ajustes } = interpretacao;
    expect(bloco('itens_proibidos')).toBe(`- ${premissas[2]!.texto}\n- ${ajustes[0]!.texto_no_prompt}`);
    expect(bloco('premissas_confirmadas')).not.toContain('renda automática');
    expect(bloco('ajustes_incluidos')).toBe(`[a2] ${EDITADO}`);
  });

  it('não leva os avisos', () => {
    expect(entradaGeracao('contexto', rascunho())).not.toContain(interpretacao.avisos[0]);
  });
});

describe('montagem do prompt', () => {
  it('usa o texto aprovado do ajuste, e não o da IA', () => {
    const prompt = montarPrompt(rascunho(), geracao.partes, 'pt-BR');
    expect(prompt).toBe(`Crie um herói que não ataca e gera dinheiro no fim da rodada.\n\nO tema é um sapo taiko, com níveis de 1 a 20.\n\n${EDITADO}`);
  });

  it('acrescenta o ajuste que a IA esqueceu e não repete o que ela duplicou', () => {
    const [a, , c] = geracao.partes;
    expect(montarPrompt(rascunho(), [a!], 'pt-BR')).toBe(`${a!.texto}\n\n${EDITADO}`);
    expect(montarPrompt(rascunho(), [c!, a!, c!], 'pt-BR')).toBe(`${EDITADO}\n\n${a!.texto}`);
  });

  it.each([
    ['sem origem', []],
    ['origem que não existe', ['aviso']],
    ['premissa negada', ['pedido', 's3']],
    ['ajuste recusado', ['a1']],
    ['ajuste misturado com o pedido', ['pedido', 'a2']],
  ])('recusa parte com %s', async (_nome, origens) => {
    expect((await erroDe(() => montarPrompt(rascunho(), [{ texto: 'x', origens }], 'pt-BR'))).tipo).toBe('sem_origem');
  });

  it('recusa o texto de item negado mesmo com origem válida', async () => {
    const texto = 'Faça o herói. crie nome, visual e música originais sem usar elementos do Benjamin ou do Bloons';
    expect((await erroDe(() => montarPrompt(rascunho(), [{ texto, origens: ['pedido'] }], 'pt-BR'))).tipo).toBe('sem_origem');
  });
});

it('normaliza ids, "Outra" repetida, recomendação e caminhos', () => {
  const pasta = pastaTemporaria();
  const pergunta = { id: 'q', texto: 't', opcoes: ['Outra', 'Sim', 'Não'], recomendada: 1, motivo: 'm' };
  const n = normalizarInterpretacao(pasta, {
    ...interpretacao, perguntas: [pergunta, { ...pergunta, recomendada: 9 }],
    premissas: [{ id: 'q', texto: 'a' }, { id: 'q', texto: 'b' }], arquivos_relevantes: ['.', '..', 'nada.ts', 'C:\\Windows'],
  });
  expect(n.perguntas).toMatchObject([{ id: 'p1', opcoes: ['Sim', 'Não'], recomendada: 0 }, { id: 'p2', recomendada: -1 }]);
  expect(n.premissas.map((p) => p.id)).toEqual(['s1', 's2']);
  expect(n.arquivos_relevantes).toEqual([]);
});
