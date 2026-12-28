// Claude dictation: an official Claude Code, open in the background on the user's own account, listens and transcribes.
// The app reads its text field live and gets the final text through a hook that blocks it from being sent to the model.
import { spawnSync } from 'node:child_process';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { setTimeout as sleep } from 'node:timers/promises';
import xterm from '@xterm/headless';
import type { IPty } from 'node-pty';
import type { DictationState, DictationEvent, SpeechLanguage } from '../shared/types';
import { cleanEnvironment, DEFAULT_MODEL, type Executable } from './claude';
import { TASKKILL } from './process';
import { Failure, reasonOf } from './errors';

const COLUMNS = 240;
const LINES = 60;
const RECORDING = /\bREC\b|tap to send|listening/i;
const TRANSCRIBING = /transcribing/i;
/** Claude Code notices that explain why dictation stopped or didn't start. */
const PROBLEM = /dictation stopped[^·]*|no speech detected[^·]*|no audio detected[^·]*|voice (mode|input|stream)[^·]*|microphone access[^·]*/i;
const PUSH_KEY = { spacing: ' ', enter: '\r', esc: '\x1b', down: '\x1b[B', clean: '\x15' };

const TRANSLATION: [RegExp, string][] = [
  [/no new words|no speech/i, 'No speech was detected.'],
  [/no audio/i, 'The microphone sent no sound. Check the default microphone in Windows.'],
  [/microphone access/i, 'Windows blocked the microphone for desktop apps.'],
  [/lost the microphone/i, 'The microphone was disconnected.'],
  [/connection|websocket|connect/i, 'The connection to the voice service dropped.'],
  [/10m limit/i, 'The recording reached the 10-minute limit.'],
  [/account|subscription|sign-in/i, "Claude Code couldn't find your Claude account."],
];
const explain = (notice: string) => TRANSLATION.find(([pattern]) => pattern.test(notice))?.[1] ?? 'Claude dictation stopped.';

export class Dictation {
  private terminal: IPty | null = null;
  /** Fulfilled when the last terminal opened has finished closing. */
  private end: Promise<void> = Promise.resolve();
  private server: http.Server | null = null;
  private screen = new xterm.Terminal({ cols: COLUMNS, rows: LINES, allowProposedApi: true });
  private startup: Promise<void> | null = null;
  private receivedList: string[] = [];
  private follow: NodeJS.Timeout | null = null;
  private recording = false;
  private cleanup: Promise<void> = Promise.resolve();
  /** Changes on every start and cancel: whoever canceled before the microphone came on must not be heard afterwards. */
  private turn = 0;
  state: DictationState = { phase: 'off', reason: null };

  constructor(private readonly locate: () => Executable, private readonly folder: string, private readonly notify: (e: DictationEvent) => void, private readonly speech: () => SpeechLanguage) {
    // Windows and Claude Code ask which terminal this is. Without an answer, opening takes 3 s longer.
    this.screen.onData((answer) => this.terminal?.write(answer));
  }

  /** Opens Claude Code and is only ready after proving that the hook answers. */
  start(): Promise<void> {
    if (this.startup) return this.startup;
    const startup = this.open().catch((e: unknown) => {
      const reason = e instanceof Failure ? e.error.message : `Claude Code didn't open for dictation. ${reasonOf(e) ?? ''}`.trim();
      // If it was turned off while opening, that is not a failure, and another one may already be opening.
      if (this.startup === startup) {
        this.shutDown();
        this.mutate({ phase: 'failed', reason });
      }
      throw e instanceof Failure ? e : new Failure('dictation', reason);
    });
    return (this.startup = startup);
  }

