import fs from 'node:fs';
import path from 'node:path';
import { afterEach } from 'vitest';
import { Dictation } from '../src/main/dictation';
import type { DictationEvent, SpeechLanguage } from '../src/shared/types';
import { tempFolder } from './support';

const openItems: Dictation[] = [];
afterEach(() => {
  for (const d of openItems.splice(0)) d.shutDown();
});

export function scenario(data: object, speech: SpeechLanguage = 'pt') {
  const dir = tempFolder();
  const mutate = (fresh: object) => fs.writeFileSync(path.join(dir, 'dictation.json'), JSON.stringify({ speech: '', ...fresh }));
  mutate(data);
  const events: DictationEvent[] = [];
  const dictation = new Dictation(() => ({ command: process.execPath, before: [path.join(import.meta.dirname, 'fakes/dictation.mjs'), dir] }), path.join(dir, 'session'), (e) => events.push(e), () => speech);
  openItems.push(dictation);
  const read = (name: string) => fs.readFileSync(path.join(dir, name), 'utf8');
  return { dictation, events, mutate, read, texts: () => events.flatMap((e) => (e.kind === 'text' ? [e.text] : [])) };
}
/** Reads on the simulator's screen whether the microphone is on. */
export const turnedOn = (d: Dictation) => (d as unknown as { text(): string }).text().includes('● REC');
export const alive = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};
