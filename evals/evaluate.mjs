// Prompt quality evaluation: interprets, decides, generates and scores 11 fixed requests with the same functions the app uses.
// Usage: npm run evaluate                      (only explains, spends nothing)
//        npm run evaluate -- --run             (33 or more calls to Claude: uses your subscription limit)
//        npm run evaluate -- --run --case coupon,dictation --language pt-BR
//        npm run evaluate -- --simulate        (checks this script itself with a simulated Claude Code)
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { createServer } from 'vite';

const HERE = import.meta.dirname;
const { values: o } = parseArgs({ options: { run: { type: 'boolean' }, simulate: { type: 'boolean' }, case: { type: 'string' }, language: { type: 'string', default: 'en' } } });
const read = (name) => fs.readFileSync(path.join(HERE, name), 'utf8');
const testCases = JSON.parse(read('cases.json')).filter((c) => !o.case || o.case.split(',').includes(c.id));
if (!testCases.length || (o.case && testCases.length !== o.case.split(',').length)) throw new Error(`There is no case "${o.case}" in evals/cases.json.`);
if (!o.run && !o.simulate) {
  console.log(`This evaluation makes about ${testCases.length * 3} calls to Claude and uses your subscription limit.
To run it: npm run evaluate -- --run`);
  process.exit();
}

const CRITERIA = ['fidelity', 'specificity', 'proportion', 'verifiability', 'clarity'];
const score = { type: 'object', additionalProperties: false, required: ['score', 'reason'], properties: { score: { type: 'integer', enum: [1, 2, 3, 4, 5] }, reason: { type: 'string' } } };
const judgeSchema = { type: 'object', additionalProperties: false, required: [...CRITERIA, 'problem'], properties: { ...Object.fromEntries(CRITERIA.map((c) => [c, score])), problem: { type: ['string', 'null'] } } };

const vite = await createServer({ root: path.join(HERE, '..'), configFile: false, logLevel: 'error', appType: 'custom', server: { middlewareMode: true, ws: false, watch: null } });
const [{ runClaude, locateClaude }, { DEFAULTS }, { loadContext, saveAnalysis }, { generationInput }, { Drafts }, { PromptBuilder }, { itemsOf }, { isPromptLanguage }, { claudeModel }] = await Promise.all(
  ['main/claude', 'main/config', 'main/context', 'main/prompt', 'main/drafts', 'main/promptBuilder', 'shared/confirmation', 'shared/types', 'main/model'].map((m) => vite.ssrLoadModule(`/src/${m}.ts`)),
);
if (!isPromptLanguage(o.language)) throw new Error(`Unknown language: ${o.language}`);

const base = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'evaluation-')));
const project = path.join(base, 'project');
fs.cpSync(path.join(HERE, 'project'), project, { recursive: true });
saveAnalysis(project, JSON.parse(read('analysis.json')), null);
const context = loadContext(project).markdown;
const dictionary = fs.readFileSync(path.join(HERE, '../resources/dictionary.md'), 'utf8');
if (o.simulate) {
  process.env.FAKE_DIR = base;
  fs.writeFileSync(path.join(base, 'fake.json'), read('simulation.json'));
}
const exe = o.simulate ? { command: process.execPath, before: [path.join(HERE, '../tests/fakes/claude.mjs')] } : { ...locateClaude(), model: claudeModel() };

/** Decides like someone who accepts the recommendation. Cases with "refuse" check that what was refused stays out. */
function decide(r, testCase) {
  return Object.fromEntries(itemsOf(r).filter((i) => !r.answers[i.id]).map(({ id, kind }) => {
    if (kind === 'question') return [id, { value: String(Math.max(0, [...r.interpretation.questions, r.extra].find((p) => p?.id === id).recommendedOption)) }];
    return [id, { value: kind === 'suggestion' && testCase.suggestions === 'refuse' ? 'no' : 'yes' }];
  }));
}

