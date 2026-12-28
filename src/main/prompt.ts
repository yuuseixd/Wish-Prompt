import generationMd from '../../resources/generation.md?raw';
import { itemsOf, languageOf, textOf, valueFor, type ItemKind } from '../shared/confirmation';
import { PROMPT_LANGUAGES, type Deliverable, type Fact, type Generation, type PromptLanguage, type Interpretation, type RequestLanguage, type Question, type Draft } from '../shared/types';
import { Failure } from './errors';
import { pathInProject } from './images';

const tag = (name: string, content: string) => (content ? `<${name}>\n${content}\n</${name}>\n` : '');

export function interpretationInput(context: string, request: string, choice: Deliverable[] = []): string {
  return [tag('project_context', context), tag('chosen_types', choice.join(', ')), tag('original_request', request)].filter(Boolean).join('\n');
}

/** Carries only decisions already made. What was refused goes separately, as forbidden. */
export function generationInput(context: string, r: Draft): string {
  const items = itemsOf(r).map((i) => ({ ...i, text: textOf(r, i), value: valueFor(r, i) }));
  const accepted = (kind: ItemKind) => items.filter((i) => i.kind === kind && i.value).map((i) => `[${i.id}] ${i.value}`).join('\n');
  return [
    tag('project_context', context),
    tag('project_facts', (r.facts ?? []).map((f) => `[${f.id}] ${f.text} (${f.file})`).join('\n')),
    tag('relevant_files', (r.interpretation?.relevant_files ?? []).join('\n')),
    tag('original_request', r.request),
    tag('answers', items.filter((i) => i.kind === 'question').map((i) => `[${i.id}] ${i.text}
Answer: ${i.value}`).join('\n')),
    tag('confirmed_assumptions', accepted('assumption')),
    tag('included_suggestions', accepted('suggestion')),
    tag('forbidden_items', items.filter((i) => i.value === '').map((i) => `- ${i.text}`).join('\n')),
  ].filter(Boolean).join('\n');
}

/** Just Prompt: the person started without a project, and neither step may assume there is one. */
export const NO_PROJECT_READING = `
NO PROJECT
The person chose to start without opening a project. This section overrides the others.
- There is no folder, file or context to look at. Work only from original_request.
- Return facts and relevant_files empty.
- Do not write about a file, command, technology or rule the person did not mention. If
  one of those changes the result, ask.
- Any AI may receive the prompt. Ask which one only if that changes the text.
- Do not warn that a project is missing: it was a choice.
`;
const NO_PROJECT_WRITING = `
NO PROJECT
The person chose to start without opening a project. This section overrides the others.
- There is no project context, fact or file. "context" is not a valid origin.
- Do not mention a file, command or technology that is not in the request or the answers.
- destination is "agent" only when the prompt is for a coding agent. Otherwise, "external".
- Return images empty.
`;

const VISUAL = `In the image or video part, do not explain a project rule, the reason for a decision or
how something works, even if it is in the sources: whoever generates it may put the
explanation in the result. This overrides what the other sections say about reasons and
rules. What the person answered or approved always goes in, as a description of the
result. If the recipient is an agent in the project, add only the tool, the files and
the steps it will use.`;

/** Filter by deliverable type: how many facts go along and what the prompt may carry. */
const FILTERS: Record<Deliverable, { facts: number; name: string; rule: string }> = {
  code: { facts: 4, name: 'code', rule: 'From the project, include only what prevents a mistake. Do not describe what the recipient will notice on opening the file you mention.' },
  image: { facts: 3, name: 'image', rule: 'Write only what should appear in it: subject, composition, style, colors, light, measurements and exact texts.' },
  video: { facts: 4, name: 'video', rule: 'Write only what is seen and heard: scenes in order, action, camera, style, duration, format, sound and exact texts.' },
  document: { facts: 4, name: 'document', rule: 'From the project, include what is already decided, the values to compare and the model to follow. Do not describe how the code works inside, unless that changes a decision in the document.' },
  other: { facts: 3, name: 'other result', rule: 'From the project, include only what changes the requested result.' },
};
const MAX_FACTS = 6;

function deliverableRules(deliverables: Deliverable[], chosen: boolean): string {
  if (!deliverables.length) return '';
  return [
    'TYPE OF DELIVERABLE',
    ...deliverables.map((e) => `- ${FILTERS[e].name}: ${FILTERS[e].rule}`),
    ...(deliverables.length > 1 ? ['These are different deliverables of the same request. Each one follows only its own rule. In the prompt, separate what belongs to each one under a heading, and say only once what applies to all of them.'] : []),
    ...(deliverables.some((e) => e === 'image' || e === 'video') ? [VISUAL] : []),
    chosen ? 'The person chose the type on the screen. Do not add or replace any.' : 'If the answers changed what will be delivered, follow the answers.',
  ].join('\n') + '\n\n';
}

