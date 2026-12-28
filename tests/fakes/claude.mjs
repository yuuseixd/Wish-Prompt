// Simulates Claude Code in tests. The scenario comes from the FAKE_SCENARIO variable.
// A fake.json in the project folder overrides the variables: { scenario, outputText, generation }.
// "generation" answers the second call when it comes right after the first.
// In the evaluation (evals/), "judge" answers with the score and "suggestions" adds a part for each approved suggestion.
// The formats copy real answers seen in version 2.1.357.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const args = process.argv.slice(2);
// FAKE_DIR moves these files out of the project folder, so they don't count as a change.
const dir = process.env.FAKE_DIR ?? '.';
const file = fs.existsSync(path.join(dir, 'fake.json')) ? JSON.parse(fs.readFileSync(path.join(dir, 'fake.json'), 'utf8')) : {};
const scenario = file.scenario ?? process.env.FAKE_SCENARIO ?? 'ok';
const withSuggestions = (g) => ({ ...g, parts: [...g.parts, ...[...input.matchAll(/^\[(s\d+)\] (.*)$/gm)].map(([, id, text]) => ({ text, origins: [id] }))] });
const withLanguage = (s) => (args.join(' ').includes('request_language') ? { request_language: 'pt-BR', deliverable_types: ['code'], facts: [], ...s } : s);
const output = () => withLanguage((args.join(' ').includes('"fidelity"') && file.judge) || (args.join(' ').includes('"parts"') && file.suggestions && withSuggestions(file.generation)) || (args.join(' ').includes('"parts"') && file.generation) || (file.output ?? JSON.parse(process.env.FAKE_OUTPUT)));
const emit = (e) => process.stdout.write(`${JSON.stringify(e)}\n`);

if (args[0] === '--version') {
  if (scenario !== 'mute') process.stdout.write(`${scenario === 'ancient' ? '2.1.200' : '2.1.357'} (Claude Code)\n`);
  process.exit(scenario === 'mute' ? 9 : 0);
}
// account.json keeps who signed in. The sign-in waits for the "browser" file, as the real one waits for the browser.
const account = path.join(dir, 'account.json');
if (args[0] === 'auth' && args[1] === 'login') {
  fs.writeFileSync(path.join(dir, 'login-call.json'), JSON.stringify({ args, pid: process.pid, env: Object.keys(process.env) }));
  // The real sign-in prints its link and code here. The app must not read or forward them.
  process.stdout.write('LOGIN-SECRET');
  const browser = path.join(dir, 'browser');
  while (!fs.existsSync(browser)) await new Promise((r) => setTimeout(r, 30));
  const answer = fs.readFileSync(browser, 'utf8');
  const didAccept = answer.startsWith('accepted');
  fs.rmSync(browser);
  if (didAccept) fs.writeFileSync(account, JSON.stringify(args.includes('--console') ? 'key' : answer === 'accepted-max' ? 'max' : 'ok'));
  process.exit(didAccept ? 0 : 1);
}
if (args[0] === 'auth' && args[1] === 'logout') {
  fs.writeFileSync(account, '"signedOut"');
  process.exit(0);
}
if (args[0] === 'auth') {
  const status = {
    key: { loggedIn: true, authMethod: 'api_key' },
    signedOut: { loggedIn: false, authMethod: 'none' },
    max: { loggedIn: true, authMethod: 'claude.ai', subscriptionType: 'max' },
    ok: { loggedIn: true, authMethod: 'claude.ai', subscriptionType: 'pro', email: 'do-not-read@example.com' },
  }[fs.existsSync(account) ? JSON.parse(fs.readFileSync(account, 'utf8')) : scenario];
  process.stdout.write(status ? JSON.stringify(status) : 'text that is not JSON');
  process.exit(status?.loggedIn ? 0 : 1);
}

let input = '';
for await (const part of process.stdin.setEncoding('utf8')) input += part;
const instructions = args[args.indexOf('--append-system-prompt-file') + 1];
fs.writeFileSync(path.join(dir, 'call.json'), JSON.stringify({ args, input, instructions, instructionsText: fs.readFileSync(instructions, 'utf8'), env: Object.keys(process.env) }));

