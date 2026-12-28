// ChatGPT screen test, with a simulated Codex. Doesn't open the browser or touch a real account.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { open, analysis, call, passes, sleep, chooseModels, pickInSidebar, pickedInSidebar, runScreen, overflowWidth, folder, preferences, simulator, simulate } from './support.mjs';

const claudeAccount = (who) => fs.writeFileSync(path.join(simulator, 'account.json'), JSON.stringify(who));
const chatgptAccount = (who) => fs.writeFileSync(path.join(simulator, 'chatgpt-account.json'), JSON.stringify(who));
const browser = (answer) => fs.writeFileSync(path.join(simulator, 'browser'), answer);
const fromCodex = path.join(simulator, 'codex-call.json');
const interpretation = {
  understanding: 'you want one click to save only once.',
  questions: [{ id: 'q', text: 'Where does it happen?', choices: ['On the profile screen', 'On every form'], recommendedOption: 1, reason: 'the button is shared.' }],
  assumptions: [], suggestions: [{ id: 'q', prompt_text: 'Explain the cause before fixing it.', reason: 'the defect is intermittent.', recommended: true, risk: null }], notices: [], relevant_files: [],
};
const generation = { destination: 'agent', title: 'Save only once', parts: [{ text: 'Fix the button that saves twice.', origins: ['request'] }, { text: 'Explain the cause first.', origins: ['s1'] }], terms_used: [], suggested_effort: 'medium', images: [] };

const died = async (pid) => {
  for (const end = Date.now() + 8000; Date.now() < end; await sleep(50)) try { process.kill(pid, 0); } catch { return true; }
  return false;
};

/** The page plays both sides of the call: the app offers, and this answers. Only Chromium's fake microphone goes in. */
async function dictation(a, shots) {
  const offer = path.join(simulator, 'offer.sdp');
  const noted = () => JSON.parse(fs.readFileSync(path.join(simulator, 'chatgpt-dictation-call.json'), 'utf8'));
  fs.writeFileSync(path.join(simulator, 'chatgpt-dictation.json'), JSON.stringify({ onScreen: true, words: [' Delete', ' the', ' old ones', ' .'], after: [' And', ' leave it', ' blue'] }));
  await a.js(() => {
    const open = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    navigator.mediaDevices.getUserMedia = async (p) => (window.testStream = await open(p));
  });
  const microphone = () => a.js(() => window.testStream.getTracks().map((t) => t.readyState).join());
  const serve = async () => {
    for (const end = Date.now() + 10_000; !fs.existsSync(offer) && Date.now() < end; ) await sleep(30);
    const answer = await a.js(async (sdp) => {
      const pc = (window.otherSide = new RTCPeerConnection());
      window.heard = 0;
      pc.ontrack = ({ streams: [flow] }) => {
        const context = new AudioContext();
        const meter = context.createAnalyser();
        const sound = new Audio();
        sound.muted = true;
        sound.srcObject = flow;
        context.createMediaStreamSource(flow).connect(meter);
        const wave = new Float32Array(meter.fftSize);
        setInterval(() => { meter.getFloatTimeDomainData(wave); window.heard = Math.max(window.heard, ...wave); }, 50);
      };
      await pc.setRemoteDescription({ type: 'offer', sdp });
      await pc.setLocalDescription(await pc.createAnswer());
      await new Promise((r) => { if (pc.iceGatheringState === 'complete') r(); else { pc.onicegatheringstatechange = () => pc.iceGatheringState === 'complete' && r(); setTimeout(r, 1000); } });
      return pc.localDescription.sdp;
    }, fs.readFileSync(offer, 'utf8'));
    fs.rmSync(offer);
    fs.writeFileSync(path.join(simulator, 'answer.sdp'), answer);
  };
  await a.type('textarea', 'before');
  await a.click('Speak');
  await a.contains('The audio goes to OpenAI');
  assert.ok(!(await a.text()).includes('Anthropic'));
  await shots('gpt-voice-choice');
  await a.click('Use ChatGPT dictation');
  await a.contains('ChatGPT dictation ready');
  assert.ok(!(await a.text()).includes('Claude dictation'));
  assert.equal(fs.existsSync(path.join(simulator, 'dictation-call.json')), false, 'Claude dictation must not open');
  assert.deepEqual(await a.js(() => [...document.querySelectorAll('[name=speech-language] option')].map((o) => o.text)), ['Automatic', 'Turn off dictation']);
  await shots('gpt-voice-ready');
  await a.click('Speak');
  await serve();
  await a.contains('Listening with ChatGPT dictation');
  await a.until((v) => document.querySelector('textarea').value === v, 'before Delete the old ones. And leave it blue');
  assert.equal(await microphone(), 'live');
  await a.until(() => window.heard > 0.01);
  await a.snapshot('gpt-listening');
  await a.click('Stop');
  await sleep(100);
  assert.equal(await microphone(), 'ended', 'the microphone turns off on the click, before the text is finished');
  await a.contains('Speak');
  await a.until((v) => { const c = document.querySelector('textarea'); return !c.readOnly && c.value === v; }, 'before Delete the old ones. And leave it blue');
  assert.equal(await a.js(() => document.querySelectorAll('audio').length), 0);
  fs.rmSync(path.join(simulator, 'answer.sdp'));
  passes("ChatGPT dictation: live words, goes on after the pause, discards the model's reply and releases the microphone");

  await a.click('Speak');
  await a.contains('Turning on the microphone');
  await a.click('Cancel');
  await a.contains('ChatGPT dictation ready');
  await a.until(() => window.testStream.getTracks().every((t) => t.readyState === 'ended'));
  fs.rmSync(offer, { force: true });
  passes('canceling while it turns on releases the microphone');

  if (!process.env.TEST_CODEX) {
    // The service refuses on opening: the screen says why and lets go of the microphone.
    fs.writeFileSync(path.join(simulator, 'chatgpt-dictation.json'), JSON.stringify({ error: 'You have reached your limit' }));
    await a.click('Speak');
    await a.contains('Codex replied: You have reached your limit');
    await a.until(() => window.testStream.getTracks().every((t) => t.readyState === 'ended'));
    await shots('gpt-voice-refused');
  }
  if (process.env.TEST_CODEX) {
    const requests = fs.readFileSync(path.join(simulator, 'server.txt'), 'utf8');
    assert.ok(requests.includes('POST /v1/live') && !requests.includes('/responses'), requests);
    return passes('real Codex: the task the model asks for is interrupted before any request goes out');
  }
  const { pid } = noted();
  fs.writeFileSync(path.join(simulator, 'dictation.json'), JSON.stringify({ speech: 'hi' }));
  await a.js(pickInSidebar, 'claude', 'ai');
  await a.withAi('claude');
  await a.contains('Claude dictation ready');
  assert.ok(await died(pid));
  await a.js(pickInSidebar, 'chatgpt', 'ai');
  await a.withAi('chatgpt');
  await a.contains('ChatGPT dictation ready');
  assert.ok(await died(JSON.parse(fs.readFileSync(path.join(simulator, 'dictation-call.json'), 'utf8')).pid));
  passes('dictation switches along with the AI, and only one stays open');
}

