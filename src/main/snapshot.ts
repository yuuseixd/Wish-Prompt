import { execFile, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import type { AnalysisState, Change } from '../shared/types';
import { isSensitive } from './sensitive';
import { CHANGE } from './config';
import { isManifest, readManifest, majorVersion, type Manifest } from './manifests';

/** Size, date and content hash. No hash for large or sensitive files. */
type ProjectFile = [size: number, modified: number, hash?: string];

/** How the project was when the analysis started. */
export interface Snapshot {
  version: 1;
  withGit: boolean;
  files: Record<string, ProjectFile>;
  /** Folders of the first levels, including empty ones. */
  folders: string[];
  manifests: Record<string, Manifest>;
}

const BATCH = 48;
const MAX_READ = 512 * 1024;

const nameOf = (filePath: string) => filePath.slice(filePath.lastIndexOf('/') + 1);
const parentOf = (filePath: string) => filePath.slice(0, Math.max(0, filePath.lastIndexOf('/')));
const ignoredFolder = (name: string) => CHANGE.ignoredFolders.includes(name.toLowerCase());
const isIgnored = (filePath: string) => {
  const parts = filePath.split('/');
  const name = parts.pop()!;
  return parts.some(ignoredFolder) || CHANGE.ignoredFiles.some((p) => p.test(name));
};
const isConfig = (filePath: string) => CHANGE.buildConfig.some((p) => p.test(nameOf(filePath)));

async function inBatches<T, R>(items: T[], task: (item: T) => Promise<R>): Promise<R[]> {
  const output: R[] = [];
  for (let i = 0; i < items.length; i += BATCH) output.push(...(await Promise.all(items.slice(i, i + BATCH).map(task))));
  return output;
}

// fsmonitor is turned off because the project's .git/config could run a program through it.
const gitArgs = (folder: string, args: string[]) => ['-c', 'core.fsmonitor=false', '-C', folder, ...args];
// Outside the project folder: Windows looks for git.exe in the current directory first.
const gitOptions = () => ({ cwd: path.dirname(process.execPath), env: { ...process.env, GIT_OPTIONAL_LOCKS: '0' }, windowsHide: true, timeout: 20_000 });

function listWithGit(folder: string): Promise<string[] | null> {
  return new Promise((resolve) => {
    execFile('git', gitArgs(folder, ['ls-files', '-co', '--exclude-standard', '-z']), { ...gitOptions(), maxBuffer: 128 * 1024 * 1024 }, (error, output) =>
      resolve(error ? null : output.split('\0').filter(Boolean)),
    );
  });
}

function ignoredByGit(folder: string, filePaths: string[]): Promise<Set<string>> {
  return new Promise((resolve) => {
    const p = spawn('git', gitArgs(folder, ['check-ignore', '--stdin', '-z']), { ...gitOptions(), stdio: ['pipe', 'pipe', 'ignore'] });
    let output = '';
    p.stdout.setEncoding('utf8').on('data', (d: string) => { output += d; });
    p.on('error', () => resolve(new Set()));
    p.on('close', () => resolve(new Set(output.split('\0').filter(Boolean))));
    p.stdin.on('error', () => {});
    p.stdin.end(filePaths.join('\0'));
  });
}

async function walk(folder: string): Promise<string[]> {
  const items = await fs.readdir(folder, { withFileTypes: true }).catch(() => []);
  const parts = await Promise.all(
    items.map(async (i) => {
      if (i.isFile()) return [i.name];
      if (!i.isDirectory() || ignoredFolder(i.name)) return [];
      return (await walk(path.join(folder, i.name))).map((f) => `${i.name}/${f}`);
    }),
  );
  return parts.flat();
}

async function listFiles(folder: string, depth = 0): Promise<{ files: string[]; withGit: boolean }> {
  const fromGit = await listWithGit(folder);
  if (!fromGit?.length) return { files: await walk(folder), withGit: false };
  // A repository inside the project: Git returns only its folder.
  const files = await inBatches([...new Set(fromGit)].filter((f) => !isIgnored(f)), async (f) => {
    if (depth >= 3 || !(await fs.lstat(path.join(folder, f)).catch(() => null))?.isDirectory()) return [f];
    const rootDir = f.replace(/\/$/, '');
    return (await listFiles(path.join(folder, rootDir), depth + 1)).files.map((x) => `${rootDir}/${x}`);
  });
  return { files: files.flat(), withGit: true };
}

async function listFolders(folder: string, prefix = '', depth = 1): Promise<string[]> {
  const items = await fs.readdir(path.join(folder, prefix), { withFileTypes: true }).catch(() => []);
  const fromHere = items.filter((i) => i.isDirectory() && !ignoredFolder(i.name)).map((i) => `${prefix}${i.name}`);
  if (depth >= CHANGE.folderLevels) return fromHere;
  return [...fromHere, ...(await Promise.all(fromHere.map((p) => listFolders(folder, `${p}/`, depth + 1)))).flat()];
}

/** Every folder that contains the given files. */
function foldersOf(files: Iterable<string>): Set<string> {
  const folders = new Set<string>();
  for (const f of files) for (let p = parentOf(f); p && !folders.has(p); p = parentOf(p)) folders.add(p);
  return folders;
}

async function readProjectFile(folder: string, filePath: string, previous?: ProjectFile): Promise<ProjectFile | null> {
  const complete = path.join(folder, filePath);
  const info = await fs.lstat(complete).catch(() => null);
  if (!info || info.isDirectory()) return null;
  const modified = Math.floor(info.mtimeMs);
  if (previous && previous[0] === info.size && previous[1] === modified) return previous;
  if (!info.isFile() || info.size > MAX_READ || isSensitive(nameOf(filePath))) return [info.size, modified];
  const content = await fs.readFile(complete, 'latin1').catch(() => null);
  if (content === null) return [info.size, modified];
  // Changing only line endings is not an edit.
  return [info.size, modified, createHash('sha256').update(content.replaceAll('\r\n', '\n'), 'latin1').digest('hex').slice(0, 16)];
}

/** Reads the project without freezing the screen. With a previous snapshot, rereads only what changed size or date. */
export async function takeSnapshot(folder: string, previous?: Snapshot): Promise<Snapshot> {
  // An unreachable folder is an error, not an empty project.
  await fs.readdir(folder);
  const [{ files: filePaths, withGit }, all] = await Promise.all([listFiles(folder), listFolders(folder)]);
  const readFiles = await inBatches(filePaths.filter((c) => !isIgnored(c)).sort(), async (c) => [c, await readProjectFile(folder, c, previous?.files[c])] as const);
  const files = Object.fromEntries(readFiles.filter((l): l is readonly [string, ProjectFile] => l[1] !== null));
  const withFiles = foldersOf(Object.keys(files));
  const withoutFiles = all.filter((p) => !withFiles.has(p));
  const outside = withGit && withoutFiles.length ? await ignoredByGit(folder, withoutFiles) : new Set<string>();
  const manifests = await inBatches(Object.keys(files).filter((c) => isManifest(nameOf(c))), async (c) => {
    const text = await fs.readFile(path.join(folder, c), 'utf8').catch(() => null);
    return [c, text === null ? null : readManifest(nameOf(c), text)] as const;
  });
  return {
    version: 1,
    withGit,
    files,
    folders: all.filter((p) => !outside.has(p) && !outside.has(parentOf(p))).sort(),
    manifests: Object.fromEntries(manifests.filter((m): m is readonly [string, Manifest] => m[1] !== null)),
  };
}

const same = (a: ProjectFile, b: ProjectFile) => (a[2] && b[2] ? a[2] === b[2] : a[0] === b[0] && a[1] === b[1]);

/** Files that vanished and reappeared at another path with the same content. */
function findMoved(base: Snapshot, current: Snapshot, removed: string[], created: string[]): Map<string, string> {
  const key = (a: ProjectFile) => (a[0] === 0 ? null : (a[2] ?? `${a[0]}/${a[1]}`));
  const byContent = new Map<string, string[]>();
  for (const c of created) {
    const k = key(current.files[c]!);
    if (k) byContent.set(k, [...(byContent.get(k) ?? []), c]);
  }
  const moved = new Map<string, string>();
  for (const r of removed) {
    const candidates = byContent.get(key(base.files[r]!) ?? '') ?? [];
    const i = Math.max(0, candidates.findIndex((c) => nameOf(c) === nameOf(r)));
    if (candidates[i]) moved.set(r, candidates.splice(i, 1)[0]!);
  }
  return moved;
}

function compareFolders(base: string[], current: string[], moved: Map<string, string>): { changes: Change[]; citable: Set<string> } {
  const removed = base.filter((p) => !current.includes(p));
  const created = current.filter((p) => !base.includes(p));
  const renamed = new Map<string, string>();
  for (const from of removed) {
    for (const [before, after] of moved) {
      const rest = before.startsWith(`${from}/`) ? before.slice(from.length) : null;
      const to = rest && after.endsWith(rest) ? after.slice(0, -rest.length) : null;
      if (to && created.includes(to)) {
        renamed.set(from, to);
        break;
      }
    }
  }
  const destinations = new Set(renamed.values());
  // The parent folder already tells the story of the ones inside.
  const top = (list: string[]) => list.filter((p) => !list.includes(parentOf(p)));
  return {
    changes: [
      ...top([...renamed.keys()]).map((from) => ({ kind: 'folder' as const, text: `Renamed: ${from} to ${renamed.get(from)!}` })),
      ...top(created).filter((p) => !destinations.has(p)).map((p) => ({ kind: 'folder' as const, text: `Created: ${p}` })),
      ...top(removed).filter((p) => !renamed.has(p)).map((p) => ({ kind: 'folder' as const, text: `Removed: ${p}` })),
    ],
    citable: new Set(removed),
  };
}

function compareManifest(file: string, a: Manifest, b: Manifest): Change[] {
  const changes: Change[] = [];
  const compare = (kind: Change['kind'], x: Record<string, string>, y: Record<string, string>, changed: (from: string, to: string) => boolean) => {
    const at = (v: string) => (v && kind === 'dependency' ? ` ${v}` : '');
    for (const n of Object.keys(y)) if (!Object.hasOwn(x, n)) changes.push({ kind, text: `Added: ${n + at(y[n]!)} (${file})` });
    for (const n of Object.keys(x)) if (!Object.hasOwn(y, n)) changes.push({ kind, text: `Removed: ${n + at(x[n]!)} (${file})` });
    for (const n of Object.keys(x)) if (Object.hasOwn(y, n) && changed(x[n]!, y[n]!)) changes.push({ kind, text: `Changed: ${n}, from ${x[n] || 'no version'} to ${y[n] || 'no version'} (${file})` });
  };
  compare('dependency', a.dependencies, b.dependencies, (from, to) => majorVersion(from) !== majorVersion(to));
  compare('command', a.commands, b.commands, (from, to) => from !== to);
  compare('entry', a.entry_points, b.entry_points, (from, to) => from !== to);
  return changes;
}

/** The path appears whole in the text, not as a piece of another one. */
export function cited(text: string, filePath: string): boolean {
  for (let i = text.indexOf(filePath); i >= 0; i = text.indexOf(filePath, i + 1)) {
    const before = /[\p{L}\d_/.-]$/u.test(text.slice(Math.max(0, i - 2), i));
    const after = /^([\p{L}\d_-]|\.[\p{L}\d]|\/[\p{L}\d_.-])/u.test(text.slice(i + filePath.length, i + filePath.length + 2));
    if (!before && !after) return true;
  }
  return false;
}

/** Compares with the snapshot of the last analysis. Doesn't call Claude. */
export async function compare(folder: string, base: Snapshot, markdown: string): Promise<AnalysisState> {
  const current = await takeSnapshot(folder, base);
  // Git used to answer and stopped: without it, ignored files would look new.
  if (base.withGit && !current.withGit && (await fs.stat(path.join(folder, '.git')).catch(() => null))) throw new Error('git unavailable');

  const vanished = Object.keys(base.files).filter((f) => !current.files[f]);
  // Still on disk: it became ignored, it wasn't removed.
  const onDisk = new Set((await inBatches(vanished, async (f) => ((await fs.lstat(path.join(folder, f)).catch(() => null)) ? f : ''))).filter(Boolean));
  const removed = vanished.filter((f) => !onDisk.has(f));
  const created = Object.keys(current.files).filter((f) => !base.files[f]);
  const edited = Object.keys(base.files).filter((f) => current.files[f] && !same(base.files[f]!, current.files[f]!));
  const moved = findMoved(base, current, removed, created);
  const destinations = new Set(moved.values());
  const removedOnly = removed.filter((f) => !moved.has(f));
  const createdOnly = created.filter((f) => !destinations.has(f));

  const stillExist = await inBatches(base.folders.filter((p) => !current.folders.includes(p)), async (p) => ((await fs.stat(path.join(folder, p)).catch(() => null)) ? p : ''));
  const folders = compareFolders(base.folders.filter((p) => !stillExist.includes(p)), current.folders, moved);
  const changes = [...folders.changes];

  for (const [file, before] of Object.entries(base.manifests)) {
    const now = moved.get(file) ?? file;
    if (current.manifests[now]) changes.push(...compareManifest(now, before, current.manifests[now]));
    else if (removedOnly.includes(file)) changes.push({ kind: 'dependency', text: `Dependency file removed: ${file}` });
  }
  for (const file of createdOnly) if (current.manifests[file]) changes.push({ kind: 'dependency', text: `Dependency file created: ${file}` });

  const fromConfig = (list: string[], verb: string) => list.filter(isConfig).map((f): Change => ({ kind: 'buildConfig', text: `${verb}: ${f}` }));
  changes.push(...fromConfig(edited, 'Changed'), ...fromConfig(createdOnly, 'Created'), ...fromConfig(removedOnly, 'Removed'));

  const text = markdown.replaceAll('\\', '/').replace(/(^|[^\p{L}\d_/.-])\.\//gu, '$1');
  for (const f of removed) {
    if (cited(text, f)) changes.push({ kind: 'mentioned', text: moved.has(f) ? `Moved: ${f} to ${moved.get(f)!}` : `Missing: ${f}` });
  }
  const currentFolders = new Set([...foldersOf(Object.keys(current.files)), ...current.folders]);
  for (const p of foldersOf(removed)) {
    // A name without a slash may be an ordinary word in the text.
    if (p.includes('/') && !currentFolders.has(p) && !folders.citable.has(p) && cited(text, p)) changes.push({ kind: 'mentioned', text: `Missing: ${p}` });
  }

  const total = Object.keys(base.files).length - onDisk.size;
  const touched = createdOnly.length + removed.length;
  if (touched / Math.max(1, total) > CHANGE.fileLimit) {
    changes.push({
      kind: 'fileCount',
      text: `${touched} of ${total} files created, removed or moved`,
      details: [...createdOnly.map((f) => `Created: ${f}`), ...removedOnly.map((f) => `Removed: ${f}`), ...[...moved].map(([from, to]) => `Moved: ${from} to ${to}`)],
    });
  }
  return { state: changes.length ? 'changed' : 'up_to_date', changes, edited: edited.length, others: touched };
}

/** Runs one of the app's own writes and records it in the snapshot, without hiding earlier edits to the same file. */
export async function recordWrite(folder: string, base: Snapshot, filePath: string, writeFile: () => void): Promise<Snapshot> {
  const before = await readProjectFile(folder, filePath);
  writeFile();
  const stored = base.files[filePath];
  const upToDate = before && stored ? same(before, stored) : !before && !stored;
  const after = await readProjectFile(folder, filePath);
  return upToDate && after ? { ...base, files: { ...base.files, [filePath]: after } } : base;
}
