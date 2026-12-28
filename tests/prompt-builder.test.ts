import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { readConfig, DEFAULTS } from '../src/main/config';
import { saveAnalysis, saveEdit } from '../src/main/context';
import { broadFolderWarning, normalizeFolder } from '../src/main/folder';
import { Drafts } from '../src/main/drafts';
import { PromptBuilder } from '../src/main/promptBuilder';
import { NO_PROJECT, type PromptLanguage } from '../src/shared/types';
import { differences } from '../src/shared/differences';
import { analysis, errorFrom, fake, tempFolder } from './support';
import { CORRECTED, EDITED, generation, interpretation, request, answers } from './hero-dj';

afterEach(() => vi.unstubAllEnvs());

/** Project with its context ready and the request written. */
function prepareUpdate() {
  const folder = tempFolder();
  const dir = tempFolder();
  const context = saveAnalysis(folder, analysis);
  const drafts = new Drafts(dir);
  drafts.writeRequest(folder, request);
  const promptLanguage: { current: PromptLanguage } = { current: 'pt-BR' };
  return { folder, dir, context, drafts, t: new PromptBuilder(() => fake, () => DEFAULTS, drafts, '# Dictionary\nRoot cause', () => promptLanguage.current), promptLanguage };
}
function answerWith(output: unknown) {
  vi.stubEnv('FAKE_SCENARIO', 'ok');
  vi.stubEnv('FAKE_OUTPUT', JSON.stringify(output));
}
const call = (folder: string) => JSON.parse(fs.readFileSync(path.join(folder, 'call.json'), 'utf8'));
const didCall = (folder: string) => fs.existsSync(path.join(folder, 'call.json'));
const option = (folder: string, name: string) => { const { args } = call(folder); return args[args.indexOf(name) + 1]; };

