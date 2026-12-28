// ChatGPT dictation: the screen sends the audio straight to OpenAI over WebRTC, and the official Codex opens the call with its own sign-in.
// The channel is for conversation, not dictation. So the app discards the model's reply and interrupts every task it tries to open.
import { spawn, spawnSync, type ChildProcessWithoutNullStreams } from 'node:child_process';
import fs from 'node:fs';
import { createInterface } from 'node:readline';
import { setTimeout as sleep } from 'node:timers/promises';
import type { DictationState, DictationEvent } from '../shared/types';
import type { Executable } from './claude';
import { codexEnvironment, classifyCodex, TURNED_OFF, CODEX_LOGIN, NO_TRACE, verifyCodex } from './codex';
import { Failure, reasonOf } from './errors';
import { TASKKILL } from './process';

const MAX_MINUTES = 10;
/** The text arrives up to 2 s after the speech. */
const SILENCE = { afterTheEnd: 700, withText: 1800, withoutText: 3000, ceiling: 8000 };
/** Doesn't exist. If an interruption fails, the task is refused instead of running. */
const WITHOUT_MODEL = 'wish-prompt-no-model';
const INSTRUCTION = 'You are a silent dictation microphone. Never speak, never answer, never delegate, never call tools. Only listen.';

export const dictationArgs = (): string[] => ['app-server', ...TURNED_OFF.flatMap((f) => ['--disable', f]), ...CODEX_LOGIN, ...NO_TRACE];

interface Message {
  id?: number;
  method?: string;
  result?: Record<string, unknown>;
  error?: { message?: string };
  params?: { threadId?: string; role?: string; delta?: string; message?: string; sdp?: string; turn?: { id: string }; item?: { type?: string } };
}
interface Call {
  conversation: string;
  text: string;
  /** When the last word arrived. */
  changedAt: number;
  /** When the service considered the last speech finished. */
  closedAt: number;
  answer: PromiseWithResolvers<string>;
  /** The service accepted. Before that, a failure is the answer to whoever asked, not a notice that it stopped. */
  served: boolean;
  timer: NodeJS.Timeout;
}

const failure = (message: string) => new Failure('dictation', message, 'chatgpt');
const CLOSED = 'The Codex used for dictation closed. Click "Speak" to open it again.';
const tidy = (text: string) => text.replace(/\s+/g, ' ').replace(/ ([,.;:!?])/g, '$1').trim();

export class ChatgptDictation {
  private proc: ChildProcessWithoutNullStreams | null = null;
  private startup: Promise<void> | null = null;
  private readonly waiting = new Map<number, PromiseWithResolvers<Record<string, unknown>>>();
  private number = 0;
  private call: Call | null = null;
  /** Changes on every start and cancel: whoever canceled before the call opened must not be heard afterwards. */
  private turn = 0;
  /** Changes on every shutdown. */
  private session = 0;
  state: DictationState = { phase: 'off', reason: null };

  constructor(private readonly locate: () => Executable, private readonly folder: string, private readonly notify: (e: DictationEvent) => void) {}

  /** Keeps Codex open, without turning on the microphone or using the plan. */
  start(): Promise<void> {
    if (this.startup) return this.startup;
    const startup = this.open().catch((e: unknown) => {
      const error = e instanceof Failure ? e : failure(`Codex didn't open for dictation. ${reasonOf(e) ?? ''}`.trim());
      // If it was turned off while opening, that is not a failure.
      if (this.startup === startup) {
        this.shutDown();
        this.mutate({ phase: 'failed', reason: error.error.message });
      }
      throw error;
    });
    return (this.startup = startup);
  }

  /** Takes the call offer made by the screen and returns OpenAI's answer. */
  async begin(offer: string): Promise<string> {
    const mine = ++this.turn;
    await this.start();
    if (mine !== this.turn) throw new Failure('canceled');
    if (this.call) throw new Failure('busy');
    const { thread } = (await this.ask('thread/start', { cwd: this.folder, ephemeral: true, model: WITHOUT_MODEL, approvalPolicy: 'never', sandbox: 'read-only' })) as { thread: { id: string } };
    if (mine !== this.turn) throw new Failure('canceled');
    const answer = Promise.withResolvers<string>();
    answer.promise.catch(() => undefined);
    const timer = setTimeout(() => this.notify({ kind: 'stopped', reason: 'The recording reached the 10-minute limit.' }), MAX_MINUTES * 60_000);
    const call: Call = { conversation: thread.id, text: '', changedAt: 0, closedAt: 0, answer, served: false, timer };
    this.call = call;
    try {
      await this.ask('thread/realtime/start', {
        threadId: thread.id, version: 'v3', transport: { type: 'webrtc', sdp: offer }, outputModality: 'audio', prompt: INSTRUCTION,
        includeStartupContext: false, clientManagedHandoffs: true,
      });
      return await Promise.race([answer.promise, sleep(15_000, undefined, { ref: false }).then(() => Promise.reject(new Failure('network', undefined, 'chatgpt')))]);
    } catch (e) {
      if (this.call === call) this.endCall();
      throw mine !== this.turn ? new Failure('canceled') : e;
    }
  }

  /** Called after the screen cut the microphone. Waits for the last words and returns the text. */
  async stop(): Promise<string> {
    const { call } = this;
    if (!call) throw failure('The recording had already ended. Click "Speak" to start again.');
    const startedAt = Date.now();
    while (this.call === call) {
      const now = Date.now();
      const quiet = now - Math.max(startedAt, call.changedAt);
      const closed = call.closedAt > Math.max(startedAt, call.changedAt);
      if ((closed && quiet > SILENCE.afterTheEnd) || quiet > (call.text ? SILENCE.withText : SILENCE.withoutText) || now - startedAt > SILENCE.ceiling) break;
      await sleep(40);
    }
    if (this.call === call) this.endCall();
    const text = tidy(call.text);
    if (!/[\p{L}\p{N}]/u.test(text)) throw new Failure('no_speech');
    return text;
  }