/** Sidebar: switching AI, each one's account, and the language list, which floats without moving the rest. */
async function selectors(a, shots) {
  await a.contains('Connected');
  const field = 'nav button[aria-expanded]';
  const measure = () => a.js((c) => {
    const r = (e) => e.getBoundingClientRect().toJSON();
    const n = document.querySelector('nav');
    const list = document.querySelector('[popover]');
    return { field: r(document.querySelector(c)), list: r(list), scrolls: list.scrollHeight > list.clientHeight, height: n.scrollHeight, top: n.scrollTop, rest: [...n.querySelectorAll('button')].filter((b) => !list.contains(b)).map((b) => r(b).top) };
  }, field);
  await shots('sidebar');
  for (const [width, height] of [[1240, 900], [720, 560], [1240, 560]]) {
    await a.screen(width, 'light', height);
    const before = await measure();
    await a.js((c) => { const b = document.querySelector(c); b.focus(); b.click(); }, field);
    await a.until((c) => document.querySelector(c).ariaExpanded === 'true', field);
    const after = await measure();
    assert.deepEqual([after.height, after.top, after.rest], [before.height, before.top, before.rest], 'opening the list neither pushes nor scrolls the sidebar');
    assert.ok(after.list.top >= after.field.bottom && after.list.bottom <= height, `the list opens fully downward: ${JSON.stringify([after.field, after.list, height])}`);
    assert.equal(after.list.width, after.field.width);
    assert.equal(after.scrolls, false);
    await a.snapshot(`language-open-${width}x${height}`);
    await a.mouse(width - 60, height - 40);
    await a.until((c) => document.querySelector(c).ariaExpanded === 'false', field);
  }
  const end = await a.js(() => { const n = document.querySelector('nav'); n.scrollTo(0, n.scrollHeight); return innerHeight - [...n.querySelectorAll('button')].at(-1).getBoundingClientRect().bottom; });
  assert.ok(end >= 0, 'in a short window, the end of the sidebar is still reachable');
  await a.screen(1240, 'dark');
  await a.js((c) => { const b = document.querySelector(c); b.focus(); b.click(); }, field);
  await a.until(() => document.querySelector('nav input[name=promptLanguage]').checkVisibility());
  await a.snapshot('language-open-dark');
  // The chosen one stands out without relying only on text color.
  assert.ok(await a.js(() => { const ball = (v) => getComputedStyle(document.querySelector(`nav input[value=${v}] + span`)).boxShadow; return ball('chatgpt') !== ball('claude'); }));
  await a.screen(1240, 'light');
  await a.js(() => document.querySelector('nav input[name=promptLanguage]:checked').focus());
  await a.pressKey('ArrowDown', 40);
  await a.until(pickedInSidebar, 'pt-BR');
  assert.equal(await a.js((c) => document.querySelector(c).ariaExpanded, field), 'true', 'with the arrow keys, the list stays open');
  await a.pressKey('ArrowUp', 38);
  await a.until(pickedInSidebar, 'en');
  await a.pressKey('Escape', 27);
  await a.until(() => document.activeElement === document.querySelector('nav button[aria-expanded=false]'));
  await a.js((c) => { const b = document.querySelector(c); b.focus(); b.click(); }, field);
  await a.until((c) => document.querySelector(c).ariaExpanded === 'true', field);
  const click = await a.js(() => { const c = document.querySelector('nav input[value=fr]').getBoundingClientRect(); return { x: c.x + 30, y: c.y + 20 }; });
  await a.mouse(click.x, click.y);
  await a.until(pickedInSidebar, 'fr');
  await a.until(() => document.querySelector('nav button[aria-expanded=false]'));
  await a.js(pickInSidebar, 'en');
  await a.click('Claude account');
  await a.contains('Signed in with the Max plan.');
  await a.click('Close');
  await a.withAi('claude');
  await a.js(pickInSidebar, 'chatgpt', 'ai');
  await a.withAi('chatgpt');
  await a.until(() => document.querySelector('nav').innerText.split('Connected').length === 3);
  await a.click('ChatGPT account');
  await a.click('Sign out');
  await a.click('Sign out');
  await a.contains('Not connected');
  chatgptAccount('ok');
  await a.click('Check again');
  await a.contains('Connected');
  passes('sidebar: the language list floats downward without moving the rest, with keyboard and mouse, and each AI shows its account');
}

