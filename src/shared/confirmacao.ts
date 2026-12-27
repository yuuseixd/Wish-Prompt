import { tr, type Texto } from './lingua';
import type { Idioma, LinguaDoPedido, Pergunta, Rascunho, RespostaItem } from './tipos';

export type TipoItem = 'pergunta' | 'premissa' | 'ajuste';

export interface Item {
  id: string;
  tipo: TipoItem;
  /** Número mostrado na tela, dentro do próprio tipo. */
  n: number;
}

/** Língua em que a pessoa decidiu. */
export const linguaDe = (r: Rascunho): LinguaDoPedido => r.lingua ?? 'pt-BR';

export const perguntasDe = (r: Rascunho): Pergunta[] => [...(r.interpretacao?.perguntas ?? []), ...(r.extra ? [r.extra] : [])];

export function itensDe(r: Rascunho): Item[] {
  const numerar = (tipo: TipoItem, lista: { id: string }[]) => lista.map(({ id }, i) => ({ id, tipo, n: i + 1 }));
  return [
    ...numerar('pergunta', perguntasDe(r)),
    ...numerar('premissa', r.interpretacao?.premissas ?? []),
    ...numerar('ajuste', r.interpretacao?.ajustes ?? []),
  ];
}

/** Texto que vale para o item, ou null se falta responder. "nao" devolve string vazia. */
export function valorDe(r: Rascunho, item: Item, respostas = r.respostas): string | null {
  const resposta = respostas[item.id];
  if (!resposta) return null;
  if (resposta.valor === 'livre') return resposta.texto?.trim() || null;
  if (item.tipo === 'pergunta') return perguntasDe(r).find((p) => p.id === item.id)?.opcoes[Number(resposta.valor)] ?? null;
  if (resposta.valor === 'nao') return '';
  if (resposta.valor !== 'sim') return null;
  return textoDe(r, item);
}

/** Texto original do item, como a IA escreveu. */
export function textoDe(r: Rascunho, item: Item): string {
  if (item.tipo === 'pergunta') return perguntasDe(r).find((p) => p.id === item.id)?.texto ?? '';
  if (item.tipo === 'premissa') return r.interpretacao?.premissas.find((p) => p.id === item.id)?.texto ?? '';
  return r.interpretacao?.ajustes.find((a) => a.id === item.id)?.texto_no_prompt ?? '';
}

const juntar = (n: (string | number)[]) => (n.length > 1 ? `${n.slice(0, -1).join(', ')}${tr(' e ')}${n.at(-1)}` : `${n[0]}`);

/** Um só, vários, e o complemento de "escrever o texto". */
const FALTAS: Record<TipoItem, [Texto, Texto, Texto]> = {
  pergunta: ['responder a pergunta {n}', 'responder as perguntas {n}', 'da pergunta {n}'],
  premissa: ['responder a premissa {n}', 'responder as premissas {n}', 'da premissa {n}'],
  ajuste: ['responder o ajuste {n}', 'responder os ajustes {n}', 'do ajuste {n}'],
};

export interface Situacao {
  feitas: number;
  total: number;
  /** O que falta, em uma frase. Null quando dá para gerar. */
  falta: string | null;
  /** Ajustes de segurança recusados. */
  riscos: number;
}

/** Única regra de bloqueio: vale no botão, no atalho e no processo principal. */
export function situacao(r: Rascunho): Situacao {
  const itens = itensDe(r);
  const abertos = itens.filter((i) => valorDe(r, i) === null);
  const vazios = abertos.filter((i) => r.respostas[i.id]?.valor === 'livre').map((i) => tr(FALTAS[i.tipo][2], { n: i.n }));
  const partes = vazios.length ? [tr('escrever o texto {itens}', { itens: juntar(vazios) })] : [];
  for (const tipo of ['pergunta', 'premissa', 'ajuste'] as const) {
    const n = abertos.filter((i) => i.tipo === tipo && r.respostas[i.id]?.valor !== 'livre').map((i) => i.n);
    if (n.length) partes.push(tr(FALTAS[tipo][n.length > 1 ? 1 : 0], { n: juntar(n) }));
  }
  return {
    feitas: itens.length - abertos.length,
    total: itens.length,
    falta: partes.length ? tr('Falta {partes}.', { partes: partes.join('; ') }) : null,
    riscos: r.interpretacao?.ajustes.filter((a) => a.risco && r.respostas[a.id]?.valor === 'nao').length ?? 0,
  };
}

export const extraPendente = (r: Rascunho): boolean => !!r.extra && valorDe(r, { id: r.extra.id, tipo: 'pergunta', n: 0 }) === null;

/** Respostas para aceitar de uma vez o que ainda não foi tocado. */
export function restantes(r: Rascunho, tipo: 'premissa' | 'ajuste'): string[] {
  return itensDe(r).filter((i) => i.tipo === tipo && !r.respostas[i.id]).map((i) => i.id);
}

/** Compara o que vale agora com o que valia na última versão gerada. Desfazer a mudança volta a ficar em dia. */
export function desatualizado(r: Rascunho): boolean {
  const versao = r.versoes.at(-1);
  if (!versao) return false;
  return itensDe(r).some((i) => valorDe(r, i) !== valorDe(r, i, versao.respostas));
}

/** Idioma da última versão, quando não é o escolhido agora. */
export function outroIdioma(r: Rascunho, escolhido: Idioma): Idioma | null {
  const versao = r.versoes.at(-1);
  const idioma = versao?.idioma ?? 'pt-BR';
  return versao && idioma !== escolhido ? idioma : null;
}

export function respostaValida(r: Rascunho, id: string, resposta: RespostaItem): boolean {
  const item = itensDe(r).find((i) => i.id === id);
  if (!item) return false;
  if (resposta.valor === 'livre') return true;
  if (item.tipo !== 'pergunta') return resposta.valor === 'sim' || resposta.valor === 'nao';
  const total = perguntasDe(r).find((p) => p.id === id)?.opcoes.length ?? 0;
  return /^\d$/.test(resposta.valor) && Number(resposta.valor) < total;
}