async function evaluate(testCase) {
  const startedAt = Date.now();
  const drafts = new Drafts(path.join(base, testCase.id));
  const promptBuilder = new PromptBuilder(() => exe, () => DEFAULTS, drafts, dictionary, () => o.language);
  drafts.writeRequest(project, testCase.request);
  let r = await promptBuilder.interpret(project);
  for (let turn = 0; turn < 2 && !r.versions.length; turn++) {
    drafts.submitAnswers(project, decide(r, testCase));
    r = await promptBuilder.generate(project);
  }
  const { prompt } = r.versions.at(-1);
  const sources = generationInput(context, r);
  const scores = await runClaude({
    exe, folder: project, instructions: read('judge.md'), input: `${sources}
<evaluated_prompt>
${prompt}
</evaluated_prompt>
`, schema: judgeSchema,
    effort: DEFAULTS.promptEffort, allowedTools: 'Read,Glob,Grep', minutes: DEFAULTS.promptMinutes, signal: new AbortController().signal,
  });
  const average = CRITERIA.reduce((s, c) => s + scores[c].score, 0) / CRITERIA.length;
  return { ...testCase, prompt, scores, average, sources: sources.slice(sources.indexOf('<original_request>')), seconds: Math.round((Date.now() - startedAt) / 1000) };
}

const queue = [...testCases];
const done = [];
const failures = [];
const work = async () => {
  for (let testCase; (testCase = queue.shift()); ) {
    try {
      const result = await evaluate(testCase);
      done.push(result);
      console.log(`${result.average.toFixed(1)}  ${testCase.id} (${result.seconds} s)`);
    } catch (e) {
      const { kind, message } = e.error ?? { kind: 'other', message: e.message };
      failures.push({ id: testCase.id, message });
      console.log(`ERROR ${testCase.id}: ${message}`);
      // Without limit, sign-in or internet, the other cases would fail too.
      if (['limit', 'signed_out', 'api_key', 'not_installed', 'outdated', 'model', 'network'].includes(kind)) queue.length = 0;
    }
  }
};
await Promise.all([work(), work()]);
await vite.close();
fs.rmSync(base, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });

if (done.length) {
  // The weakest score comes first.
  done.sort((a, b) => a.average - b.average);
  const overall = done.reduce((s, f) => s + f.average, 0) / done.length;
  const worstFidelity = Math.min(...done.map((f) => f.scores.fidelity.score));
  const complete = done.length === testCases.length;
  const met = complete && overall >= 4 && worstFidelity >= 3;
  const lines = [
    `# Prompt evaluation${o.simulate ? ' (simulated)' : ''}`, '',
    `Prompt in ${o.language}. Average ${overall.toFixed(2)}, worst fidelity ${worstFidelity}, ${done.length} of ${testCases.length} cases. Target (average 4, fidelity 3 or higher): ${met ? 'met' : 'not met'}.`,
    'Claude itself gives the scores, so use them to compare versions and find the weak spot, not as final proof.', '',
    `| Case | Average | ${CRITERIA.join(' | ')} | What is most worth fixing |`, `| --- | --- |${' --- |'.repeat(CRITERIA.length + 1)}`,
    ...done.map((f) => `| ${f.id} | ${f.average.toFixed(1)} | ${CRITERIA.map((c) => f.scores[c].score).join(' | ')} | ${(f.scores.problem ?? '').replace(/[|\n]/g, ' ')} |`),
    ...failures.map((f) => `
Not evaluated: ${f.id}. ${f.message}`),
    ...done.flatMap((f) => ['', `## ${f.id} (${f.kind})`, '', ...CRITERIA.map((c) => `- ${c} ${f.scores[c].score}: ${f.scores[c].reason}`), '', '```text', f.sources.trim(), '```', '', 'Generated prompt:', '', '```text', f.prompt, '```']),
  ];
  const file = path.join(o.simulate ? os.tmpdir() : path.join(HERE, 'results'), `evaluation-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')}.md`);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${lines.join('\n')}\n`);
  console.log(`
Average ${overall.toFixed(2)}, worst fidelity ${worstFidelity}. Target ${met ? 'met' : 'not met'}.
Details: ${file}`);
}
process.exitCode = failures.length ? 1 : 0;
