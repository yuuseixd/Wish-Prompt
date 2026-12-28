// Updates the installed app without reinstalling: replaces only the files that changed.
// Used by the app itself and by scripts/update.ts, which runs directly on Node.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const PRODUCT_NAME = 'Wish Prompt';
export const EXE = `${PRODUCT_NAME}.exe`;
const ASAR = path.join('resources', 'app.asar');
// Installed versions also read and write these names, so they can't change.
const NEW_FILES = '.atualizacao';
const PREVIOUS = '.anterior';
/** Complete new version, waiting for "Update now". Runs by itself to replace the files of the closed app. */
const READY_FOLDER = '.nova';
const MANIFEST_FILE = 'patch.json';
const FAILURE_FILE = 'falha.txt';
const KEY = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall';

export type FileManifest = { version: string; files: Record<string, string> };

const hash = (file: string) => createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const listFiles = (dir: string): string[] =>
  fs.readdirSync(dir, { recursive: true, withFileTypes: true }).filter((i) => i.isFile()).map((i) => path.relative(dir, path.join(i.parentPath, i.name)));

/** Reads the version from the package.json stored in app.asar. */
export function versionOf(folder: string): string {
  const asar = fs.readFileSync(path.join(folder, ASAR));
  const indexData = JSON.parse(asar.toString('utf8', 16, 16 + asar.readUInt32LE(12))) as { files: Record<string, { offset: string; size: number }> };
  const { offset, size } = indexData.files['package.json']!;
  const start = 8 + asar.readUInt32LE(4) + Number(offset);
  return (JSON.parse(asar.toString('utf8', start, start + size)) as { version: string }).version;
}

export function isNewer(a: string, b: string): boolean {
  const [x, y] = [a, b].map((v) => v.split('.').map(Number)) as [number[], number[]];
  const i = x.findIndex((n, k) => n !== y[k]);
  return i >= 0 && x[i]! > y[i]!;
}

export function prepareUpdate(origin: string): FileManifest {
  return { version: versionOf(origin), files: Object.fromEntries(listFiles(origin).map((f) => [f, hash(path.join(origin, f))])) };
}

function requireClosed(destination: string): void {
  try {
    // Windows doesn't allow writing to a running .exe.
    fs.closeSync(fs.openSync(path.join(destination, EXE), 'r+'));
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') throw new Error(`${PRODUCT_NAME} is not installed in ${destination}. Use the installer the first time.`);
    throw new Error(`${PRODUCT_NAME} is open. Close the app and try again. Nothing was changed.`);
  }
}

/** Swaps the given files into place. If one fails, puts all the previous ones back. */
function swap(destination: string, input: string, output: string, files: string[]): void {
  const done: (() => void)[] = [];
  const move = (from: string, to: string) => {
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.renameSync(from, to);
    done.push(() => fs.renameSync(to, from));
  };
  try {
    for (const f of files) {
      const current = path.join(destination, f);
      if (fs.existsSync(current)) move(current, path.join(output, f));
      if (fs.existsSync(path.join(input, f))) move(path.join(input, f), current);
    }
  } catch (e) {
    for (const undo of done.reverse()) undo();
    throw new Error(`Could not replace the files (${(e as Error).message}). The previous version was kept.`);
  }
}

export function applyUpdate(origin: string, list: FileManifest, destination: string): { from: string; to: string; swappedFiles: string[] } {
  requireClosed(destination);
  const from = versionOf(destination);
  const to = list.version;
  if (isNewer(from, to)) throw new Error(`The installed app (${from}) is newer than the patch (${to}). Nothing was changed.`);
  const swappedFiles = Object.keys(list.files).filter((f) => !fs.existsSync(path.join(destination, f)) || hash(path.join(destination, f)) !== list.files[f]);
  if (!swappedFiles.length) return { from, to, swappedFiles };

  const added = path.join(destination, NEW_FILES);
  fs.rmSync(added, { recursive: true, force: true });
  try {
    for (const f of swappedFiles) {
      fs.mkdirSync(path.dirname(path.join(added, f)), { recursive: true });
      fs.copyFileSync(path.join(origin, f), path.join(added, f));
      if (hash(path.join(added, f)) !== list.files[f]) throw new Error(`The patch is incomplete or was changed at ${f}. Create it again with "npm run patch". Nothing was changed.`);
    }
    const previous = path.join(destination, PREVIOUS);
    fs.rmSync(previous, { recursive: true, force: true });
    fs.mkdirSync(previous);
    swap(destination, added, previous, swappedFiles);
    fs.writeFileSync(path.join(previous, 'trocados.json'), JSON.stringify(swappedFiles));
  } finally {
    fs.rmSync(added, { recursive: true, force: true });
  }
  return { from, to, swappedFiles };
}