async function run() {
  fs.writeFileSync(path.join(folder, 'readme.txt'), 'content');
  simulate({ output: analysis });
  claudeAccount('signedOut');
  chatgptAccount('signedOut');
  chooseModels('opus', 'gpt-6.3-astra');
  let a = await open();
  const shots = async (name) => {
    for (const [theme, width] of [['light', 1240], ['dark', 1240], ['light', 720]]) {
      await a.screen(width, theme);
      assert.ok((await a.js(overflowWidth)) <= 0, `${name} exceeds the width at ${width}`);
      await a.snapshot(`${name}-${theme}-${width}`);
    }
    await a.screen(1240, 'light');
  };
  await a.contains('Sign in with your Claude account');
  await a.click('Use ChatGPT');
  await a.contains('Sign in with your ChatGPT account');
  assert.ok(!(await a.text()).includes('Anthropic'));
  assert.equal(fs.existsSync(path.join(simulator, 'chatgpt-login.json')), false);
  await shots('gpt-sign-in');
  passes('someone without Claude picks ChatGPT on the first screen, and no sign-in starts by itself');

  await a.click('Sign in with ChatGPT');
  await a.contains('Finish signing in in your browser');
  assert.ok(!(await a.text()).includes('Use Claude'));
  await shots('gpt-waiting');
  await a.click('Cancel sign-in');
  await a.contains('Sign in with ChatGPT');
  await a.click('Sign in with ChatGPT');
  browser('declined');
  await a.contains("You sign in through your browser, on OpenAI's website.");
  assert.ok(!(await a.text()).includes('claude auth login'));
  await a.click('Sign in with ChatGPT');
  browser('accepted');
  await a.contains('Signed in with your ChatGPT account.');
  await a.contains('Which project are we using?');
  assert.ok(!(await a.js(() => document.documentElement.outerHTML)).includes('LOGIN-SECRET'));
  assert.equal(JSON.parse(fs.readFileSync(path.join(simulator, 'account.json'), 'utf8')), 'signedOut');
  passes('ChatGPT sign-in: cancel, fail and sign in, without touching the Claude account');

  await a.type('form input', folder);
  await a.click('Open project');
  await a.contains('Analysis up to date.');
  assert.deepEqual(JSON.parse(fs.readFileSync(fromCodex, 'utf8')).allowedTools, ['read', 'list', 'search']);
  await dictation(a, shots);
  await a.type('textarea', 'the save button sometimes saves twice');
  simulate({ output: interpretation, generation });
  await shots('gpt-request');
  await a.click('Refine');
  await a.contains('Where does it happen?');
  await a.contains('You decide in the language of your request.');
  await shots('gpt-questions');
  await a.tick('q1', 0);
  await a.tick('s1', 0);
  await a.click('Generate prompt');
  await a.until(() => [...document.querySelectorAll('textarea')].some((t) => t.value === 'Fix the button that saves twice.\n\nExplain the cause first.'));
  await shots('gpt-prompt');
  const c = JSON.parse(fs.readFileSync(fromCodex, 'utf8'));
  assert.deepEqual(c.allowedTools, ['read']);
  assert.deepEqual(c.readings, { 'readme.txt': 'content\n', '.env': 'DENIED: protected file.' });
  assert.equal(fs.existsSync(call), false, 'Claude must not be called');
  passes('analysis, questions and prompt go through ChatGPT, and Claude is not called');

  await a.click('ChatGPT account');
  await a.contains('Signed in with your ChatGPT account.');
  assert.ok(!(await a.text()).includes('Refresh plan'));
  await a.contains('Model: GPT-6.3-ASTRA, the same as in your Codex.');
  await shots('gpt-account');
  await a.click('Sign out');
  await a.contains('This only applies to this app.');
  await a.click('Stay signed in');
  await a.click('Close');
  await a.until(() => !document.querySelector('[role=dialog]'));
  passes('ChatGPT account: signing out says it only applies to the app');

  await a.js(pickInSidebar, 'claude', 'ai');
  await a.contains('Sign in to your Claude account');
  await a.contains('Sign in');
  claudeAccount('max');
  await a.click('Check again');
  await a.withAi('claude');
  await a.contains('Signed in with the Max plan.');
  // The notice is still on screen when the AI changes.
  await a.js(pickInSidebar, 'chatgpt', 'ai');
  await a.withAi('chatgpt');
  assert.equal(JSON.parse(fs.readFileSync(preferences, 'utf8')).ai, 'chatgpt');
  await a.until(() => [...document.querySelectorAll('textarea')].some((t) => t.value.startsWith('Fix the button')));
  await a.close();
  a = await open();
  await a.withAi('chatgpt');
  assert.ok(await a.js(pickedInSidebar, 'chatgpt', 'ai'));
  passes('switching AI in the sidebar keeps the prompt on screen and lasts after reopening');

  await selectors(a, shots);

  simulate({ output: interpretation, scenario: 'limit' });
  await a.click('New');
  await a.type('textarea', 'another request');
  await a.click('Refine');
  await a.contains('Reset time reported by ChatGPT: 3:45 PM');
  assert.equal(await a.js(() => document.querySelector('textarea').value), 'another request');
  await shots('gpt-limit');
  passes('a plan limit shows the time and keeps the request');

  await a.js(pickInSidebar, 'claude', 'ai');
  await a.withAi('claude');
  await a.until(() => !document.body.innerText.includes('ChatGPT:'));
  assert.equal(await a.js(() => document.querySelector('textarea').value), 'another request');
  await a.click('Claude account');
  await a.click('Close');
  passes("switching AI clears the previous one's message and keeps the request");

  chooseModels('claude-opus-5-6', 'gpt-6.2-sol');
  simulate({ output: interpretation });
  await a.click('Claude account');
  await a.contains('Model: Opus 5.6, the same as in your Claude Code.');
  await shots('claude-model');
  await a.click('Close');
  await a.js(pickInSidebar, 'chatgpt', 'ai');
  await a.withAi('chatgpt');
  await a.click('Refine');
  await a.contains('Where does it happen?');
  const { args } = JSON.parse(fs.readFileSync(fromCodex, 'utf8'));
  assert.equal(args[args.indexOf('-m') + 1], 'gpt-6.2-sol');
  passes('the model chosen in Claude Code and Codex shows in the account and is the one used, without reopening the app');

  simulate({ output: interpretation, scenario: 'old' });
  await a.close();
  a = await open();
  await a.contains('This Codex is too old');
  await a.contains('This PC has Codex 0.178.0, and the app needs 0.179.0 or newer.');
  await a.contains('Needs an update');
  await a.contains('See how');
  assert.ok(!(await a.text()).includes('Not installed'));
  await shots('gpt-old');
  simulate({ output: interpretation });
  await a.click('Check again');
  await a.until(() => !document.body.innerText.includes('too old'));
  passes('old Codex: gives the version, what to do, and goes on after updating');
  assert.deepEqual(a.errors, []);
  await a.close();
}

await runScreen(run);
