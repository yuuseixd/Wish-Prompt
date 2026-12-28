import fs from 'node:fs';
import path from 'node:path';
import type { Project, RecentProject } from '../shared/types';
import { writeAtomic } from './file';

const valid = (v: RecentProject | null) =>
  typeof v?.folder === 'string' && typeof v.name === 'string' && (v.analyzedAt === null || typeof v.analyzedAt === 'string');

const MAX_NAME = 80;

/** Projects already opened, from most recent to oldest. */
export class Projects {
  private readonly file: string;
  private readonly namesFile: string;

  constructor(dir: string) {
    this.file = path.join(dir, 'projects.json');
    this.namesFile = path.join(dir, 'names.json');
  }

  /** With the name the person gave, when they gave one. */
  list(): RecentProject[] {
    const given = this.givenNames();
    return this.storedList().map((p) => ({ ...p, name: given[p.folder] ?? p.name }));
  }

  givenNameOf(folder: string): string | undefined {
    return this.givenNames()[folder];
  }

  /** Only changes what the app shows. Empty goes back to the automatic name. */
  rename(folder: string, name: string): void {
    const { [folder]: _old, ...others } = this.givenNames();
    const fresh = name.replace(/\s+/g, ' ').trim().slice(0, MAX_NAME);
    writeAtomic(this.namesFile, JSON.stringify(fresh ? { ...others, [folder]: fresh } : others));
  }

  private givenNames(): Record<string, string> {
    try {
      const stored = JSON.parse(fs.readFileSync(this.namesFile, 'utf8')) as Record<string, unknown> | null;
      return Object.fromEntries(Object.entries(stored ?? {}).filter((e): e is [string, string] => typeof e[1] === 'string' && e[1] !== ''));
    } catch {
      return {};
    }
  }

  private storedList(): RecentProject[] {
    try {
      const list = JSON.parse(fs.readFileSync(this.file, 'utf8')) as RecentProject[];
      return Array.isArray(list) ? list.filter(valid) : [];
    } catch {
      return [];
    }
  }

  register({ folder, name, context }: Pick<Project, 'folder' | 'name' | 'context'>): void {
    this.write([{ folder, name, analyzedAt: context?.analyzedAt ?? null }, ...this.storedList().filter((p) => p.folder !== folder)]);
  }

  /** Removes only from the list. The context, the request, the history and the given name are kept. */
  forget(folder: string): void {
    this.write(this.storedList().filter((p) => p.folder !== folder));
  }

  private write(list: RecentProject[]): void {
    writeAtomic(this.file, JSON.stringify(list));
  }
}