export function goBack(destination: string): { from: string; to: string } {
  const previous = path.join(destination, PREVIOUS);
  if (!fs.existsSync(path.join(previous, 'trocados.json'))) throw new Error('There is no previous version saved.');
  requireClosed(destination);
  const from = versionOf(destination);
  const output = path.join(destination, NEW_FILES);
  fs.rmSync(output, { recursive: true, force: true });
  swap(destination, previous, output, JSON.parse(fs.readFileSync(path.join(previous, 'trocados.json'), 'utf8')) as string[]);
  fs.rmSync(output, { recursive: true, force: true });
  fs.rmSync(previous, { recursive: true, force: true });
  return { from, to: versionOf(destination) };
}

/** The Windows app list shows the version recorded by the installer. */
export function recordVersion(destination: string, version: string): void {
  try {
    const output = execFileSync('reg', ['query', KEY, '/s', '/f', destination, '/d'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true });
    const key = output.split(/\r?\n/).find((l) => l.startsWith('HKEY_CURRENT_USER'))?.trim();
    if (!key) return;
    for (const [name, value] of [['DisplayVersion', version], ['DisplayName', `${PRODUCT_NAME} ${version}`]] as const) execFileSync('reg', ['add', key, '/v', name, '/d', value, '/f'], { stdio: 'ignore', windowsHide: true });
    // Windows caches icons. Without this, the shortcut may keep the old image.
    execFileSync(path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'ie4uinit.exe'), ['-show'], { stdio: 'ignore', windowsHide: true, timeout: 10_000 });
  } catch {
    console.log('Note: the Windows app list may keep showing the old version or icon.');
  }
}

export const readyFolder = (destination: string) => path.join(destination, READY_FOLDER);

/** Leaves the new version ready inside the app folder; the app then shows the alert. */
export function publish(origin: string, list: FileManifest, destination: string): void {
  if (!fs.existsSync(path.join(destination, EXE))) throw new Error(`${PRODUCT_NAME} is not installed in ${destination}. Use the installer the first time.`);
  const installedVersion = versionOf(destination);
  if (!isNewer(list.version, installedVersion)) throw new Error(`The installed app is already at version ${installedVersion}. Raise the version in package.json before creating the patch.`);
  // It only gets its final name once complete.
  const partial = path.join(destination, `${READY_FOLDER}-partial`);
  fs.rmSync(partial, { recursive: true, force: true });
  fs.cpSync(origin, partial, { recursive: true });
  fs.writeFileSync(path.join(partial, MANIFEST_FILE), JSON.stringify(list));
  fs.rmSync(readyFolder(destination), { recursive: true, force: true });
  fs.renameSync(partial, readyFolder(destination));
}

function readyManifest(destination: string): FileManifest | null {
  try {
    const list = JSON.parse(fs.readFileSync(path.join(readyFolder(destination), MANIFEST_FILE), 'utf8')) as FileManifest | null;
    // Up to version 0.19 the fields had other names. A version that old is no longer an update.
    return typeof list?.version === 'string' && typeof list.files === 'object' ? list : null;
  } catch {
    return null;
  }
}

/** Ready version newer than the current one, with the reason if the last attempt failed. */
export function available(destination: string, current: string): { version: string; failure: string | null } | null {
  const list = readyManifest(destination);
  if (!list || !isNewer(list.version, current)) return null;
  const failure = path.join(readyFolder(destination), FAILURE_FILE);
  return { version: list.version, failure: fs.existsSync(failure) ? fs.readFileSync(failure, 'utf8') : null };
}

/** Runs in the new version while the old app closes. Returns whether the swap worked. */
export function applyReady(destination: string, waitMs = 30_000): boolean {
  const readyVersion = readyFolder(destination);
  fs.rmSync(path.join(readyVersion, FAILURE_FILE), { force: true });
  try {
    const list = readyManifest(destination);
    if (!list) throw new Error('The update files were not found.');
    for (const end = Date.now() + waitMs; ; Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 200)) {
      try {
        requireClosed(destination);
        break;
      } catch (e) {
        if (Date.now() >= end) throw e;
      }
    }
    applyUpdate(readyVersion, list, destination);
    recordVersion(destination, list.version);
    return true;
  } catch (e) {
    fs.writeFileSync(path.join(readyVersion, FAILURE_FILE), (e as Error).message);
    return false;
  }
}
