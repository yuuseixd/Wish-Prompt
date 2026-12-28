import { describe, expect, it } from 'vitest';
import { generationInput, buildPrompt, normalizeInterpretation } from '../src/main/prompt';
import { outdated, extraPending, validAnswer, remaining, status } from '../src/shared/confirmation';
import type { Draft } from '../src/shared/types';
import { errorFrom, tempFolder } from './support';
import { CORRECTED, EDITED, generation, interpretation, request, answers } from './hero-dj';

const draft = (r: Partial<Draft> = {}): Draft => ({ id: 'r', request, interpretation, extra: null, answers, versions: [], ...r });
const without = (...ids: string[]) => Object.fromEntries(Object.entries(answers).filter(([id]) => !ids.includes(id)));

describe('blocker', () => {
  it('counts questions, assumptions and suggestions and says what is missing', () => {
    expect(status(draft({ answers: {} }))).toMatchObject({
      done: 0, total: 9, missing: 'You still need to answer questions 1, 2 and 3; confirm assumptions 1, 2, 3 and 4; decide on suggestions 1 and 2.',
    });
    expect(status(draft({ answers: without('q3', 'a4') }))).toMatchObject({ done: 7, total: 9, missing: 'You still need to answer question 3; confirm assumption 4.' });
    expect(status(draft())).toMatchObject({ done: 9, missing: null });
  });

  it.each(Object.keys(answers))('a single open item blocks: %s', (id) => {
    expect(status(draft({ answers: without(id) })).missing).not.toBeNull();
  });

  it.each(['q2', 'a4', 's2'])('free text only counts once written: %s', (id) => {
    for (const text of [undefined, '', '  \n']) {
      expect(status(draft({ answers: { ...answers, [id]: { value: 'free', text } } })).missing).toMatch(/^You still need to write the text for/);
    }
  });

  it('leaving out a safety suggestion warns without blocking', () => {
    const suggestions = interpretation.suggestions.map((a) => ({ ...a, risk: 'no way back' }));
    expect(status(draft({ interpretation: { ...interpretation, suggestions } }))).toMatchObject({ missing: null, risks: 1 });
  });

  it('notices neither count nor block', () => {
    const notices = ['a', 'b', 'c'];
    expect(status(draft({ interpretation: { ...interpretation, notices } }))).toMatchObject({ total: 9, missing: null });
  });

  it('the extra question blocks until it is answered', () => {
    const extra = { ...interpretation.questions[0]!, id: 'x1' };
    expect(status(draft({ extra }))).toMatchObject({ done: 9, total: 10, missing: 'You still need to answer question 4.' });
    expect(extraPending(draft({ extra }))).toBe(true);
    expect(extraPending(draft({ extra, answers: { ...answers, x1: { value: '0' } } }))).toBe(false);
  });
});

it('confirming the rest does not reach what was already touched', () => {
  expect(remaining(draft({ answers: { a1: { value: 'no' }, a2: { value: 'free' }, s1: { value: 'no' } } }), 'assumption')).toEqual(['a3', 'a4']);
  expect(remaining(draft({ answers: { s1: { value: 'no' } } }), 'suggestion')).toEqual(['s2']);
});

it('accepts only answers that exist in the item', () => {
  const r = draft();
  for (const [id, value] of [['q1', '2'], ['q1', 'yes'], ['q1', '-1'], ['a1', '0'], ['s1', ''], ['x1', '0'], ['__proto__', 'yes']] as const) {
    expect(validAnswer(r, id, { value }), `${id}=${value}`).toBe(false);
  }
  expect(validAnswer(r, 'q1', { value: '1' })).toBe(true);
});

it('marks the prompt as outdated and clears it when the change is undone', () => {
  const version = { createdAt: '', title: '', prompt: '', text: '', terms_used: [], suggested_effort: 'low' as const, answers };
  const com = (change: Draft['answers']) => outdated(draft({ versions: [version], answers: { ...answers, ...change } }));
  expect(com({})).toBe(false);
  expect(com({ q1: { value: '0' } })).toBe(true);
  expect(com({ s2: { value: 'free', text: 'other' } })).toBe(true);
  expect(com({ q1: { value: '1', text: 'unused draft' } })).toBe(false);
});

