import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';
import { applyUpdate, applyReady, available, isNewer, readyFolder, prepareUpdate, publish, versionOf, goBack } from '../src/main/update';
import { tempFolder } from './support';

afterEach(() => vi.restoreAllMocks());

const EXE = 'Wish Prompt.exe';
function writeFile(folder: string, files: Record<string, string | Buffer>) {
  for (const [name, content] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(folder, name)), { recursive: true });
    fs.writeFileSync(path.join(folder, name), content);
  }
}
/** Same format as app.asar: an index with its size first, followed by the files. */
function asar(version: string): Buffer {
  const packageData = JSON.stringify({ version });
  const indexData = Buffer.from(JSON.stringify({ files: { 'package.json': { size: packageData.length, offset: '0' } } }));
  const header = Buffer.alloc(16);
  [4, indexData.length + 8, indexData.length + 4, indexData.length].forEach((n, i) => header.writeUInt32LE(n, i * 4));
  return Buffer.concat([header, indexData, Buffer.from(packageData)]);
}
function scenario(from = '0.1.0', to = '0.2.1') {
  const [origin, destination] = [tempFolder('new'), tempFolder('installed')];
  writeFile(destination, { [EXE]: 'old exe', 'resources/app.asar': asar(from), 'same.dll': 'dll', 'Uninstall.exe': 'uninstaller' });
  writeFile(origin, { [EXE]: 'new exe', 'resources/app.asar': asar(to), 'same.dll': 'dll', 'locales/new.pak': 'n' });
  return { origin, destination, list: prepareUpdate(origin) };
}
const snapshot = (folder: string) =>
  Object.fromEntries(fs.readdirSync(folder, { recursive: true, withFileTypes: true }).filter((i) => i.isFile()).map((i) => path.join(i.parentPath, i.name)).map((f) => [path.relative(folder, f), fs.readFileSync(f, 'latin1')]));

it('replaces only what changed and keeps the rest of the installation', () => {
  const { origin, destination, list } = scenario();
  const { swappedFiles, ...versions } = applyUpdate(origin, list, destination);
  expect(versions).toEqual({ from: '0.1.0', to: '0.2.1' });
  expect(swappedFiles.sort()).toEqual([EXE, path.join('locales', 'new.pak'), path.join('resources', 'app.asar')].sort());
  expect(versionOf(destination)).toBe('0.2.1');
  expect(fs.readFileSync(path.join(destination, 'Uninstall.exe'), 'utf8')).toBe('uninstaller');
  expect(fs.existsSync(path.join(destination, '.atualizacao'))).toBe(false);
  expect(applyUpdate(origin, list, destination).swappedFiles).toEqual([]);
});

it('goes back to the previous version exactly as it was', () => {
  const { origin, destination, list } = scenario();
  const before = snapshot(destination);
  applyUpdate(origin, list, destination);
  expect(goBack(destination)).toEqual({ from: '0.2.1', to: '0.1.0' });
  expect(snapshot(destination)).toEqual(before);
  expect(() => goBack(destination)).toThrow('There is no previous version');
});

it('if one replacement fails midway, nothing changes', () => {
  const { origin, destination, list } = scenario();
  const before = snapshot(destination);
  const original = fs.renameSync;
  let times = 0;
  vi.spyOn(fs, 'renameSync').mockImplementation((from, to) => {
    if (++times === 4) throw new Error('disk full');
    original(from, to);
  });
  expect(() => applyUpdate(origin, list, destination)).toThrow('The previous version was kept');
  vi.restoreAllMocks();
  fs.rmSync(path.join(destination, '.anterior'), { recursive: true, force: true });
  expect(snapshot(destination)).toEqual(before);
});

it('refuses an incomplete patch, an older version and an app that is not installed', () => {
  const { origin, destination, list } = scenario();
  const before = snapshot(destination);
  fs.writeFileSync(path.join(origin, EXE), 'truncated');
  expect(() => applyUpdate(origin, list, destination)).toThrow('incomplete or was changed');
  expect(() => applyUpdate(origin, { ...list, version: '0.0.9' }, destination)).toThrow('newer than the patch');
  expect(snapshot(destination)).toEqual(before);
  expect(() => applyUpdate(origin, list, tempFolder('empty'))).toThrow('is not installed');
});

it('with the app open, asks to close it and changes nothing', async () => {
  const { origin, destination, list } = scenario();
  fs.copyFileSync(process.execPath, path.join(destination, EXE));
  const app = spawn(path.join(destination, EXE), ['-e', 'console.log(1); setInterval(() => {}, 1000)']);
  await new Promise((r) => app.stdout.once('data', r));
  try {
    expect(() => applyUpdate(origin, list, destination)).toThrow('is open');
    expect(versionOf(destination)).toBe('0.1.0');
  } finally {
    const exited = new Promise((r) => app.once('exit', r));
    app.kill();
    await exited;
  }
});

it('publishes the version, the app finds and applies it; the same version raises no alert', () => {
  const { origin, destination, list } = scenario();
  expect(available(destination, '0.1.0')).toBeNull();
  publish(origin, list, destination);
  expect(versionOf(destination)).toBe('0.1.0');
  expect(available(destination, '0.1.0')).toEqual({ version: '0.2.1', failure: null });
  expect(applyReady(destination, 0)).toBe(true);
  expect(versionOf(destination)).toBe('0.2.1');
  expect(available(destination, '0.2.1')).toBeNull();
  expect(() => publish(origin, list, destination)).toThrow('already at version 0.2.1');
});

it('a failed update keeps the current version, saves the reason and can be repeated', () => {
  const { origin, destination, list } = scenario();
  publish(origin, list, destination);
  const fresh = path.join(readyFolder(destination), EXE);
  fs.writeFileSync(fresh, 'truncated');
  expect(applyReady(destination, 0)).toBe(false);
  expect(versionOf(destination)).toBe('0.1.0');
  expect(available(destination, '0.1.0')?.failure).toContain('incomplete or was changed');
  fs.writeFileSync(fresh, 'new exe');
  expect(applyReady(destination, 0)).toBe(true);
  expect(versionOf(destination)).toBe('0.2.1');
});

it('waits for the old app to finish closing', async () => {
  const { origin, destination, list } = scenario();
  publish(origin, list, destination);
  fs.copyFileSync(process.execPath, path.join(destination, EXE));
  const app = spawn(path.join(destination, EXE), ['-e', 'console.log(1); setTimeout(() => {}, 1000)']);
  await new Promise((r) => app.stdout.once('data', r));
  expect(applyReady(destination, 10_000)).toBe(true);
  expect(versionOf(destination)).toBe('0.2.1');
});

it.each([['0.2.0', '0.1.9', true], ['0.10.0', '0.9.0', true], ['0.2.0', '0.2.0', false], ['0.1.0', '0.2.0', false]])('%s is newer than %s: %s', (a, b, expectedValue) => {
  expect(isNewer(a, b)).toBe(expectedValue);
});