export function generationInstructions(promptLanguage: PromptLanguage, which: RequestLanguage, deliverables: Deliverable[] = [], chosen = false, withoutProject = false): string {
  const kind = deliverableRules(deliverables, chosen);
  const suggestions = promptLanguage === which
    ? 'The app inserts the approved text.'
    : `Translate the approved text into ${PROMPT_LANGUAGES[promptLanguage]}, without adding, removing or softening anything. If it is already in that language, copy it unchanged.`;
  return generationMd.replace('{{TYPE}}', kind).replaceAll('{{PROMPT_LANGUAGE}}', PROMPT_LANGUAGES[promptLanguage]).replaceAll('{{SUGGESTIONS}}', suggestions).replaceAll('{{PERSON_LANGUAGE}}', which === 'other' ? 'the same language as original_request' : PROMPT_LANGUAGES[which]) + (withoutProject ? NO_PROJECT_WRITING : '');
}

function normalizeQuestion(p: Question, id: string): Question {
  // The app adds "Other". If the AI sends one too, only the app's stays.
  const withoutOther = p.choices.filter((o) => !/^(outr[ao]|other|otr[ao]|autre|andere|altr[ao])\.?$/i.test(o.trim()));
  const choices = withoutOther.length >= 2 ? withoutOther : p.choices;
  return { ...p, id, choices, recommendedOption: choices.indexOf(p.choices[p.recommendedOption] ?? '') };
}

/** Replaces the AI's ids with the app's own, without repeats, and drops paths that don't exist in the project. */
export function normalizeInterpretation(folder: string, i: Interpretation): Interpretation {
  return {
    ...i,
    questions: i.questions.map((p, n) => normalizeQuestion(p, `q${n + 1}`)),
    assumptions: i.assumptions.map((p, n) => ({ ...p, id: `a${n + 1}` })),
    suggestions: i.suggestions.map((a, n) => ({ ...a, id: `s${n + 1}` })),
    relevant_files: i.relevant_files.filter((c) => pathInProject(folder, c) !== null),
  };
}

/** A fact without a file that exists in the project stays out: there's no telling where it came from. */
export function normalizeFacts(folder: string, facts: Omit<Fact, 'id'>[], deliverables: Deliverable[]): Fact[] {
  const limit = Math.min(MAX_FACTS, deliverables.reduce((s, e) => s + FILTERS[e].facts, 0));
  return facts
    .map((f) => ({ text: f.text.trim(), file: pathInProject(folder, f.file.trim().replace(/:\d+([-,:]\d+)*$/, ''))?.replaceAll('\\', '/') }))
    .filter((f): f is Omit<Fact, 'id'> => !!f.text && !!f.file)
    .slice(0, limit)
    .map((f, n) => ({ id: `f${n + 1}`, ...f }));
}

export const normalizeExtra = (p: Question): Question => normalizeQuestion(p, 'x1');

const simplify = (t: string) => t.toLowerCase().replace(/[\s.;:,"'`]+/g, ' ').trim();

const bullet = (line = '') => /^\s*(?:([-*•])|\d+[.)])\s/.exec(line)?.[0].trim().replace(/\d+/, '1') ?? null;

/** One paragraph per part. Consecutive items of the same list stay together, without a blank line between them. */
function joinText(texts: string[]): string {
  return texts.reduce((all, text) => {
    const previous = bullet(all.split('\n').at(-1));
    return `${all}${previous && previous === bullet(text.split('\n')[0]) ? '\n' : '\n\n'}${text}`;
  });
}

/**
 * Builds the prompt only from parts with an approved origin. When the prompt comes out in the language the person decided in,
 * the text of the suggestions comes from the draft, never from the AI. In other languages it's the AI's translation of the approved text.
 */
export function buildPrompt(r: Draft, parts: Generation['parts'], promptLanguage: PromptLanguage, withoutProject = false): string {
  const translated = promptLanguage !== languageOf(r);
  const items = itemsOf(r);
  const suggestions = new Map(items.filter((i) => i.kind === 'suggestion' && valueFor(r, i)).map((i) => [i.id, valueFor(r, i)!]));
  const origins = new Set(['request', ...(withoutProject ? [] : ['context']), ...(r.facts ?? []).map((f) => f.id), ...items.filter((i) => valueFor(r, i)).map((i) => i.id)]);
  const forbidden = items.filter((i) => valueFor(r, i) === '').map((i) => simplify(textOf(r, i))).filter(Boolean);
  const used = new Set<string>();
  const texts: string[] = [];

  for (const part of parts) {
    if (!part.origins.length || part.origins.some((o) => !origins.has(o))) throw new Failure('no_origin');
    const suggestion = part.origins.find((o) => suggestions.has(o));
    if (suggestion) {
      // Mixed with another origin, the approved text can't be guaranteed.
      if (part.origins.some((o) => o !== suggestion)) throw new Failure('no_origin');
      const text = translated ? part.text.trim() : suggestions.get(suggestion)!;
      if (!text) continue;
      if (!used.has(suggestion)) texts.push(text);
      used.add(suggestion);
      continue;
    }
    const text = part.text.trim();
    if (forbidden.some((p) => simplify(text).includes(p))) {
      throw new Failure('no_origin', 'The AI used something you left out. Your answers are still here; generate again.');
    }
    if (text) texts.push(text);
  }
  // An approved suggestion the AI forgot goes at the end. Without its translation, the prompt would be incomplete.
  for (const [id, text] of suggestions) {
    if (used.has(id)) continue;
    if (translated) throw new Failure('no_origin', 'The AI left out a suggestion you approved. Your answers are still here; generate again.');
    texts.push(text);
  }
  if (!texts.length) throw new Failure('invalid_answer');
  return joinText(texts);
}