  async begin(): Promise<void> {
    const mine = ++this.turn;
    const ensureCurrent = () => {
      if (mine !== this.turn) throw new Failure('canceled');
    };
    await this.start();
    if (this.recording) throw new Failure('busy');
    await this.cleanup;
    await this.clean(0);
    if (this.field() !== '') throw new Failure('dictation', "Claude Code didn't free its text field for a new recording.");
    ensureCurrent();
    this.receivedList = [];
    this.terminal!.write(PUSH_KEY.spacing);
    const began = await this.until(() => RECORDING.test(this.footer()) || PROBLEM.test(this.footer()), 6000);
    if (!began || !RECORDING.test(this.footer())) {
      const notice = PROBLEM.exec(this.footer())?.[0];
      // Without this notice the microphone could still come on late: close everything.
      if (!notice) this.turnOff();
      ensureCurrent();
      throw new Failure('dictation', notice ? explain(notice) : "Claude Code didn't turn on the microphone.");
    }
    this.recording = true;
    if (mine !== this.turn) await this.silence();
    ensureCurrent();
    let previous = '';
    this.follow = setInterval(() => {
      const text = this.field();
      if (text !== null && text !== previous) this.notify({ kind: 'text', text: (previous = text) });
      if (this.recording && !RECORDING.test(this.footer())) {
        this.recording = false;
        this.notify({ kind: 'stopped', reason: explain(PROBLEM.exec(this.footer())?.[0] ?? '') });
      }
    }, 60);
  }

  /** Stops listening and returns the final text, which arrives through the hook. */
  async stop(): Promise<string> {
    if (!this.terminal) throw new Failure('dictation', 'The Claude Code used for dictation closed before your words arrived. Click "Speak" to try again.');
    // If it stopped by itself just now, another tap would turn the microphone on again.
    if (RECORDING.test(this.footer())) this.terminal.write(PUSH_KEY.spacing);
    this.recording = false;
    let stopped = Date.now();
    let seen = '';
    for (const end = Date.now() + 20_000; Date.now() < end && this.terminal && !this.receivedList.length; await sleep(40)) {
      const text = this.field() ?? '';
      if (text !== seen || RECORDING.test(this.footer()) || TRANSCRIBING.test(this.footer())) {
        seen = text;
        stopped = Date.now();
      } else if (Date.now() - stopped > 1000) {
        // Speech of one or two words, or that stopped by itself, stays in the field without being sent.
        if (!text) break;
        this.terminal.write(PUSH_KEY.enter);
        stopped = Date.now();
      }
    }
    this.stopFollowing();
    const text = (this.receivedList.at(-1) ?? seen).replace(/\s+/g, ' ').trim();
    // The screen gets the text right away; it's the next recording that waits for this cleanup.
    if (RECORDING.test(this.footer())) this.turnOff();
    this.cleanup = this.clean();
    if (!/[\p{L}\p{N}]/u.test(text)) throw new Failure('no_speech');
    return text;
  }

  async cancel(): Promise<void> {
    this.turn++;
    this.stopFollowing();
    if (this.recording) await this.silence();
  }

  private async silence(): Promise<void> {
    this.recording = false;
    this.terminal?.write(PUSH_KEY.esc);
    // When in doubt about the microphone, close Claude Code: it opens again on the next recording.
    if (!(await this.until(() => !RECORDING.test(this.footer()) && !TRANSCRIBING.test(this.footer()), 3000))) this.turnOff();
    else await this.clean();
  }

  turnOff(): void {
    this.shutDown();
    this.mutate({ phase: 'off', reason: null });
  }

  /** On quitting the app. node-pty reports the end from another thread, and quitting before that crashes the program. */
  async shutDownOnQuit(): Promise<void> {
    this.shutDown();
    await Promise.race([this.end, sleep(3000)]);
  }

  shutDown(): void {
    this.stopFollowing();
    this.recording = false;
    const { terminal } = this;
    this.terminal = null;
    this.startup = null;
    this.server?.close();
    this.server?.closeAllConnections();
    this.server = null;
    if (terminal) {
      spawnSync(TASKKILL, ['/PID', String(terminal.pid), '/T', '/F'], { windowsHide: true, timeout: 5000 });
      try {
        terminal.kill();
      } catch {
        // Already finished.
      }
    }
  }

