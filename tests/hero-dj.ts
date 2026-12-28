// Reference example. The screen test reads it too, so it only imports types.
import type { Generation, Interpretation, ItemAnswer } from '../src/shared/types';

export const request = 'make a hero like the dj monkey from bloons that gives income';

export const interpretation: Interpretation = {
  understanding: 'you want a new hero, inspired by the DJ from Bloons, that does not attack and earns money during the match.',
  questions: [
    { id: 'q1', text: 'When should the money come in?', choices: ['At intervals during the round', 'All at once at the end of the round'], recommendedOption: 1, reason: 'it is simpler to balance and to understand.' },
    { id: 'q2', text: "What should the hero's theme be?", choices: ['A robot version of the DJ', 'Another theme, keeping only the money-making role'], recommendedOption: 0, reason: 'it keeps the idea of your request and fits the game.' },
    { id: 'q3', text: 'In co-op, who gets the income?', choices: ["Only the hero's owner", 'Split evenly among everyone'], recommendedOption: 0, reason: 'it keeps the team from depending on one player.' },
  ],
  assumptions: [
    { id: 'a1', text: '"DJ monkey hero from Bloons" is Benjamin from BTD6, who looks like a DJ, does not attack and earns money.' },
    { id: 'a2', text: '"Income" is the match money, used to buy towers, not the account\'s Cash.' },
    { id: 'a3', text: 'Automatic income is the core of the hero. An active money ability is only an option to consider in the design sheet.' },
    { id: 'a4', text: 'The hero will have levels 1 to 10, like the Archer.' },
  ],
  suggestions: [
    { id: 's1', prompt_text: 'Create original name, look and music, without using elements from Benjamin or Bloons.', reason: 'both belong to another company.', recommended: true, risk: null },
    { id: 's2', prompt_text: 'Test the income balance in solo and co-op matches before setting the values.', reason: 'a hero that only earns money can unbalance co-op.', recommended: true, risk: null },
  ],
  notices: ['Benjamin and Bloons belong to another company.'],
  relevant_files: [],
};

export const EDITED = 'Test the income in co-op with four players.';
export const CORRECTED = 'The hero will have levels 1 to 20.';

/** One answer of each kind: option, Other, confirmed, denied, corrected, refused and edited. */
export const answers: Record<string, ItemAnswer> = {
  q1: { value: '1' }, q2: { value: 'free', text: 'A taiko frog' }, q3: { value: '0' },
  a1: { value: 'yes' }, a2: { value: 'yes' }, a3: { value: 'no' }, a4: { value: 'free', text: CORRECTED },
  s1: { value: 'no' }, s2: { value: 'free', text: EDITED },
};

export const generation: Generation = {
  destination: 'agent',
  title: 'Hero that earns income',
  parts: [
    { text: 'Create a hero that does not attack and earns money at the end of the round.', origins: ['request', 'q1', 'a1', 'a2'] },
    { text: 'The theme is a taiko frog, with levels 1 to 20.', origins: ['q2', 'a4'] },
    { text: 'text the app replaces with the approved one', origins: ['s2'] },
  ],
  terms_used: [],
  suggested_effort: 'medium', images: [],
};
