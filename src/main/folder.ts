import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Failure } from './errors';

/** Accepts the path the way Windows usually copies it: with quotes, spaces around it and a trailing slash. */
export function normalizeFolder(input: string): string {
  const clean = input.trim().replace(/^["']+|["']+$/g, '').trim();
  if (!clean) throw new Failure('folder', 'Paste the folder path or use "Choose folder".');
  if (!path.isAbsolute(clean)) {
    throw new Failure('folder', 'Use the full path, such as C:\\Projects\\my-store.');
  }
  const folder = path.resolve(clean);
  let info: fs.Stats;
  try {
    info = fs.statSync(folder);
  } catch (e) {
    const denied = ['EACCES', 'EPERM'].includes((e as NodeJS.ErrnoException).code ?? '');
    throw new Failure('folder', (denied ? `Windows denied access to ${folder}.` : `The folder doesn't exist: ${folder}`));
  }
  if (!info.isDirectory()) throw new Failure('folder', `This path is a file, not a folder: ${folder}`);
  // Resolves folder links and letter case, so the broad-folder warning can't be bypassed.
  const real = fs.realpathSync.native(folder);
  // Mapped network drive: keep the letter, because Claude Code refuses to read \\server paths.
  return real.startsWith('\\\\') ? folder : real;
}

export function broadFolderWarning(folder: string, home = os.homedir(), env: NodeJS.ProcessEnv = process.env): string | null {
  const same = (a: string, b: string) => path.relative(a, b) === '';
  const contains = (parent: string, child: string) => {
    const r = path.relative(parent, child);
    return r === '' || (!r.startsWith('..') && !path.isAbsolute(r));
  };
  if (same(folder, path.parse(folder).root)) return 'This is the root of the drive.';
  if (same(folder, home)) return 'This is your user folder, with documents and personal files.';
  if (contains(folder, home)) return 'This folder holds the files of every user on this PC.';
  const personal = ['Desktop', 'Documents', 'Downloads', 'AppData'].map((n) => path.join(home, n));
  if (env.OneDrive) personal.push(env.OneDrive, path.join(env.OneDrive, 'Desktop'), path.join(env.OneDrive, 'Documents'));
  if (personal.some((p) => same(folder, p))) return 'This folder usually holds many personal files and several projects.';
  const system = [env.SystemRoot, env.ProgramFiles, env['ProgramFiles(x86)'], env.ProgramData].filter((p): p is string => !!p);
  if (system.some((p) => contains(p, folder))) return 'This folder belongs to Windows or to installed programs.';
  return null;
}
