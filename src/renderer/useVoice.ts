import { useCallback, useEffect, useRef, useState } from 'react';
import type { AppError, DictationState, SpeechLanguage, Ai, Reply } from '../shared/types';
import { openMicrophone, turnOn, type PeerLink, type Microphone } from './microphone';

const api = window.wishPrompt;

export interface VoiceState {
  ai: Ai;
  phase: 'turningOn' | 'listening' | 'closing';
  startedAt: number;
}

const microphoneError = (e: unknown): AppError => {
  const name = (e as DOMException | null)?.name;
  const message = name === 'NotFoundError'
    ? 'Connect a microphone and try again.'
    : name === 'NotAllowedError'
      ? 'Windows blocked access. In Settings > Privacy & security > Microphone, allow access for desktop apps.'
      : 'Another program may be using the microphone. Close it, or choose another microphone in the Windows sound settings.';
  return { kind: 'microphone', title: name === 'NotFoundError' ? 'No microphone found' : "Couldn't use the microphone", message };
};

export function useVoice(o: { ai: Ai; key: string; onText: (text: string) => void; onFault: (error: AppError | null) => void; onNotice: (text: string) => void; askQuestion: () => void }) {
  /** The person already agreed to send the audio to the chosen AI. */
  const [accepted, setAccepted] = useState(false);
  const [language, setLanguage] = useState<SpeechLanguage>('en');
  const [dictation, setDictation] = useState<DictationState>({ phase: 'off', reason: null });
  /** What dictation has understood of this recording so far. */
  const [alive, setAlive] = useState('');
  const lastAlive = useRef('');
  const dictating = useRef(false);
  const [voice, setVoice] = useState<VoiceState | null>(null);
  /** From 0 to 1. Shows that the right microphone is picking up sound. */
  const [volume, setVolume] = useState(0);
  /** Microphone and call for ChatGPT dictation. Claude's listens outside the screen. */
  const link = useRef<{ mic: Microphone; call?: PeerLink } | null>(null);
  const turn = useRef(0);
  const current = useRef(o);
  current.current = o;

  const dropLink = () => {
    link.current?.call?.turnOff();
    link.current?.mic.release();
    link.current = null;
  };

  const discard = useCallback(() => {
    turn.current++;
    dropLink();
    dictating.current = false;
    void api.cancelDictation();
    setAlive('');
    setVoice(null);
  }, []);

  const stop = useCallback(async (reason: string | null) => {
    if (!dictating.current) return;
    dictating.current = false;
    const mine = turn.current;
    link.current?.mic.silence();
    setVoice((v) => v && { ...v, phase: 'closing', startedAt: Date.now() });
    const r = await api.stopDictation();
    if (mine !== turn.current) return;
    turn.current++;
    dropLink();
    setAlive('');
    setVoice(null);
    // If the dictation program closed midway, what was already on screen counts.
    const text = r.ok ? r.data : r.error.kind === 'no_speech' ? '' : lastAlive.current;
    if (!text) return current.current.onFault(r.ok || !reason ? (r.ok ? null : r.error) : { ...r.error, message: reason });
    current.current.onText(text);
    if (reason) current.current.onNotice(reason);
  }, []);

  useEffect(() => {
    void api.voiceState().then((r) => {
      if (!r.ok) return;
      setAccepted(r.data.accepted);
      setLanguage(r.data.speech);
      setDictation(r.data.dictation);
    });
    return api.onDictation((e) => {
      if (e.kind === 'state') setDictation(e.state);
      else if (e.kind === 'stopped') void stop(e.reason);
      else if (dictating.current) setAlive((lastAlive.current = e.text));
    });
  }, [stop]);

  // Switching project, request or screen must not leave the microphone open.
  useEffect(() => discard, [o.key, discard]);

  /** Turns on the microphone and the call. Throws only when the problem is the microphone. */
  const startChatgpt = async (mine: number): Promise<Reply<string | null>> => {
    const mic = await openMicrophone(setVolume);
    // The permission may have taken a while: check that it's still the same request.
    if (mine !== turn.current) {
      mic.release();
      return { ok: true, data: null };
    }
    link.current = { mic };
    const dropped: Reply<null> = { ok: false, error: { kind: 'dictation', title: 'ChatGPT dictation failed', message: 'The connection to the voice service dropped.' } };
    let call: PeerLink;
    try {
      call = await turnOn(mic, () => void stop(dropped.error.message));
    } catch {
      return dropped;
    }
    if (mine !== turn.current) {
      call.turnOff();
      return dropped;
    }
    link.current = { mic, call };
    const r = await api.beginDictation('chatgpt', call.offer);
    if (!r.ok || mine !== turn.current) return r;
    try {
      await call.connectAccount(r.data ?? '');
      return r;
    } catch {
      if (mine === turn.current) void api.cancelDictation();
      return dropped;
    }
  };

  const speak = async () => {
    if (voice) return;
    if (!accepted) return current.current.askQuestion();
    const mine = ++turn.current;
    const { ai } = current.current;
    current.current.onFault(null);
    lastAlive.current = '';
    dictating.current = true;
    setVoice({ ai, phase: 'turningOn', startedAt: Date.now() });
    let failure: AppError | null = null;
    try {
      const r = await (ai === 'chatgpt' ? startChatgpt(mine) : api.beginDictation(ai));
      if (!r.ok) failure = r.error;
    } catch (e) {
      failure = microphoneError(e);
    }
    if (mine !== turn.current) return;
    if (!failure) return setVoice((v) => v && (v.phase === 'turningOn' ? { ...v, phase: 'listening', startedAt: Date.now() } : v));
    dictating.current = false;
    dropLink();
    setVoice(null);
    current.current.onFault(failure);
  };

  return {
    voice, volume, alive, acceptsVoice: accepted, spokenLanguage: language, dictation,
    async acceptVoice(yes: boolean) {
      const r = await api.acceptVoice(yes);
      if (r.ok) setAccepted(yes);
      else current.current.onFault(r.error);
    },
    async changeSpeechLanguage(next: SpeechLanguage) {
      const r = await api.changeSpeechLanguage(next);
      if (r.ok) setLanguage(next);
      else current.current.onFault(r.error);
    },
    speak: () => void speak(),
    stopSpeaking: () => void stop(null),
    cancelVoice: discard,
  };
}