  private async open(): Promise<void> {
    this.mutate({ phase: 'starting', reason: null });
    const secret = randomBytes(24).toString('hex');
    const url = await this.listenHook(secret);
    fs.mkdirSync(this.folder, { recursive: true });
    const exe = this.locate();
    const settings = {
      // This is also the language dictation listens in. Without it, Claude Code only understands English.
      language: this.speech(),
      prefersReducedMotion: true,
      voice: { enabled: true, mode: 'tap' },
      // If the hook fails, sending is blocked: nothing that was said becomes a message to the model.
      hooks: { UserPromptSubmit: [{ hooks: [{ type: 'http', url, timeout: 10, onFailure: 'block', headers: { Authorization: 'Bearer $WISH_PROMPT_HOOK' }, allowedEnvVars: ['WISH_PROMPT_HOOK'] }] }] },
    };
    this.screen.reset();
    // Loaded only here: if the native module fails, the app goes on without dictation.
    const { spawn } = await import('node-pty');
    const terminal = spawn(exe.command, [...exe.before, '--settings', JSON.stringify(settings), '--setting-sources', '', '--strict-mcp-config', '--tools', '', '--model', exe.model ?? DEFAULT_MODEL], {
      cols: COLUMNS,
      rows: LINES,
      cwd: this.folder,
      // Fixed TERM: when opened from the Windows icon, the app doesn't have the variable, and Claude Code draws the screen with other symbols.
      // The second one keeps Claude Code from writing what was dictated to disk.
      env: { ...cleanEnvironment(process.env), TERM: 'xterm-256color', CLAUDE_CODE_SKIP_PROMPT_HISTORY: '1', WISH_PROMPT_HOOK: secret },
      // Without this, closing the terminal would open a second copy of the app.
      useConptyDll: true,
    });
    this.terminal = terminal;
    this.end = new Promise((finished) => terminal.onExit(() => finished()));
    // Writing to a terminal that has just closed raises an unowned error, which would crash the app.
    const { _agent, on } = terminal as unknown as { _agent?: { inSocket?: NodeJS.EventEmitter }; on(name: string, f: () => void): void };
    _agent?.inSocket?.on('error', () => undefined);
    // node-pty only stops throwing the error with two or more listeners.
    for (let i = 0; i < 2; i++) on.call(terminal, 'error', () => undefined);
    terminal.onData((d) => this.screen.write(d));
    terminal.onExit(() => {
      if (this.terminal !== terminal) return;
      const wasListening = this.recording;
      this.shutDown();
      this.mutate({ phase: 'failed', reason: 'The Claude Code used for dictation closed.' });
      if (wasListening) this.notify({ kind: 'stopped', reason: 'The Claude Code used for dictation closed.' });
    });

    const trust = /Trust this folder/i;
    const didSwap = () => this.terminal !== terminal;
    const ensureCurrent = () => {
      if (didSwap()) throw new Failure('canceled');
    };
    await this.until(() => didSwap() || this.field() !== null || trust.test(this.text()), 20_000);
    ensureCurrent();
    if (trust.test(this.text())) await this.trustFolder();
    const opened = await this.until(() => didSwap() || this.field() !== null, 10_000);
    ensureCurrent();
    if (!opened) {
      throw new Failure('dictation', 'Claude Code asked for something when it opened. Open it once in a terminal, answer, and try again.');
    }
    const proven = await this.proveHook();
    ensureCurrent();
    if (!proven) throw new Failure('dictation', 'Claude Code opened, but what you say isn\'t reaching the app. Update Claude Code with "claude update" and click "Speak" to try again.');
    this.mutate({ phase: 'ready', reason: null });
  }

  /** The folder belongs to the app, and the person authorized it by choosing Claude dictation. */
  private async trustFolder(): Promise<void> {
    const chosen = () => this.lines().some((l) => /[❯>]\s*Yes, I trust/i.test(l));
    // The question appears before Claude Code accepts keys, and early ones are lost: repeat until it takes effect.
    for (const end = Date.now() + 10_000; Date.now() < end && this.terminal; ) {
      this.terminal.write(chosen() ? PUSH_KEY.enter : PUSH_KEY.down);
      const before = chosen();
      if (await this.until(() => (before ? !/Trust this folder/i.test(this.text()) : chosen()), 600)) {
        if (before) return;
        await sleep(150);
      }
    }
    throw new Failure('dictation', "Claude Code asked to trust the dictation folder, and the app couldn't answer.");
  }

