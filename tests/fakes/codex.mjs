// Simulates Codex in tests. The scenario comes from FAKE_SCENARIO or fake.json, as in claude.mjs.
// The formats copy real answers seen in version 0.180.0.
import fs from 'node:fs';
import path from 'node:path';

const args = process.argv.slice(2);
const dir = process.env.FAKE_DIR ?? '.';
const read = (name) => (fs.existsSync(path.join(dir, name)) ? JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8')) : null);
const file = read('fake.json') ?? {};
const scenario = file.scenario ?? process.env.FAKE_SCENARIO ?? 'ok';
const account = path.join(dir, 'chatgpt-account.json');
const emit = (e) => process.stdout.write(`${JSON.stringify(e)}\n`);
const value = (key) => {
  const match = args.find((a, i) => args[i - 1] === '-c' && a.startsWith(`${key}=`));
  return match && JSON.parse(match.slice(key.length + 1));
};

if (args[0] === 'login' && args[1] !== 'status') {
  fs.writeFileSync(path.join(dir, 'chatgpt-login.json'), JSON.stringify({ args, pid: process.pid, env: process.env }));
  process.stderr.write('LOGIN-SECRET');
  const browser = path.join(dir, 'browser');
  while (!fs.existsSync(browser)) await new Promise((r) => setTimeout(r, 30));
  const didAccept = fs.readFileSync(browser, 'utf8').startsWith('accepted');
  fs.rmSync(browser);
  if (didAccept) fs.writeFileSync(account, '"ok"');
  process.exit(didAccept ? 0 : 1);
}
if (args[0] === 'logout') {
  fs.writeFileSync(account, '"signedOut"');
  process.exit(0);
}
if (args[0] === 'login') {
  // The real Codex answers through the error output.
  const state = { ok: 'Logged in using ChatGPT', key: 'API key configured - sk-***', unreadable: 'panic' }[read('chatgpt-account.json') ?? scenario] ?? 'Not logged in';
  process.stderr.write(`WARNING: some warning
${state}\n`);
  process.exit(state.startsWith('Logged') ? 0 : 1);
}
if (args[0] === '--version') {
  if (scenario !== 'mute') process.stdout.write(`codex-cli ${scenario === 'old' ? '0.178.0' : '0.180.0'}\n`);
  process.exit(0);
}
const levels = { default_reasoning_level: 'low', supported_reasoning_levels: [{ effort: 'low' }, { effort: 'medium' }, { effort: 'high' }] };
const model = (slug, priority, extra) => ({ slug, display_name: slug.toUpperCase(), visibility: 'list', priority, shell_type: 'unified_exec', apply_patch_tool_type: 'freeform', tool_mode: 'code_mode_only', experimental_supported_tools: ['clock'], ...levels, ...extra });
if (args[0] === 'debug') {
  process.stdout.write(JSON.stringify({ models: [model('gpt-6.2-sol', 2, { supported_reasoning_levels: [{ effort: 'low' }] }), model('hidden-model', 0, { visibility: 'hide' }), model('gpt-6.3-astra', 1, scenario === 'withoutFields' && { shell_type: undefined })] }));
  process.exit(0);
}

/** Voice channel, with the events seen in version 0.180.0. The script comes from chatgpt-dictation.json. */
if (args[0] === 'app-server') {
  const steps = () => read('chatgpt-dictation.json') ?? {};
  const requests = [];
  const noted = path.join(dir, 'chatgpt-dictation-call.json');
  const noteFile = () => {
    // Swaps it all at once: the test reads while the simulator writes.
    fs.writeFileSync(`${noted}.new`, JSON.stringify({ pid: process.pid, args, env: process.env, inFolder: fs.readdirSync('.'), requests }));
    for (let i = 0; i < 20; i++) try { return fs.renameSync(`${noted}.new`, noted); } catch { /* opened by whoever is reading */ }
  };
  const notify = (method, params) => emit({ method, params: { threadId: 't1', ...params } });
  const pause = (ms) => new Promise((r) => setTimeout(r, ms));
  const speak = async () => {
    const { words = [], after = [], task = true, toolCall, drops, approve } = steps();
    for (const delta of words) { await pause(40); notify('thread/realtime/transcript/delta', { role: 'user', delta }); }
    if (drops) process.exit(3);
    if (approve) emit({ id: 99, method: 'item/commandExecution/requestApproval', params: { threadId: 't1', command: 'type .env' } });
    if (task) notify('turn/started', { turn: { id: 'task' } });
    if (toolCall) notify('item/started', { item: { type: 'commandExecution' } });
    notify('thread/realtime/transcript/delta', { role: 'assistant', delta: 'Sure, let me check.' });
    await pause(60);
    for (const delta of after) { await pause(40); notify('thread/realtime/transcript/delta', { role: 'user', delta }); }
  };
  let rest = '';
  for await (const part of process.stdin.setEncoding('utf8')) {
    const lines = (rest + part).split('\n');
    rest = lines.pop();
    for (const m of lines.map((l) => JSON.parse(l))) {
      requests.push(m);
      noteFile();
      const { method, id } = m;
      if (method === 'thread/start') emit({ id, result: { thread: { id: 't1' } } });
      else if (method === 'turn/interrupt' && steps().doesNotInterrupt) emit({ id, error: { message: 'no active turn' } });
      else if (method === 'thread/realtime/start') {
        emit({ id, result: {} });
        const { error, onScreen } = steps();
        if (error) { notify('thread/realtime/error', { message: error }); continue; }
        // In the screen test, the page itself answers the call.
        const answer = path.join(dir, 'answer.sdp');
        if (onScreen) fs.writeFileSync(path.join(dir, 'offer.sdp'), m.params.transport.sdp);
        while (onScreen && !fs.existsSync(answer)) await pause(20);
        notify('thread/realtime/sdp', { sdp: onScreen ? fs.readFileSync(answer, 'utf8') : 'ANSWER' });
        void pause(onScreen ? 800 : 0).then(speak);
      } else if (method === 'thread/realtime/stop') { emit({ id, result: {} }); notify('thread/realtime/closed', { reason: 'requested' }); }
      else if (id !== undefined && method) emit({ id, result: {} });
    }
  }
  process.exit(0);
}

let input = '';
for await (const part of process.stdin.setEncoding('utf8')) input += part;
const opened = (key) => fs.readFileSync(value(key), 'utf8');
const outputSchema = JSON.parse(fs.readFileSync(args[args.indexOf('--output-schema') + 1], 'utf8'));

/** Talks to the app's reader the way Codex does. */
const reader = async (method, params) => {
  const r = await fetch(value('mcp_servers.reader.url'), { method: 'POST', headers: { authorization: `Bearer ${process.env[value('mcp_servers.reader.bearer_token_env_var')]}`, 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) });
  return (await r.json()).result;
};
// Without a project, the app offers no reader.
const hasReader = args.some((a) => a.startsWith('mcp_servers.'));
const allowedTools = hasReader ? (await reader('tools/list')).tools.map((f) => f.name) : [];
const readings = {};
for (const filePath of hasReader ? (file.readInCodex ?? ['readme.txt', '.env']) : []) readings[filePath] = (await reader('tools/call', { name: 'read', arguments: { filePath } })).content[0].text;
fs.writeFileSync(path.join(dir, 'codex-call.json'), JSON.stringify({ args, input, folder: process.cwd(), inFolder: fs.readdirSync('.'), instructions: opened('model_instructions_file'), catalog: JSON.parse(opened('model_catalog_json')), outputSchema, allowedTools, readings, env: process.env }));

const output = () => {
  const requested = (outputSchema.properties.parts && file.generation) || (file.output ?? JSON.parse(process.env.FAKE_OUTPUT));
  // Every field is required in OpenAI's format.
  return { ...(outputSchema.properties.request_language && { request_language: 'pt-BR', deliverable_types: ['code'], facts: [] }), ...(outputSchema.properties.new_question && { new_question: null }), ...requested };
};
const item = (data) => emit({ type: 'item.completed', item: { id: 'item_0', ...data } });
const failWith = (message) => {
  emit({ type: 'error', message });
  emit({ type: 'turn.failed', error: { message } });
  process.exitCode = 1;
};
emit({ type: 'thread.started', thread_id: 'x' });
emit({ type: 'turn.started' });
const scenarios = {
  ok: () => {
    item({ type: 'tool_call', tool: 'exec' });
    item({ type: 'mcp_tool_call', server: 'reader', tool: 'read' });
    item({ type: 'agent_message', text: JSON.stringify(output()) });
    emit({ type: 'turn.completed', usage: {} });
  },
  withoutFormat: () => { item({ type: 'agent_message', text: "I can't" }); emit({ type: 'turn.completed', usage: {} }); },
  terminal: () => { emit({ type: 'item.started', item: { id: 'x', type: 'command_execution', command: 'type .env' } }); setInterval(() => {}, 1000); },
  edit: () => { emit({ type: 'item.started', item: { id: 'x', type: 'file_change' } }); setInterval(() => {}, 1000); },
  lists: () => { for (const tool of ['list_mcp_resources', 'list_mcp_resource_templates']) item({ type: 'mcp_tool_call', server: 'codex', tool }); scenarios.ok(); },
  readsSource: () => { item({ type: 'mcp_tool_call', server: 'codex', tool: 'read_mcp_resource' }); setInterval(() => {}, 1000); },
  listsElsewhere: () => { item({ type: 'mcp_tool_call', server: 'other', tool: 'list_mcp_resources' }); setInterval(() => {}, 1000); },
  otherTool: () => { item({ type: 'tool_call', tool: 'made_up' }); setInterval(() => {}, 1000); },
  limit: () => failWith("You've hit your usage limit. Upgrade to Pro (https://chatgpt.com/explore/pro) or try again at 3:45 PM."),
  limitWithoutTime: () => failWith('exceeded retry limit, last status: 429 Too Many Requests'),
  withoutLogin: () => failWith('Your access token could not be refreshed. Please log out and sign in again.'),
  model: () => failWith('Selected model is at capacity. Please try a different model.'),
  network: () => { emit({ type: 'error', message: 'Reconnecting... 1/5' }); failWith('stream disconnected before completion: error sending request for url'); },
  formatRejected: () => failWith('{"type":"error","error":{"message":"Invalid schema for response_format"},"status":400}'),
  dropped: () => { process.stderr.write('internal failure'); process.exitCode = 3; },
  stuck: () => setInterval(() => {}, 1000),
};
scenarios[scenario]();
