// Exemplo de referência. Também é lido pelo teste de tela, então só importa tipos.
import type { Geracao, Interpretacao, RespostaItem } from '../src/shared/tipos';

export const pedido = 'faz um herói igual o macaco dj do bloons que dá income';

export const interpretacao: Interpretacao = {
  entendimento: 'você quer um herói novo, inspirado no DJ do Bloons, que não ataca e gera dinheiro durante a partida.',
  perguntas: [
    { id: 'p1', texto: 'Quando o dinheiro deve cair?', opcoes: ['Em intervalos durante a rodada', 'De uma vez no fim da rodada'], recomendada: 1, motivo: 'é mais simples de equilibrar e de entender.' },
    { id: 'p2', texto: 'Qual deve ser o tema do herói?', opcoes: ['DJ em versão robô', 'Outro tema, só com a função de gerar dinheiro'], recomendada: 0, motivo: 'mantém a ideia do seu pedido e combina com o jogo.' },
    { id: 'p3', texto: 'No co-op, para quem vai a renda?', opcoes: ['Só para o dono do herói', 'Dividida por igual entre todos'], recomendada: 0, motivo: 'evita que o time dependa de um jogador.' },
  ],
  premissas: [
    { id: 's1', texto: '"Herói do macaco DJ do Bloons" é o Benjamin do BTD6, que tem visual de DJ, não ataca e gera dinheiro.' },
    { id: 's2', texto: '"Income" é o dinheiro da partida, usado para comprar torres, e não o Cash da conta.' },
    { id: 's3', texto: 'A renda automática é o centro do herói. Uma habilidade ativa de dinheiro entra só como opção a avaliar na ficha.' },
    { id: 's4', texto: 'O herói terá níveis de 1 a 10, como o Arqueiro.' },
  ],
  ajustes: [
    { id: 'a1', texto_no_prompt: 'Crie nome, visual e música originais, sem usar elementos do Benjamin ou do Bloons.', motivo: 'os dois pertencem a outra empresa.', recomendado: true, risco: null },
    { id: 'a2', texto_no_prompt: 'Teste o equilíbrio da renda em partida solo e em co-op antes de fixar os valores.', motivo: 'um herói que só gera dinheiro pode desequilibrar o co-op.', recomendado: true, risco: null },
  ],
  avisos: ['Benjamin e Bloons são de outra empresa.'],
  arquivos_relevantes: [],
};

export const EDITADO = 'Teste a renda em co-op com quatro jogadores.';
export const CORRIGIDA = 'O herói terá níveis de 1 a 20.';

/** Uma resposta de cada tipo: opção, Outra, confirmada, negada, corrigida, recusado e editado. */
export const respostas: Record<string, RespostaItem> = {
  p1: { valor: '1' }, p2: { valor: 'livre', texto: 'Um sapo taiko' }, p3: { valor: '0' },
  s1: { valor: 'sim' }, s2: { valor: 'sim' }, s3: { valor: 'nao' }, s4: { valor: 'livre', texto: CORRIGIDA },
  a1: { valor: 'nao' }, a2: { valor: 'livre', texto: EDITADO },
};

export const geracao: Geracao = {
  destino: 'agente',
  titulo: 'Herói que gera renda',
  partes: [
    { texto: 'Crie um herói que não ataca e gera dinheiro no fim da rodada.', origens: ['pedido', 'p1', 's1', 's2'] },
    { texto: 'O tema é um sapo taiko, com níveis de 1 a 20.', origens: ['p2', 's4'] },
    { texto: 'texto que o app troca pelo aprovado', origens: ['a2'] },
  ],
  termos_usados: [],
  effort_sugerido: 'medium', imagens: [],
};