const init = (extra) => emit({ type: 'system', subtype: 'init', model: 'claude-opus-5-6', apiKeySource: 'none', ...extra });
const error = (category, status, result) => {
  emit({ type: 'assistant', message: { model: '<synthetic>' }, error: category });
  emit({ type: 'result', subtype: 'success', is_error: true, api_error_status: status, result });
  process.exitCode = 1;
};
const wasSuccessful = (structured_output, model = 'claude-opus-5-6') => {
  emit({ type: 'assistant', message: { model } });
  emit({ type: 'result', subtype: 'success', is_error: false, api_error_status: null, result: '', structured_output });
};
const retry = (extra) => {
  for (const attempt of [1, 2, 3, 4]) emit({ type: 'system', subtype: 'api_retry', attempt, max_retries: 10, ...extra });
  setInterval(() => {}, 1000);
};

const scenarios = {
  ok: () => { init(); wasSuccessful(output()); },
  broken: () => {
    init();
    // Delivers the last line in pieces, cutting in the middle of an accented letter.
    const line = Buffer.from(`${JSON.stringify({ type: 'result', is_error: false, structured_output: output() })}\n`);
    const cutAt = line.indexOf(0xc3) + 1;
    process.stdout.write(line.subarray(0, cutAt));
    setTimeout(() => process.stdout.write(line.subarray(cutAt)), 100);
  },
  withoutOutput: () => { init(); emit({ type: 'result', subtype: 'success', is_error: false, result: "I can't" }); },
  key: () => { init({ apiKeySource: 'apiKeyHelper' }); setInterval(() => {}, 1000); },
  keyOk: () => { init({ apiKeySource: '/login managed key' }); wasSuccessful(output()); },
  sonnet: () => { init({ model: 'claude-sonnet-5-6[1m]' }); wasSuccessful(output(), 'claude-sonnet-5-6'); },
  // Announces the model it was asked for, as the real one does with an alias or a full name.
  asked: () => {
    const asked = args[args.indexOf('--model') + 1];
    const model = { opus: 'claude-opus-5-6', sonnet: 'claude-sonnet-5-6', haiku: 'claude-haiku-5-5', fable: 'claude-fable-5-2', default: 'claude-opus-5-6' }[asked.replace(/\[.*$/, '')] ?? asked;
    init({ model });
    wasSuccessful(output(), process.env.FAKE_ANSWERED_BY || model.replace(/\[.*$/, ''));
  },
  refusedOption: () => { process.stderr.write("error: unknown option '--restricted'\n"); process.exitCode = 1; },
  serverError: () => { init(); error('server_error', 500, 'API Error: 500 Internal server error'); },
  closed: () => { process.exitCode = 7; },
  old: () => { init(); error('unknown', 400, 'Claude Code does not support this model. Run claude update.'); },
  otherModel: () => { init(); emit({ type: 'assistant', message: { model: 'claude-sonnet-5-6' } }); setInterval(() => {}, 1000); },
  signedOut: () => { init(); error('authentication_failed', null, 'Not logged in · Please run /login'); },
  model: () => { init(); error('model_not_found', 404, "There's an issue with the selected model (x)."); },
  overload: () => { init(); error('overloaded', 529, 'API Error: Repeated 529 Overloaded errors.'); },
  limitEvent: () => {
    init();
    emit({ type: 'rate_limit_event', rate_limit_info: { status: 'rejected', resetsAt: 1798244400 } });
    error('rate_limit', 429, "You've hit your session limit · resets 3:45pm");
  },
  limitText: () => { init(); error('rate_limit', 429, "You've hit your weekly limit · resets Mon 12:00am"); },
  limitWithoutTime: () => { init(); error('rate_limit', 429, "You've hit your session limit"); },
  network: () => { init(); retry({ error_status: null, error: 'unknown' }); },
  invalidKey: () => { init(); retry({ error_status: 401, error: 'authentication_failed' }); },
  dropped: () => { process.stderr.write('internal failure'); process.exitCode = 3; },
  stuck: () => {
    init();
    const grandchild = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'inherit' });
    fs.writeFileSync('pids.json', JSON.stringify([process.pid, grandchild.pid]));
    setInterval(() => {}, 1000);
  },
};
scenarios[scenario]();
