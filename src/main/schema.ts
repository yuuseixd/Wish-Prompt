import analysisSchema from '../../resources/analysis.schema.json';
import generationSchema from '../../resources/generation.schema.json';
import interpretationSchema from '../../resources/interpretation.schema.json';
import { DELIVERABLES, PROMPT_LANGUAGES } from '../shared/types';

const { new_question: _, ...withoutNewQuestion } = generationSchema.properties;
/** Used in the extra round: the AI can't ask again. */
const finalGenerationSchema = { ...generationSchema, properties: withoutNewQuestion };

const facts = {
  type: 'array',
  maxItems: 6,
  items: { type: 'object', additionalProperties: false, required: ['text', 'file'], properties: { text: { type: 'string' }, file: { type: 'string', description: 'Path relative to the project folder' } } },
};

/**
 * What the AI answers: the interpretation, the language the person wrote in, the deliverable types and the project facts.
 * Drafts keep the four apart: an earlier version of the app refuses an interpretation with a field it doesn't know.
 */
const requestedInterpretationSchema = {
  ...interpretationSchema,
  required: ['request_language', 'deliverable_types', 'facts', ...interpretationSchema.required],
  properties: { request_language: { type: 'string', enum: [...Object.keys(PROMPT_LANGUAGES), 'other'], description: 'Language of original_request' }, deliverable_types: { type: 'array', minItems: 1, maxItems: 3, items: { type: 'string', enum: [...DELIVERABLES] } }, ...interpretationSchema.properties, facts },
};

export { analysisSchema, generationSchema, finalGenerationSchema, interpretationSchema, requestedInterpretationSchema };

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

function kindOf(value: unknown): string {
  if (value === null) return 'null';
  return Array.isArray(value) ? 'array' : typeof value;
}

/** Validates only the subset of JSON Schema that the app's schemas use. */
export function isValid(schema: Schema, value: unknown): boolean {
  const kind = kindOf(value);
  if (schema.type && ![schema.type].flat().some((t) => t === kind || (t === 'integer' && Number.isInteger(value)))) return false;
  if (schema.enum && !schema.enum.includes(value)) return false;
  if (Array.isArray(value)) {
    return value.length >= (schema.minItems ?? 0) && value.length <= (schema.maxItems ?? Infinity) && value.every((v) => !schema.items || isValid(schema.items, v));
  }
  if (kind === 'object') {
    const object = value as Record<string, unknown>;
    if (schema.required?.some((k) => !Object.hasOwn(object, k))) return false;
    return Object.entries(object).every(([k, v]) => {
      const child = schema.properties && Object.hasOwn(schema.properties, k) ? schema.properties[k] : undefined;
      return child ? isValid(child, v) : schema.additionalProperties !== false;
    });
  }
  return true;
}
