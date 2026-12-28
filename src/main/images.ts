import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import { itemsOf, textOf, valueFor } from '../shared/confirmation';
import { NO_PROJECT, type Draft } from '../shared/types';
import { Failure, reasonOf } from './errors';

const FORMAT = /\.(png|jpe?g|webp)$/i;
const CITED = /[^\s"'`<>()[\]{}|*,;]+\.(?:png|jpe?g|webp)(?!\.?\w)/gi;
const MAX_BYTES = 30 * 1024 * 1024;

/** Project image that goes with the prompt. The number is the order in which the prompt mentions it. */
export interface PromptImage {
  number: number;
  /** Relative to the project folder, with forward slashes. */
  filePath: string;
  file: string;
}

/** Relative path of something that exists inside the project, or null. */
export function pathInProject(folder: string, filePath: string): string | null {
  if (folder === NO_PROJECT) return null;
  const relativePath = path.relative(folder, path.resolve(folder, filePath));
  if (!relativePath || relativePath.startsWith('..') || path.isAbsolute(relativePath) || !fs.existsSync(path.join(folder, relativePath))) return null;
  return relativePath;
}

function looksLikeImage(file: string): boolean {
  const { size } = fs.statSync(file);
  if (!size || size > MAX_BYTES) return false;
  const start = Buffer.alloc(12);
  const f = fs.openSync(file, 'r');
  try {
    fs.readSync(f, start, 0, 12, 0);
  } finally {
    fs.closeSync(f);
  }
  const hex = start.toString('hex');
  return hex.startsWith('89504e47') || hex.startsWith('ffd8ff') || (start.toString('latin1', 0, 4) === 'RIFF' && start.toString('latin1', 8, 12) === 'WEBP');
}

/** The path comes from the AI or from the prompt text, so everything is checked on disk at every use. */
function check(folder: string, filePath: string): Omit<PromptImage, 'number'> | null {
  try {
    const relativePath = FORMAT.test(filePath) ? pathInProject(folder, filePath) : null;
    if (!relativePath) return null;
    // A link inside the project may point outside it.
    const file = fs.realpathSync.native(path.join(folder, relativePath));
    const real = path.relative(fs.realpathSync.native(folder), file);
    if (real.startsWith('..') || path.isAbsolute(real) || !FORMAT.test(file) || !looksLikeImage(file)) return null;
    return { filePath: relativePath.replaceAll('\\', '/'), file };
  } catch {
    return null;
  }
}

/** Images of the last version: the ones the AI listed and the ones the prompt text mentions, without repeats. */
export function promptImages(folder: string, r: Draft): PromptImage[] {
  const version = r.versions.at(-1);
  if (!version || folder === NO_PROJECT) return [];
  const prompt = version.prompt.replaceAll('\\', '/');
  const answered = { ...r, answers: version.answers };
  const refused = itemsOf(answered).filter((i) => valueFor(answered, i) === '').map((i) => textOf(answered, i).toLowerCase());
  const name = (c: string) => path.basename(c).toLowerCase();
  // An image from a refused item only goes along if the prompt itself mentions it.
  const listed = (version.images ?? []).map((c) => (!prompt.includes(c.replaceAll('\\', '/')) && refused.some((t) => t.includes(name(c))) ? '' : c));
  // The relevant files cover names with spaces, which the text search doesn't recognize.
  const cited = [...(r.interpretation?.relevant_files ?? []).map((c) => c.replaceAll('\\', '/')).filter((c) => prompt.includes(c)), ...(prompt.match(CITED) ?? [])]
    .sort((a, b) => prompt.indexOf(a) - prompt.indexOf(b));

  const found: PromptImage[] = [];
  const include = (filePath: string, number: number) => {
    const image = check(folder, filePath);
    if (!image || found.some((a) => a.file.toLowerCase() === image.file.toLowerCase())) return false;
    found.push({ number, ...image });
    return true;
  };
  // The prompt may say "attachment 2": the number follows the AI's list even if one of its images doesn't exist.
  listed.forEach((c, i) => include(c, i + 1));
  let nextOne = listed.length + 1;
  for (const c of cited) if (include(c, nextOne)) nextOne++;
  return found;
}

/** Copies the chosen ones to the app folder, with the number in front. The originals aren't touched. */
export function copyImages(destination: string, images: PromptImage[]): string[] {
  if (!images.length) throw new Failure('images', 'Select at least one image that still exists in the project.');
  try {
    fs.mkdirSync(destination, { recursive: true });
    const names = images.map((i) => `${i.number}-${path.basename(i.filePath)}`);
    // Leftovers from an earlier choice would go along with the new ones.
    for (const old of fs.readdirSync(destination)) if (!names.includes(old)) fs.rmSync(path.join(destination, old), { recursive: true, force: true });
    return images.map((image, n) => {
      const copy = path.join(destination, names[n]!);
      fs.copyFileSync(image.file, copy);
      return copy;
    });
  } catch (e) {
    throw new Failure('images', `The app couldn't copy the project images. ${reasonOf(e) ?? ''} The originals weren't changed.`.replace('  ', ' '));
  }
}

/**
 * Puts the files on the clipboard, like Ctrl+C in Explorer. Electron can only copy text and a single image.
 * The paths go through an environment variable, separated by a character Windows forbids in names: nothing from the project enters the command.
 */
export async function putOnClipboard(files: string[]): Promise<void> {
  const rootDir = process.env.SystemRoot ?? 'C:\\Windows';
  try {
    await promisify(execFile)(
      path.join(rootDir, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'),
      ['-NoProfile', '-NonInteractive', '-Command', "$ErrorActionPreference = 'Stop'; Set-Clipboard -LiteralPath $env:WISH_PROMPT_IMAGES.Split('|')"],
      { env: { SystemRoot: rootDir, WISH_PROMPT_IMAGES: files.join('|') }, shell: false, timeout: 15_000, windowsHide: true },
    );
  } catch {
    throw new Failure('images', "Windows didn't allow the images to be copied. Try again, drag the thumbnails, or open the folder with the copies.");
  }
}