  /** Sends a random code: the hook only counts if it returns exactly the same one. */
  private async proveHook(): Promise<boolean> {
    const { terminal } = this;
    for (let turn = 0; turn < 3 && this.terminal === terminal; turn++) {
      const code = `test-${randomBytes(4).toString('hex')}`;
      await this.clean(0);
      this.terminal?.write(code);
      if (!(await this.until(() => this.field() === code, 2000))) continue;
      this.terminal?.write(PUSH_KEY.enter);
      const didAnswer = await this.until(() => this.receivedList.includes(code), 5000);
      if (didAnswer) await this.clean();
      return didAnswer;
    }
    return false;
  }

  private listenHook(secret: string): Promise<string> {
    const expectedValue = Buffer.from(`Bearer ${secret}`);
    const server = http.createServer((request, answer) => {
      const received = Buffer.from(request.headers.authorization ?? '');
      if (request.method !== 'POST' || received.length !== expectedValue.length || !timingSafeEqual(received, expectedValue)) return void answer.writeHead(403).end();
      let body = '';
      request.setEncoding('utf8').on('data', (part: string) => {
        body += part;
        if (body.length > 1_000_000) request.destroy();
      });
      request.on('end', () => {
        try {
          const { prompt } = JSON.parse(body) as { prompt?: unknown };
          if (typeof prompt === 'string') this.receivedList.push(prompt);
        } catch {
          // The answer below blocks the sending either way.
        }
        answer.writeHead(200, { 'Content-Type': 'application/json' });
        answer.end(JSON.stringify({ decision: 'block', reason: 'Delivered to Wish Prompt.', hookSpecificOutput: { hookEventName: 'UserPromptSubmit', suppressOriginalPrompt: true } }));
      });
    });
    this.server = server;
    return new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(0, '127.0.0.1', () => resolve(`http://127.0.0.1:${(server.address() as AddressInfo).port}/hook`));
    });
  }

  private lines(): string[] {
    const { active } = this.screen.buffer;
    return Array.from({ length: LINES }, (_, i) => active.getLine(active.baseY + i)?.translateToString(true) ?? '');
  }

  private text = () => this.lines().join('\n');

  /** The field sits between the last two dashed lines. */
  private parts(): { field: string[]; footer: string[] } | null {
    const lines = this.lines();
    const strokeOf = (l: string) => /^─{20,}/.test(l);
    const end = lines.findLastIndex(strokeOf);
    const start = lines.slice(0, Math.max(0, end)).findLastIndex(strokeOf);
    return start < 0 || !/^\s*[❯>]/.test(lines[start + 1] ?? '') ? null : { field: lines.slice(start + 1, end), footer: lines.slice(end + 1) };
  }

  /** Null while the field isn't on screen. */
  private field(): string | null {
    const parts = this.parts();
    if (!parts) return null;
    // The cursor can turn into a bar showing the microphone volume, and the empty field carries an example.
    const text = parts.field.join(' ').replace(/^\s*[❯>]/, '').replace(/[▁-█▉-▏]/g, '').replace(/\s+/g, ' ').trim();
    return /^Try "/.test(text) ? '' : text;
  }

  private footer = () => this.parts()?.footer.join(' · ') ?? '';

  /** Text blocked by the hook returns to the field a moment later: it only counts as empty if it stays empty. */
  private async clean(stable = 700): Promise<void> {
    let empty = Date.now();
    for (const end = Date.now() + 5000; this.terminal && Date.now() < end; ) {
      if (this.field()) {
        // Each press erases one line of the screen.
        this.terminal.write(PUSH_KEY.clean.repeat(this.parts()?.field.length ?? 1));
        await this.until(() => !this.field(), 150);
        empty = Date.now();
      } else if (Date.now() - empty >= stable) return;
      else await sleep(20);
    }
  }

  private stopFollowing(): void {
    if (this.follow) clearInterval(this.follow);
    this.follow = null;
  }

  private async until(condition: () => boolean, ms: number): Promise<boolean> {
    for (const end = Date.now() + ms; Date.now() < end; await sleep(20)) if (condition()) return true;
    return condition();
  }

  private mutate(state: DictationState): void {
    this.state = state;
    this.notify({ kind: 'state', state });
  }
}
