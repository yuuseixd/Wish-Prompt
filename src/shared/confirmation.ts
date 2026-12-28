import type { PromptLanguage, RequestLanguage, Question, Draft, ItemAnswer } from './types';

export type ItemKind = 'question' | 'assumption' | 'suggestion';

export interface Item {
  id: string;
  kind: ItemKind;
  /** Number shown on screen, within its own type. */
  n: number;
}

/** Language the person decided in. */
export const languageOf = (r: Draft): RequestLanguage => r.language ?? 'pt-BR';

export const questionsOf = (r: Draft): Question[] => [...(r.interpretation?.questions ?? []), ...(r.extra ? [r.extra] : [])];

export function itemsOf(r: Draft): Item[] {
  const numberItems = (kind: ItemKind, list: { id: string }[]) => list.map(({ id }, i) => ({ id, kind, n: i + 1 }));
  return [
    ...numberItems('question', questionsOf(r)),
    ...numberItems('assumption', r.interpretation?.assumptions ?? []),
    ...numberItems('suggestion', r.interpretation?.suggestions ?? []),
  ];
}

/** Text that counts for the item, or null if unanswered. "no" returns an empty string. */
export function valueFor(r: Draft, item: Item, answers = r.answers): string | null {
  const answer = answers[item.id];
  if (!answer) return null;
  if (answer.value === 'free') return answer.text?.trim() || null;
  if (item.kind === 'question') return questionsOf(r).find((p) => p.id === item.id)?.choices[Number(answer.value)] ?? null;
  if (answer.value === 'no') return '';
  if (answer.value !== 'yes') return null;
  return textOf(r, item);
}

/** Original text of the item, as the AI wrote it. */
export function textOf(r: Draft, item: Item): string {
  if (item.kind === 'question') return questionsOf(r).find((p) => p.id === item.id)?.text ?? '';
  if (item.kind === 'assumption') return r.interpretation?.assumptions.find((p) => p.id === item.id)?.text ?? '';
  return r.interpretation?.suggestions.find((a) => a.id === item.id)?.prompt_text ?? '';
}

const joinText = (n: (string | number)[]) => (n.length > 1 ? `${n.slice(0, -1).join(', ')} and ${n.at(-1)}` : `${n[0]}`);

/** One, several, and the complement of "write the text for". */
const MISSING: Record<ItemKind, [string, string, string]> = {
  question: ['answer question {n}', 'answer questions {n}', 'question {n}'],
  assumption: ['confirm assumption {n}', 'confirm assumptions {n}', 'assumption {n}'],
  suggestion: ['decide on suggestion {n}', 'decide on suggestions {n}', 'suggestion {n}'],
};

export interface ItemStatus {
  done: number;
  total: number;
  /** What's missing, in one sentence. Null when it's possible to generate. */
  missing: string | null;
  /** Safety suggestions refused. */
  risks: number;
}

/** The only blocking rule: it applies to the button, the shortcut and the main process. */
export function status(r: Draft): ItemStatus {
  const items = itemsOf(r);
  const open = items.filter((i) => valueFor(r, i) === null);
  const blank = open.filter((i) => r.answers[i.id]?.value === 'free').map((i) => MISSING[i.kind][2].replace('{n}', String(i.n)));
  const parts = blank.length ? [`write the text for ${joinText(blank)}`] : [];
  for (const kind of ['question', 'assumption', 'suggestion'] as const) {
    const n = open.filter((i) => i.kind === kind && r.answers[i.id]?.value !== 'free').map((i) => i.n);
    if (n.length) parts.push(MISSING[kind][n.length > 1 ? 1 : 0].replace('{n}', joinText(n)));
  }
  return {
    done: items.length - open.length,
    total: items.length,
    missing: parts.length ? `You still need to ${parts.join('; ')}.` : null,
    risks: r.interpretation?.suggestions.filter((a) => a.risk && r.answers[a.id]?.value === 'no').length ?? 0,
  };
}

export const extraPending = (r: Draft): boolean => !!r.extra && valueFor(r, { id: r.extra.id, kind: 'question', n: 0 }) === null;

/** Answers to accept at once everything not touched yet. */
export function remaining(r: Draft, kind: 'assumption' | 'suggestion'): string[] {
  return itemsOf(r).filter((i) => i.kind === kind && !r.answers[i.id]).map((i) => i.id);
}

/** Compares what counts now with what counted in the last generated version. Undoing the change makes it current again. */
export function outdated(r: Draft): boolean {
  const version = r.versions.at(-1);
  if (!version) return false;
  return itemsOf(r).some((i) => valueFor(r, i) !== valueFor(r, i, version.answers));
}

/** Language of the last version, when it isn't the one chosen now. */
export function otherPromptLanguage(r: Draft, chosen: PromptLanguage): PromptLanguage | null {
  const version = r.versions.at(-1);
  const promptLanguage = version?.promptLanguage ?? 'pt-BR';
  return version && promptLanguage !== chosen ? promptLanguage : null;
}

export function validAnswer(r: Draft, id: string, answer: ItemAnswer): boolean {
  const item = itemsOf(r).find((i) => i.id === id);
  if (!item) return false;
  if (answer.value === 'free') return true;
  if (item.kind !== 'question') return answer.value === 'yes' || answer.value === 'no';
  const total = questionsOf(r).find((p) => p.id === id)?.choices.length ?? 0;
  return /^\d$/.test(answer.value) && Number(answer.value) < total;
}