  cancel(): void {
    this.turn++;
    this.endCall();
  }

  turnOff(): void {
    this.shutDown();
    this.mutate({ phase: 'off', reason: null });
  }

  /** Synchronous: also used when closing the app. */
  shutDown(): void {
    this.turn++;
    this.session++;
    const { proc, call } = this;
    this.proc = null;
    this.startup = null;
    this.call = null;
    if (call) {
      clearTimeout(call.timer);
      call.answer.reject(failure(CLOSED));
    }
    for (const p of this.waiting.values()) p.reject(failure(CLOSED));
    this.waiting.clear();
    if (proc?.pid && proc.exitCode === null) spawnSync(TASKKILL, ['/PID', String(proc.pid), '/T', '/F'], { windowsHide: true, timeout: 5000 });
  }

  private async open(): Promise<void> {
    this.mutate({ phase: 'starting', reason: null });
    const { session } = this;
    const exe = this.locate();
    await verifyCodex(exe);
    if (session !== this.session) throw new Failure('canceled');
    // An empty folder: the dictation Codex has nothing to read.
    fs.mkdirSync(this.folder, { recursive: true });
    const proc = spawn(exe.command, [...exe.before, ...dictationArgs()], { cwd: this.folder, env: codexEnvironment(process.env, exe.home!), shell: false, windowsHide: true });
    this.proc = proc;
    const dropped = () => {
      if (this.proc !== proc) return;
      const wasListening = !!this.call?.served;
      this.shutDown();
      const reason = 'The Codex used for dictation closed.';
      this.mutate({ phase: 'failed', reason });
      if (wasListening) this.notify({ kind: 'stopped', reason });
    };
    proc.on('error', dropped);
    proc.on('exit', dropped);
    proc.stdin.on('error', () => undefined);
    // Nothing from the error output is kept: it may contain pieces of the speech.
    proc.stderr.resume();
    createInterface({ input: proc.stdout }).on('line', (line) => {
      try {
        this.receive(JSON.parse(line) as Message);
      } catch {
        // A line that isn't part of the protocol.
      }
    });
    await this.ask('initialize', { clientInfo: { name: 'wish_prompt', title: 'Wish Prompt', version: '1' }, capabilities: { experimentalApi: true } });
    this.send({ method: 'initialized' });
    this.mutate({ phase: 'ready', reason: null });
  }

  private receive({ id, method, result, error, params = {} }: Message): void {
    if (!method) {
      const waiting = this.waiting.get(id ?? -1);
      this.waiting.delete(id ?? -1);
      return error ? waiting?.reject(classifyCodex(error.message ?? '')) : waiting?.resolve(result ?? {});
    }
    // Codex asks the app for something, such as approving a command. Nothing is approved here.
    if (id !== undefined) return this.send({ id, error: { code: -32601, message: 'not supported' } });
    if (method === 'turn/started') return this.interrupt(params.threadId ?? '', params.turn?.id ?? '');
    if (method === 'item/started' && !['userMessage', 'agentMessage', 'reasoning'].includes(params.item?.type ?? '')) return this.block();
    const { call } = this;
    if (!call || params.threadId !== call.conversation) return;
    if (method === 'thread/realtime/sdp') {
      call.served = true;
      call.answer.resolve(params.sdp ?? '');
    } else if (method === 'thread/realtime/transcript/delta' && params.role === 'user') {
      call.text += params.delta ?? '';
      call.changedAt = Date.now();
      this.notify({ kind: 'text', text: tidy(call.text) });
    } else if (method === 'thread/realtime/transcript/done' && params.role === 'user') call.closedAt = Date.now();
    else if (method === 'thread/realtime/error' || method === 'thread/realtime/closed') {
      const error = classifyCodex(params.message ?? 'disconnected');
      if (call.served) this.notify({ kind: 'stopped', reason: error.error.message });
      else call.answer.reject(error);
    }
  }

  /** The model takes the pause as the end of the request and opens a task. It must never run. */
  private interrupt(threadId: string, turnId: string): void {
    this.ask('turn/interrupt', { threadId, turnId }).catch(() => this.block());
  }

  private block(): void {
    if (!this.proc) return;
    const wasListening = !!this.call?.served;
    this.shutDown();
    const reason = 'Codex tried to act during dictation and was closed.';
    this.mutate({ phase: 'failed', reason });
    if (wasListening) this.notify({ kind: 'stopped', reason });
  }

  private endCall(): void {
    const { call } = this;
    if (!call) return;
    this.call = null;
    clearTimeout(call.timer);
    call.answer.reject(new Failure('canceled'));
    this.ask('thread/realtime/stop', { threadId: call.conversation }).catch(() => undefined);
  }

  private ask(method: string, params: object): Promise<Record<string, unknown>> {
    const waiting = Promise.withResolvers<Record<string, unknown>>();
    const id = ++this.number;
    this.waiting.set(id, waiting);
    this.send({ id, method, params });
    const timer = setTimeout(() => {
      this.waiting.delete(id);
      waiting.reject(failure('Codex opened for dictation but took longer than 15 seconds to answer. Click "Speak" to try again.'));
    }, 15_000);
    return waiting.promise.finally(() => clearTimeout(timer));
  }

  private send(message: object): void {
    this.proc?.stdin.write(`${JSON.stringify(message)}\n`);
  }

  private mutate(state: DictationState): void {
    this.state = state;
    this.notify({ kind: 'state', state });
  }
}
