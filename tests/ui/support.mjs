// Support for the screen tests: opens the real app with a simulated Claude Code.
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const REPO_ROOT = path.join(import.meta.dirname, '../..');
export const SHOTS = process.argv[2];
export const base = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'test-ui-')));
export const folder = path.join(base, 'Hero game & co');
fs.mkdirSync(path.join(folder, 'docs'), { recursive: true });
for (const name of ['Sheet 1.png', 'b.png']) fs.copyFileSync(path.join(REPO_ROOT, 'build', 'icon.png'), path.join(folder, 'docs', name));
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
export const preferences = path.join(base, 'data', 'preferences.json');
fs.mkdirSync(path.join(base, 'data'));

export const analysis = {
  name: 'Tower game', summary: 'Defense game with towers and heroes.', stack: ['Luau'], entry_points: [], commands: { run: null, test: null, build: null },
  structure: [], conventions: [], business_rules: [], sensitive_areas: [], open_questions: [],
};
export const simulator = path.join(base, 'simulator');
fs.mkdirSync(simulator);
/** Stands in for the .claude and .codex folders, so the test does not depend on the model chosen by whoever runs it. */
const models = path.join(base, 'models');
fs.mkdirSync(models);
export const chooseModels = (claude, codex) => {
  fs.writeFileSync(path.join(models, 'settings.json'), JSON.stringify({ model: claude }));
  fs.writeFileSync(path.join(models, 'config.toml'), `model = "${codex}"\n`);
};
export const simulate = (data) => fs.writeFileSync(path.join(simulator, 'fake.json'), JSON.stringify(data));
export const call = path.join(simulator, 'call.json');
export const installed = path.join(base, 'installed');
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const executable = path.join(REPO_ROOT, 'node_modules/electron/dist/electron.exe');
let proc;

/** Contrast below the minimum and targets too small in whatever is visible now. */
const visualProblems = () => {
  const brush = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  const rgba = (color) => { brush.clearRect(0, 0, 1, 1); brush.fillStyle = color; brush.fillRect(0, 0, 1, 1); return [...brush.getImageData(0, 0, 1, 1).data]; };
  const luminance = (c) => { const [r, g, b] = c.map((x) => { const v = x / 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  const background = getComputedStyle(document.body).backgroundColor;
  const behind = (node) => {
    for (let e = node; e; e = e.parentElement) {
      const s = getComputedStyle(e);
      if (s.backgroundImage.includes('gradient')) return s.backgroundImage.includes('rgba(0, 0, 0, 0)') ? rgba(background) : rgba(/rgb\([^)]+\)/.exec(s.backgroundImage)[0]);
      const c = rgba(s.backgroundColor);
      if (c[3] > 200) return c;
    }
    return rgba(background);
  };
  const badOnes = new Set();
  const dialogState = document.querySelector('[role=dialog]');
  for (const node of (dialogState ?? document.querySelector('#root')).querySelectorAll('*')) {
    if (!node.checkVisibility({ opacityProperty: true }) || node.closest(':disabled')) continue;
    if (node.tagName === 'BUTTON' && node.offsetHeight < 32) badOnes.add(`target ${node.offsetHeight}px: ${node.innerText.slice(0, 30)}`);
    const hasText = [...node.childNodes].some((n) => n.nodeType === 3 && n.data.trim()) || (node.tagName === 'TEXTAREA' && node.value);
    if (!hasText || ['OPTION', 'STYLE'].includes(node.tagName)) continue;
    const s = getComputedStyle(node);
    const [a, b] = [luminance(rgba(s.color)), luminance(behind(node))].sort((x, y) => y - x);
    const ratio = (a + 0.05) / (b + 0.05);
    const large = parseFloat(s.fontSize) >= 24 || (parseFloat(s.fontSize) >= 18.66 && Number(s.fontWeight) >= 700);
    if (ratio < (large ? 3 : 4.5)) badOnes.add(`contrast ${ratio.toFixed(2)}: ${(node.innerText || node.value || '').slice(0, 30)}`);
  }
  // Nothing may leave the project sidebar and invade the screen next to it.
  const bar = document.querySelector('nav');
  if (bar && !dialogState) {
    const { left, right } = bar.getBoundingClientRect();
    for (const node of bar.querySelectorAll('button, label')) {
      if (node.closest('ul') || !node.checkVisibility()) continue;
      const r = node.getBoundingClientRect();
      if (r.left < left || r.right > right) badOnes.add(`outside the sidebar: ${node.innerText.slice(0, 30)}`);
    }
  }
  return [...badOnes];
};
/**
 * Watches every change in the window: with one AI chosen, no text may mention the other, not even for an instant.
 * Except the sidebar selector, which shows both, and CLAUDE.md, which is a project file.
 */
const watchNames = () => {
  const conflicts = new Set();
  const look = () => {
    const ai = document.querySelector('nav input[name=ai]:checked')?.value;
    if (!ai) return;
    const other = ai === 'claude' ? /ChatGPT|OpenAI|Codex/i : /Claude|Anthropic/i;
    for (const node of document.body.querySelectorAll('*')) {
      if (node.closest('nav fieldset') || ['SCRIPT', 'STYLE', 'TEXTAREA'].includes(node.tagName)) continue;
      const texts = [...node.childNodes].filter((n) => n.nodeType === 3).map((n) => n.data);
      for (const a of ['aria-label', 'title', 'placeholder']) texts.push(node.getAttribute(a) ?? '');
      for (const t of texts) if (other.test(t) && !t.includes('CLAUDE.md') && node.checkVisibility()) conflicts.add(`with ${ai}: ${t.slice(0, 90)}`);
    }
  };
  window.nameConflicts = () => { look(); return [...conflicts]; };
  new MutationObserver(look).observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['aria-label', 'title', 'hidden'] });
};
/** Problems of every screen photographed, to fail at the end with the whole list. */
const visualIssues = new Map();