describe('generation input', () => {
  const chunk = (name: string, r = draft()) => new RegExp(`<${name}>\\n([\\s\\S]*?)\\n</${name}>`).exec(generationInput('context', r))?.[1];

  it('takes answers as decisions, and the correction in place of the assumption', () => {
    expect(chunk('answers')).toContain('[q1] When should the money come in?\nAnswer: All at once at the end of the round');
    expect(chunk('answers')).toContain('Answer: A taiko frog');
    expect(chunk('confirmed_assumptions')).toContain(`[a4] ${CORRECTED}`);
    expect(generationInput('context', draft())).not.toContain('Archer');
  });

  it('puts denied and refused items only in the forbidden list', () => {
    const { assumptions, suggestions } = interpretation;
    expect(chunk('forbidden_items')).toBe(`- ${assumptions[2]!.text}\n- ${suggestions[0]!.prompt_text}`);
    expect(chunk('confirmed_assumptions')).not.toContain('automatic income');
    expect(chunk('included_suggestions')).toBe(`[s2] ${EDITED}`);
  });

  it('leaves the notices out', () => {
    expect(generationInput('context', draft())).not.toContain(interpretation.notices[0]);
  });
});

describe('prompt assembly', () => {
  it("uses the approved text of the suggestion, not the AI's", () => {
    const prompt = buildPrompt(draft(), generation.parts, 'pt-BR');
    expect(prompt).toBe(`Create a hero that does not attack and earns money at the end of the round.

The theme is a taiko frog, with levels 1 to 20.

${EDITED}`);
  });

  it('adds the suggestion the AI forgot and does not repeat what it duplicated', () => {
    const [a, , c] = generation.parts;
    expect(buildPrompt(draft(), [a!], 'pt-BR')).toBe(`${a!.text}\n\n${EDITED}`);
    expect(buildPrompt(draft(), [c!, a!, c!], 'pt-BR')).toBe(`${EDITED}\n\n${a!.text}`);
  });

  it.each([
    ['no origin', []],
    ['an origin that does not exist', ['notice']],
    ['a denied assumption', ['request', 'a3']],
    ['a refused suggestion', ['s1']],
    ['a suggestion mixed with the request', ['request', 's2']],
  ])('refuses a part with %s', async (_name, origins) => {
    expect((await errorFrom(() => buildPrompt(draft(), [{ text: 'x', origins }], 'pt-BR'))).kind).toBe('no_origin');
  });

  it('refuses the text of a denied item even with a valid origin', async () => {
    const text = 'Make the hero. create original name, look and music without using elements from Benjamin or Bloons';
    expect((await errorFrom(() => buildPrompt(draft(), [{ text, origins: ['request'] }], 'pt-BR'))).kind).toBe('no_origin');
  });
});

it('normalizes ids, a repeated "Other", the recommendation and paths', () => {
  const folder = tempFolder();
  const question = { id: 'q', text: 't', choices: ['Other', 'Yes', 'No'], recommendedOption: 1, reason: 'm' };
  const n = normalizeInterpretation(folder, {
    ...interpretation, questions: [question, { ...question, recommendedOption: 9 }],
    assumptions: [{ id: 'q', text: 'a' }, { id: 'q', text: 'b' }], relevant_files: ['.', '..', 'nothing.ts', 'C:\\Windows'],
  });
  expect(n.questions).toMatchObject([{ id: 'q1', choices: ['Yes', 'No'], recommendedOption: 0 }, { id: 'q2', recommendedOption: -1 }]);
  expect(n.assumptions.map((p) => p.id)).toEqual(['a1', 'a2']);
  expect(n.relevant_files).toEqual([]);
});
