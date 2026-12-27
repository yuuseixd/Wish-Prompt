import esquemaAnalise from '../../resources/analise.schema.json';
import esquemaGeracao from '../../resources/geracao.schema.json';
import esquemaInterpretacao from '../../resources/interpretacao.schema.json';
import { ENTREGAS, IDIOMAS } from '../shared/tipos';

const { nova_pergunta: _, ...semNovaPergunta } = esquemaGeracao.properties;
/** Usado na rodada extra: a IA não pode perguntar de novo. */
const esquemaGeracaoFinal = { ...esquemaGeracao, properties: semNovaPergunta };

const fatos = {
  type: 'array',
  maxItems: 6,
  items: { type: 'object', additionalProperties: false, required: ['texto', 'arquivo'], properties: { texto: { type: 'string' }, arquivo: { type: 'string', description: 'Caminho relativo à pasta do projeto' } } },
};

/**
 * O que a IA responde: a interpretação, a língua em que a pessoa escreveu, os tipos de entrega e os fatos do projeto.
 * Os rascunhos guardam os quatro separados: uma versão anterior do app recusa interpretação com campo que não conhece.
 */
const esquemaInterpretacaoPedida = {
  ...esquemaInterpretacao,
  required: ['lingua_do_pedido', 'tipos_de_entrega', 'fatos', ...esquemaInterpretacao.required],
  properties: { lingua_do_pedido: { type: 'string', enum: [...Object.keys(IDIOMAS), 'outra'], description: 'Língua do pedido_original' }, tipos_de_entrega: { type: 'array', minItems: 1, maxItems: 3, items: { type: 'string', enum: [...ENTREGAS] } }, ...esquemaInterpretacao.properties, fatos },
};

export { esquemaAnalise, esquemaGeracao, esquemaGeracaoFinal, esquemaInterpretacao, esquemaInterpretacaoPedida };

export interface Schema {
  type?: string | string[];
  enum?: readonly unknown[];
  required?: string[];
  additionalProperties?: boolean;
  properties?: Record<string, Schema>;
  items?: Schema;
  minItems?: number;
  maxItems?: number;
  anyOf?: Schema[];
}

function tipoDe(valor: unknown): string {
  if (valor === null) return 'null';
  return Array.isArray(valor) ? 'array' : typeof valor;
}

/** Valida só o subconjunto de JSON Schema que os schemas do app usam. */
export function valida(schema: Schema, valor: unknown): boolean {
  const tipo = tipoDe(valor);
  if (schema.type && ![schema.type].flat().some((t) => t === tipo || (t === 'integer' && Number.isInteger(valor)))) return false;
  if (schema.enum && !schema.enum.includes(valor)) return false;
  if (Array.isArray(valor)) {
    return valor.length >= (schema.minItems ?? 0) && valor.length <= (schema.maxItems ?? Infinity) && valor.every((v) => !schema.items || valida(schema.items, v));
  }
  if (tipo === 'object') {
    const objeto = valor as Record<string, unknown>;
    if (schema.required?.some((k) => !Object.hasOwn(objeto, k))) return false;
    return Object.entries(objeto).every(([k, v]) => {
      const filho = schema.properties && Object.hasOwn(schema.properties, k) ? schema.properties[k] : undefined;
      return filho ? valida(filho, v) : schema.additionalProperties !== false;
    });
  }
  return true;
}