export async function open() {
  const env = { ...process.env, FAKE_DIR: simulator, ANTHROPIC_MODEL: '', CLAUDE_CONFIG_DIR: models, CODEX_HOME: models, WISH_PROMPT_BROWSER: path.join(simulator, 'opened.txt'), WISH_PROMPT_APP_FOLDER: installed, WISH_PROMPT_DICTATION: JSON.stringify([process.execPath, path.join(import.meta.dirname, '../fakes/dictation.mjs'), simulator]), WISH_PROMPT_SIMULATOR: JSON.stringify([process.execPath, path.join(import.meta.dirname, '../fakes/claude.mjs')]), WISH_PROMPT_CODEX_SIMULATOR: JSON.stringify([process.execPath, process.env.TEST_CODEX ?? path.join(import.meta.dirname, '../fakes/codex.mjs')]) };
  delete env.ELECTRON_RUN_AS_NODE;
  delete env.ELECTRON_RENDERER_URL;
  proc = spawn(executable, [REPO_ROOT, '--remote-debugging-port=0', '--use-fake-device-for-media-stream', '--disable-backgrounding-occluded-windows', `--user-data-dir=${path.join(base, 'data')}`], { env });
  const portNumber = await new Promise((ok, failed) => {
    let log = '';
    proc.stderr.on('data', (d) => {
      log += d;
      const hit = /ws:\/\/127\.0\.0\.1:(\d+)/.exec(log);
      if (hit) ok(hit[1]);
    });
    setTimeout(() => failed(new Error(`the app did not open: ${log}`)), 15_000).unref();
  });
  let target;
  while (!target) {
    target = (await (await fetch(`http://127.0.0.1:${portNumber}/json`)).json()).find((x) => x.type === 'page');
    if (!target) await sleep(100);
  }
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((r) => ws.addEventListener('open', r));
  let id = 0;
  const waiting = new Map();
  const errors = [];
  ws.addEventListener('message', ({ data }) => {
    const m = JSON.parse(data);
    if (m.id) return waiting.get(m.id)?.(m);
    if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception?.description);
    if (m.method === 'Runtime.consoleAPICalled' && ['error', 'warning'].includes(m.params.type)) errors.push(m.params.args.map((a) => a.value ?? a.description).join(' '));
    if (m.method === 'Log.entryAdded' && m.params.entry.level === 'error') errors.push(m.params.entry.text);
  });
  // With no answer from the window, the script fails and says where it stopped instead of waiting forever.
  const cmd = (method, params = {}) => new Promise((ok, failed) => {
    const limit = setTimeout(() => failed(new Error(`the window did not respond in 30 s: ${method} ${String(params.expression ?? '').slice(0, 300)}`)), 30_000);
    waiting.set(++id, (m) => { clearTimeout(limit); ok(m); });
    ws.send(JSON.stringify({ id, method, params }));
  });
  await Promise.all([cmd('Runtime.enable'), cmd('Log.enable'), cmd('Page.enable')]);
  const screen = (width, theme, height = 900) => Promise.all([
    cmd('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false }),
    cmd('Emulation.setEmulatedMedia', { features: [...(theme ? [{ name: 'prefers-color-scheme', value: theme }] : []), { name: 'prefers-reduced-motion', value: 'reduce' }] }),
  ]);
  await screen(1240, 'light');
  const js = async (fn, ...args) => {
    const r = await cmd('Runtime.evaluate', { expression: `Promise.resolve((${fn})(...${JSON.stringify(args)})).then((v) => (v instanceof Element ? true : v))`, awaitPromise: true, returnByValue: true, userGesture: true });
    if (r.error) return undefined; // page still switching documents
    if (r.result.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description);
    return r.result.result.value;
  };
  const until = async (fn, ...args) => {
    for (const end = Date.now() + 10_000; Date.now() < end; await sleep(50)) {
      const v = await js(fn, ...args);
      if (v) return v;
    }
    throw new Error(`did not appear: ${fn} ${args}\n${await js(() => document.body.innerText)}`);
  };
  const pressKey = async (key, code, modifiers = 0, text) => {
    await cmd('Input.dispatchKeyEvent', { type: text ? 'keyDown' : 'rawKeyDown', key, code: key === ' ' ? 'Space' : key, windowsVirtualKeyCode: code, modifiers, text });
    await cmd('Input.dispatchKeyEvent', { type: 'keyUp', key, code: key === ' ' ? 'Space' : key, windowsVirtualKeyCode: code, modifiers });
  };
  // Before this, the window may still change documents and lose the watcher.
  await until(() => document.readyState === 'complete' && !!document.querySelector('#root'));
  await js(watchNames);
  const checkNames = async () => { for (const c of await js(() => window.nameConflicts())) visualIssues.set(`wrong AI name ${c}`, 'text'); };
  return {
    js, until, errors, pressKey, screen,
    text: () => js(() => document.body.innerText),
    contains: (t) => until((x) => document.body.innerText.includes(x), t),
    /** Waits for the AI chosen in the sidebar. */
    withAi: (ai) => until((x) => document.querySelector('nav input[name=ai]:checked')?.value === x, ai),
    click: async (name) => {
      const find = (n, click) => {
        const b = [...document.querySelectorAll('button')].filter((x) => (x.innerText.trim() === n || x.ariaLabel === n) && !x.disabled).at(-1);
        if (click) b?.click();
        return !!b;
      };
      await until(find, name, false);
      await js(find, name, true);
    },
    mouse: async (x, y) => {
      for (const type of ['mousePressed', 'mouseReleased']) await cmd('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 });
    },
    tick: (name, index) => js((n, p) => document.querySelectorAll(`input[name="${n}"]`)[p].click(), name, index),
    type: async (selector, text) => {
      await until((s) => document.querySelector(s), selector);
      await js((s) => { const c = document.querySelector(s); c.focus(); c.select(); }, selector);
      await cmd('Input.insertText', { text: text });
    },
    snapshot: async (name) => {
      for (const p of (await js(visualProblems)) ?? []) if (!visualIssues.has(p)) visualIssues.set(p, name);
      if (!SHOTS) return;
      await sleep(400);
      const { result } = await cmd('Page.captureScreenshot', { format: 'png' });
      fs.writeFileSync(path.join(SHOTS, `${name}.png`), Buffer.from(result.data, 'base64'));
    },
    /** When the app closes by itself. */
    didClose: () => new Promise((r) => proc.once('exit', r)),
    close: async () => {
      await checkNames();
      const exited = new Promise((r) => proc.once('exit', r));
      ws.send(JSON.stringify({ id: ++id, method: 'Browser.close' }));
      await exited;
    },
  };
}

/** Sidebar selectors: "ai" or "promptLanguage". */
export const pickInSidebar = (v, name = 'promptLanguage') => document.querySelector(`nav input[name=${name}][value="${v}"]`).click();
export const pickedInSidebar = (v, name = 'promptLanguage') => document.querySelector(`nav input[name=${name}]:checked`)?.value === v;
export const overflowWidth = () => document.documentElement.scrollWidth - innerWidth;
export const passes = (name) => console.log(`ok  ${name}`);

/** Runs the script, shows the result and always closes the app and deletes the temporary folder. */
export async function runScreen(run) {
  const startedAt = Date.now();
  try {
    await run();
    if (visualIssues.size) throw new Error(`visual check failed:
${[...visualIssues].map(([p, name]) => `  ${name}: ${p}`).join('\n')}`);
    console.log(`
Screens passed in ${Math.round((Date.now() - startedAt) / 1000)}s.`);
  } catch (e) {
    if (visualIssues.size) console.error([...visualIssues].map(([p, name]) => `${name}: ${p}`).join('\n'));
    console.error(`
FAILED: ${e.stack}`);
    process.exitCode = 1;
  } finally {
    if (proc && proc.exitCode === null) spawnSync('taskkill', ['/PID', String(proc.pid), '/T', '/F']);
    fs.rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  }
}
