import { createHash, randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { validAnswer } from '../shared/confirmation';
import type { Archived, Choice, Draft, ItemAnswer } from '../shared/types';
import { writeAtomic } from './file';
import { Failure, reasonOf } from './errors';
import { interpretationSchema, isValid } from './schema';

const fresh = (request = ''): Draft => ({ id: randomUUID(), request, interpretation: null, extra: null, answers: {}, versions: [] });

function valid(v: Draft | null | undefined): v is Draft {
  return (
    typeof v?.id === 'string' && typeof v.request === 'string' && Array.isArray(v.versions) &&
    typeof v.answers === 'object' && v.answers !== null &&
    (v.interpretation === null || isValid(interpretationSchema, v.interpretation))
  );
}

/** Request in progress and history of each project, in userData. Every change goes to disk right away. */
export class Drafts {
  private readonly memory = new Map<string, Draft>();

  constructor(private readonly dir: string) {}

  private file(folder: string): string {
    return path.join(this.dir, `${createHash('sha256').update(folder.toLowerCase()).digest('hex').slice(0, 32)}.json`);
  }

  read(folder: string): Draft {
    const stored = this.memory.get(folder);
    if (stored) return stored;
    const file = this.file(folder);
    let draft: Draft | null = null;
    if (fs.existsSync(file)) {
      try {
        draft = (JSON.parse(fs.readFileSync(file, 'utf8')) as { draft: Draft | null }).draft;
      } catch {
        // Checked below.
      }
      // An unreadable file is set aside, not overwritten: it may hold recoverable answers.
      if (!valid(draft)) {
        draft = null;
        fs.renameSync(file, `${file}.${Date.now()}.unreadable`);
      }
    }
    const current = draft ?? fresh();
    this.memory.set(folder, current);
    return current;
  }

  write(folder: string, change: Partial<Draft>): Draft {
    const draft = { ...this.read(folder), ...change };
    // Memory changes before the disk: if the write fails, the open session loses nothing.
    this.memory.set(folder, draft);
    try {
      fs.mkdirSync(this.dir, { recursive: true });
      writeAtomic(this.file(folder), JSON.stringify({ folder, draft }));
    } catch (e) {
      throw new Failure('saving', `The app couldn't save your request to disk. ${reasonOf(e) ?? ''} Copy what you wrote before closing.`.replace('  ', ' '));
    }
    return draft;
  }

  writeRequest(folder: string, request: string): void {
    if (this.read(folder).interpretation) throw new Failure('other', 'Use "Edit my prompt" before changing the text.');
    this.write(folder, { request });
  }

  chooseTypes(folder: string, choice: Choice[]): void {
    if (this.read(folder).interpretation) throw new Failure('other', 'Use "Edit my prompt" before changing the text.');
    this.write(folder, { choice });
  }

  submitAnswers(folder: string, added: Record<string, ItemAnswer>): void {
    const current = this.read(folder);
    const cleaned = Object.entries(added).map(([id, r]) => {
      if (!validAnswer(current, id, r)) throw new Failure('other', "This answer doesn't belong to the current request. Open the project again.");
      return [id, r.text === undefined ? { value: r.value } : { value: r.value, text: r.text }] as const;
    });
    this.write(folder, { answers: { ...current.answers, ...Object.fromEntries(cleaned) } });
  }

  editPrompt(folder: string, text: string): void {
    const { versions } = this.read(folder);
    const last = versions.at(-1);
    if (last) this.write(folder, { versions: [...versions.slice(0, -1), { ...last, text }] });
  }

  /** Starts over with the same text or blank. The previous request, with its answers, goes to the history. */
  changeRequest(folder: string, keepText: boolean): Draft {
    const current = this.read(folder);
    if (current.interpretation || current.versions.length) this.archive(folder, current);
    // The type choice belongs to the request: a new request goes back to automatic.
    return this.write(folder, { ...fresh(keepText ? current.request : ''), choice: keepText ? current.choice : undefined, deliverables: undefined, facts: undefined });
  }

  /** Archived requests, from most recent to oldest. */
  history(folder: string): Archived[] {
    const seen = new Set([this.read(folder).id]);
    return this.historyLines(folder)
      .map((l) => l.item)
      .reverse()
      .filter((i): i is Archived => !!i && !seen.has(i.id) && !!seen.add(i.id));
  }

  /** Brings a request back. What was on screen goes to the history. */
  reopen(folder: string, id: string): Draft {
    const item = this.history(folder).find((i) => i.id === id);
    if (!item) throw new Failure('other', 'This request is no longer in the history.');
    const current = this.read(folder);
    if (current.request.trim()) this.archive(folder, current);
    const { request, choice, language, interpretation, deliverables, facts, extra, answers, versions } = item;
    const reopened = this.write(folder, { id, request, choice, language, interpretation, deliverables, facts, extra, answers, versions });
    // Last on purpose: a crash before this point leaves one copy too many, never one too few.
    this.remove(folder, id);
    return reopened;
  }

  remove(folder: string, id: string): void {
    const remaining = this.historyLines(folder).filter((l) => l.item?.id !== id);
    try {
      writeAtomic(this.historyFile(folder), remaining.map((l) => `${l.raw}\n`).join(''));
    } catch {
      throw new Failure('saving', "The app couldn't change the history. Nothing was deleted.");
    }
  }

  private historyFile(folder: string): string {
    return this.file(folder).replace(/\.json$/, '.history.jsonl');
  }

  /** An unreadable line keeps a null item and is preserved when rewriting. */
  private historyLines(folder: string): { raw: string; item: Archived | null }[] {
    const file = this.historyFile(folder);
    if (!fs.existsSync(file)) return [];
    return fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).map((raw) => {
      try {
        const item = JSON.parse(raw) as Archived;
        return { raw, item: valid(item) && typeof item.archivedAt === 'string' ? item : null };
      } catch {
        return { raw, item: null };
      }
    });
  }

  private archive(folder: string, draft: Draft): void {
    try {
      const line = JSON.stringify({ archivedAt: new Date().toISOString(), folder, ...draft });
      fs.mkdirSync(this.dir, { recursive: true });
      fs.appendFileSync(this.historyFile(folder), `${line}\n`, 'utf8');
    } catch {
      throw new Failure('saving', "The app couldn't save the current request to the history, so nothing was discarded.");
    }
  }
}