describe('project facts', () => {
  const facts = [
    { text: 'The income comes from the payRound function.', file: 'src/income.lua:12' },
    { text: 'Came from outside.', file: '../outside.lua' },
    { text: 'Does not exist.', file: 'src/nothing.lua' },
    { text: 'The limit is 4 players.', file: 'src/income.lua' },
  ];
  const withFacts = async (extra = {}) => {
    const p = prepareUpdate();
    fs.mkdirSync(path.join(p.folder, 'src'));
    fs.writeFileSync(path.join(p.folder, 'src/income.lua'), '');
    answerWith({ ...interpretation, facts, ...extra });
    const r = await p.t.interpret(p.folder);
    p.drafts.submitAnswers(p.folder, answers);
    return { ...p, r };
  };

  it('what the first step saw reaches the second, with its file, and is a valid origin', async () => {
    const { folder, t, r } = await withFacts();
    expect(r.facts).toEqual([{ id: 'f1', text: facts[0]!.text, file: 'src/income.lua' }, { id: 'f2', text: facts[3]!.text, file: 'src/income.lua' }]);
    const part = { text: 'The income comes from payRound, in src/income.lua.', origins: ['f1'] };
    answerWith({ ...generation, parts: [...generation.parts, part] });
    expect((await t.generate(folder)).versions[0]!.prompt).toContain(part.text);
    expect(call(folder).input).toContain('<project_facts>\n[f1] The income comes from the payRound function. (src/income.lua)\n[f2] The limit is 4 players. (src/income.lua)\n</project_facts>');
    expect(call(folder).input).not.toMatch(/Came from outside|Does not exist/);
  });

  it('a discarded fact is not a valid origin', async () => {
    const { folder, t } = await withFacts();
    answerWith({ ...generation, parts: [{ text: 'x', origins: ['f3'] }] });
    expect((await errorFrom(() => t.generate(folder))).kind).toBe('no_origin');
  });

  it('stays out of the interpretation and comes back from the history', async () => {
    const { folder, dir, drafts, r } = await withFacts();
    expect(r.interpretation).not.toHaveProperty('facts');
    drafts.changeRequest(folder, false);
    const reopened = new Drafts(dir);
    expect(reopened.reopen(folder, r.id)).toMatchObject({ facts: r.facts, deliverables: ['code'] });
  });

  it.each([['code', 4], ['image', 3], ['video', 4], ['document', 4], ['other', 3]] as const)("the %s filter takes the first %i facts and the type's rule", async (kind, howMany) => {
    const many = Array.from({ length: 6 }, (_, n) => ({ text: `Fact ${n + 1}.`, file: 'src/income.lua' }));
    const { folder, t, r } = await withFacts({ facts: many, deliverable_types: [kind] });
    expect(r.deliverables).toEqual([kind]);
    expect(r.facts!.map((f) => f.text)).toEqual(many.slice(0, howMany).map((f) => f.text));
    answerWith(generation);
    await t.generate(folder);
    const { instructionsText } = call(folder);
    expect(instructionsText).toContain('TYPE OF DELIVERABLE\n');
    expect(instructionsText).not.toContain('{{');
    expect(instructionsText.includes('do not explain a project rule')).toBe(['image', 'video'].includes(kind));
    expect(instructionsText).toContain('If the answers changed what will be delivered');
  });

  it('the person picks image and video: it overrides the AI in both steps and goes back to automatic on a new request', async () => {
    const { folder, drafts, t } = prepareUpdate();
    fs.writeFileSync(path.join(folder, 'a.md'), '');
    drafts.chooseTypes(folder, ['image', 'video']);
    answerWith({ ...interpretation, deliverable_types: ['code'], facts: Array.from({ length: 6 }, (_, n) => ({ text: `F${n}`, file: 'a.md' })) });
    const r = await t.interpret(folder);
    expect(call(folder).input).toContain('<chosen_types>\nimage, video\n</chosen_types>');
    expect(r).toMatchObject({ deliverables: ['image', 'video'] });
    expect(r.facts).toHaveLength(6);
    expect((await errorFrom(() => drafts.chooseTypes(folder, ['code']))).kind).toBe('other');
    drafts.submitAnswers(folder, answers);
    answerWith(generation);
    await t.generate(folder);
    const { instructionsText } = call(folder);
    expect(instructionsText).toMatch(/- image: [\s\S]+- video: [\s\S]+separate what belongs[\s\S]+The person chose the type/);
    expect(instructionsText).not.toMatch(/- code:|If the answers changed what will/);
    expect(drafts.changeRequest(folder, true)).toMatchObject({ choice: ['image', 'video'], deliverables: undefined, facts: undefined });
    expect(drafts.changeRequest(folder, false).choice).toBeUndefined();
    expect(drafts.reopen(folder, r.id)).toMatchObject({ choice: ['image', 'video'], deliverables: ['image', 'video'] });
  });

  it('in automatic, the AI may name more than one type, without repeating, and nothing picked is not sent', async () => {
    const { folder, r } = await withFacts({ deliverable_types: ['video', 'code', 'video'] });
    expect(r.deliverables).toEqual(['video', 'code']);
    expect(call(folder).input).not.toContain('chosen_types');
  });

  it('an old request, without facts, still generates', async () => {
    const { folder, drafts, t } = await withFacts();
    drafts.write(folder, { facts: undefined, deliverables: undefined });
    answerWith(generation);
    expect((await t.generate(folder)).versions).toHaveLength(1);
    expect(call(folder).input).not.toContain('project_facts');
    expect(call(folder).instructionsText).not.toMatch(/TYPE OF DELIVERABLE|\{\{/);
  });
});

describe('flow', () => {
  it('interprets, waits for the answers and only then generates', async () => {
    const { folder, drafts, t } = prepareUpdate();
    answerWith(interpretation);
    await expect(t.interpret(folder)).resolves.toMatchObject({ interpretation, answers: {}, versions: [] });
    expect(call(folder).input).toContain(`<original_request>
${request}
</original_request>`);
    expect(option(folder, '--tools')).toBe('Read,Glob,Grep');
    expect(option(folder, '--json-schema')).not.toContain('parts');
    fs.rmSync(path.join(folder, 'call.json'));

    answerWith(generation);
    drafts.submitAnswers(folder, { ...answers, s2: { value: 'free', text: ' ' } });
    expect(await errorFrom(() => t.generate(folder))).toMatchObject({ kind: 'unanswered', message: expect.stringContaining('suggestion 2') });
    expect(didCall(folder)).toBe(false);

    drafts.submitAnswers(folder, answers);
    const { versions } = await t.generate(folder);
    expect(versions).toHaveLength(1);
    expect(versions[0]).toMatchObject({ title: generation.title, answers });
    expect(versions[0]!.prompt).toContain(EDITED);
    expect(versions[0]!.prompt).not.toContain('Benjamin');
    expect(call(folder).input).toContain(CORRECTED);
    expect(option(folder, '--tools')).toBe('Read');
    expect(call(folder).instructionsText).toMatch(/prompt engineer[\s\S]+# Dictionary[\s\S]+Root cause/);
  });

  it('generates in the chosen language, with the approved suggestions translated', async () => {
    const { folder, drafts, t, promptLanguage } = prepareUpdate();
    drafts.write(folder, { interpretation, answers });
    promptLanguage.current = 'en';
    const parts = [{ text: 'Create a hero that earns money.', origins: ['request'] }, { text: 'Test the income in co-op with four players.', origins: ['s2'] }];
    answerWith({ ...generation, parts });
    const { versions } = await t.generate(folder);
    expect(versions[0]).toMatchObject({ promptLanguage: 'en', title: generation.title, prompt: parts.map((p) => p.text).join('\n\n') });
    const { instructionsText, input } = call(folder);
    expect(instructionsText).toContain('The text of the parts is in English.');
    expect(instructionsText).toContain('Translate the approved text into English');
    expect(instructionsText).not.toContain('{{');
    expect(input).toContain(EDITED);

    // An approved suggestion that came without its translation doesn't vanish silently.
    answerWith({ ...generation, parts: parts.slice(0, 1) });
    expect(await errorFrom(() => t.generate(folder))).toMatchObject({ kind: 'no_origin', message: expect.stringContaining('left out a suggestion') });
    expect(drafts.read(folder).versions).toHaveLength(1);

    promptLanguage.current = 'pt-BR';
    answerWith(generation);
    expect((await t.generate(folder)).versions[1]).toMatchObject({ promptLanguage: 'pt-BR', prompt: expect.stringContaining(EDITED) });
    expect(call(folder).instructionsText).toContain('The app inserts the approved text.');
  });

  it('does not generate without an interpretation', async () => {
    const { folder, t } = prepareUpdate();
    expect((await errorFrom(() => t.generate(folder))).kind).toBe('unanswered');
    expect(didCall(folder)).toBe(false);
  });

  it('generates directly when there is nothing to decide', async () => {
    const { folder, t } = prepareUpdate();
    answerWith({ ...interpretation, questions: [], assumptions: [], suggestions: [] });
    await t.interpret(folder);
    answerWith({ ...generation, parts: [{ text: 'Create the hero.', origins: ['request'] }] });
    expect((await t.generate(folder)).versions[0]!.prompt).toBe('Create the hero.');
  });

  it('allows a single extra round', async () => {
    const { folder, drafts, t } = prepareUpdate();
    drafts.write(folder, { interpretation, answers });
    const new_question = { id: 'z', text: 'Does the frog have its own sound?', choices: ['Yes', 'No'], recommendedOption: 0, reason: 'm' };
    answerWith({ ...generation, parts: [], new_question });
    expect((await t.generate(folder)).extra?.id).toBe('x1');
    expect((await errorFrom(() => t.generate(folder))).kind).toBe('unanswered');

    drafts.submitAnswers(folder, { x1: { value: '0' } });
    expect((await errorFrom(() => t.generate(folder))).kind).toBe('invalid_answer');
    expect(option(folder, '--json-schema')).not.toContain('new_question');
    answerWith(generation);
    expect((await t.generate(folder)).versions).toHaveLength(1);
    expect(call(folder).input).toContain('[x1] Does the frog have its own sound?\nAnswer: Yes');
  });

  it('generating again keeps the previous version with the edit made by hand', async () => {
    const { folder, drafts, t } = prepareUpdate();
    drafts.write(folder, { interpretation, answers });
    answerWith(generation);
    await t.generate(folder);
    drafts.editPrompt(folder, 'my text');
    drafts.submitAnswers(folder, { s2: { value: 'no' } });
    answerWith({ ...generation, parts: generation.parts.slice(0, 2) });
    const { versions } = await t.generate(folder);
    expect(versions.map((v) => v.text)).toEqual(['my text', expect.not.stringContaining(EDITED)]);
  });

  it.each(['network', 'limitEvent', 'withoutOutput'])('the error %s keeps the answers, also on disk', async (scenario) => {
    const { folder, dir, drafts, t } = prepareUpdate();
    drafts.write(folder, { interpretation, answers });
    vi.stubEnv('FAKE_SCENARIO', scenario);
    await errorFrom(() => t.generate(folder));
    expect(new Drafts(dir).read(folder)).toMatchObject({ request, answers, versions: [] });
  });

  it('a part without an origin does not become a prompt', async () => {
    const { folder, drafts, t } = prepareUpdate();
    drafts.write(folder, { interpretation, answers });
    answerWith({ ...generation, parts: [...generation.parts, { text: 'Write tests.', origins: ['a3'] }] });
    expect((await errorFrom(() => t.generate(folder))).kind).toBe('no_origin');
    expect(drafts.read(folder).versions).toEqual([]);
  });

  it("uses the person's correction to the context", async () => {
    const { folder, context, t } = prepareUpdate();
    if (context.kind === 'saved') saveEdit(folder, 'the store only sells wholesale', context.context.markdown);
    answerWith(interpretation);
    await t.interpret(folder);
    expect(call(folder).input).toContain('<project_context>\nthe store only sells wholesale\n</project_context>');
  });

  it('blocks a duplicate send and cancels without losing answers', async () => {
    const { folder, drafts, t } = prepareUpdate();
    drafts.write(folder, { interpretation, answers });
    vi.stubEnv('FAKE_SCENARIO', 'stuck');
    const first = errorFrom(() => t.generate(folder));
    expect((await errorFrom(() => t.generate(folder))).kind).toBe('busy');
    expect((await errorFrom(() => t.requireIdle())).kind).toBe('busy');
    t.cancel();
    expect((await first).kind).toBe('canceled');
    expect(drafts.read(folder).answers).toEqual(answers);
    answerWith(generation);
    expect((await t.generate(folder)).versions).toHaveLength(1);
  });

  it('asks for a context before refining and for confirmation before analyzing a broad folder', async () => {
    const { t, drafts } = prepareUpdate();
    const withoutContext = tempFolder();
    drafts.writeRequest(withoutContext, 'hi');
    expect((await errorFrom(() => t.interpret(withoutContext))).kind).toBe('context');
    expect((await errorFrom(() => t.analyze(os.homedir(), false))).kind).toBe('folder');
  });

  it('analyzes with high effort', async () => {
    const { folder, t } = prepareUpdate();
    answerWith(analysis);
    await expect(t.analyze(folder, false)).resolves.toMatchObject({ kind: 'saved' });
    expect(option(folder, '--effort')).toBe('high');
  });
});

describe('Just Prompt, without a project', () => {
  const begin = async () => {
    const p = prepareUpdate();
    const dir = tempFolder();
    vi.stubEnv('FAKE_DIR', dir);
    p.drafts.writeRequest(NO_PROJECT, request);
    answerWith({ ...interpretation, relevant_files: ['package.json'], facts: [{ text: 'made-up', file: 'package.json' }] });
    return { ...p, dir, r: await p.t.interpret(NO_PROJECT) };
  };

  it("both steps run without context, without tools and in an empty folder, and nothing from the app's folder becomes a fact", async () => {
    const { dir, t, r, drafts } = await begin();
    expect(r.facts).toEqual([]);
    expect(r.interpretation!.relevant_files).toEqual([]);
    expect(call(dir).input).not.toContain('project_context');
    expect(call(dir).input).toContain(`<original_request>
${request}`);
    expect(call(dir).instructionsText).toMatch(/NO PROJECT[\s\S]+Return facts and relevant_files empty/);
    expect(option(dir, '--tools')).toBe('');
    drafts.submitAnswers(NO_PROJECT, answers);
    answerWith(generation);
    expect((await t.generate(NO_PROJECT)).versions).toHaveLength(1);
    expect(option(dir, '--tools')).toBe('');
    expect(call(dir).instructionsText).toMatch(/NO PROJECT[\s\S]+"context" is not a valid origin/);
    expect(call(dir).input).not.toMatch(/project_context|project_facts|relevant_files/);
  });

  it('an excerpt that claims to come from a project is refused', async () => {
    const { t, drafts } = await begin();
    drafts.submitAnswers(NO_PROJECT, answers);
    answerWith({ ...generation, parts: [{ text: 'Use the current database.', origins: ['context'] }] });
    expect((await errorFrom(() => t.generate(NO_PROJECT))).kind).toBe('no_origin');
  });

  it('keeps its own draft and history, and a regular project stays without the new rule', async () => {
    const { folder, dir, t, drafts } = await begin();
    drafts.changeRequest(NO_PROJECT, false);
    expect(drafts.history(NO_PROJECT).map((h) => h.request)).toEqual([request]);
    expect(drafts.history(folder)).toEqual([]);
    answerWith(interpretation);
    await t.interpret(folder);
    expect(call(dir).instructionsText).not.toContain('NO PROJECT');
    expect(option(dir, '--tools')).toBe('Read,Glob,Grep');
  });
});

describe('folder', () => {
  it('accepts quotes, spaces, accents and a trailing slash', () => {
    const folder = tempFolder();
    for (const shape of [folder, `  "${folder}"  `, `${folder}\\`, folder.replaceAll('\\', '/'), folder.toUpperCase()]) {
      expect(normalizeFolder(shape)).toBe(folder);
    }
  });

  it('refuses empty, relative, missing and file paths', async () => {
    const folder = tempFolder();
    fs.writeFileSync(path.join(folder, 'a.txt'), '');
    for (const shape of ['', '""', 'src', 'C:', path.join(folder, 'nothing'), path.join(folder, 'a.txt')]) {
      expect((await errorFrom(() => normalizeFolder(shape))).kind).toBe('folder');
    }
  });

  it('warns about broad folders and accepts regular projects', () => {
    const home = 'C:\\Users\\ana';
    const env = { SystemRoot: 'C:\\Windows', ProgramFiles: 'C:\\Program Files' };
    for (const p of ['C:\\', 'D:\\', 'C:\\Users', home, 'c:\\users\\ANA', `${home}\\Desktop`, `${home}\\Downloads`, 'C:\\Windows\\System32']) {
      expect(broadFolderWarning(p, home, env), p).toBeTruthy();
    }
    for (const p of [`${home}\\Desktop\\store`, 'D:\\store', 'C:\\Users\\anabela-app\\x']) expect(broadFolderWarning(p, home, env), p).toBeNull();
  });
});

it('the config accepts only valid values', () => {
  const file = path.join(tempFolder(), 'config.json');
  expect(readConfig(file)).toEqual(DEFAULTS);
  fs.writeFileSync(file, JSON.stringify({ promptEffort: 'low', promptMinutes: 10, analysisEffort: 'x', analysisMinutes: -1 }));
  expect(readConfig(file)).toEqual({ ...DEFAULTS, promptEffort: 'low', promptMinutes: 10 });
});

it('differences show removed and new lines', () => {
  expect(differences('a\nb\nc', 'a\nx\nc')).toEqual([
    { kind: 'same', text: 'a' }, { kind: 'removed', text: 'b' }, { kind: 'added', text: 'x' }, { kind: 'same', text: 'c' },
  ]);
});
