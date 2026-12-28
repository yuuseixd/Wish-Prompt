// Looks for a new version in the GitHub Releases and downloads the installer.
// It only counts if signed with the author's key, which is not on GitHub: whoever breaks into the account can't deliver another program.
import { createHash, sign, verify, type KeyLike } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { isNewer } from './update.ts';

export interface Source {
  address: string;
  key: string;
}

/** Changing the key leaves whoever already has the app without the next versions. */
export const OFFICIAL: Source = {
  address: 'https://api.github.com/repos/yuuseixd/Wish-Prompt/releases/latest',
  key: `-----BEGIN PUBLIC KEY-----
MCowBQYDK2VwAyEAFVDcsZwVNXYdsH6HS0pEbAJfgTYG4lxjOXMSx94NkOo=
-----END PUBLIC KEY-----
`,
};

export interface Release {
  version: string;
  size: number;
  installer: string;
  signature: string;
}

/** The internet failed or stopped halfway. Worth trying again. */
export class Offline extends Error {}
/** The file isn't what the author signed. It has already been deleted. */
export class Tampered extends Error {}

type Fetcher = (address: string, options: { signal: AbortSignal; headers?: Record<string, string> }) => Promise<Response>;

const MAX_SIZE = 400 * 1024 * 1024;
export const installerName = (version: string) => `Wish-Prompt-Setup-${version}.exe`;
/** The version is part of the signature so an old installer, already signed, can't pass for a new one. */
const signedMessage = (version: string, sha256: string) => Buffer.from(`Wish Prompt ${version}\n${sha256}\n`);
export const signRelease = (version: string, sha256: string, privateKeyInput: KeyLike) => sign(null, signedMessage(version, sha256), privateKeyInput).toString('base64');
export const passes = (version: string, sha256: string, signature: string, key: string) => verify(null, signedMessage(version, sha256), key, Buffer.from(signature.trim(), 'base64'));

export async function hashOf(file: string): Promise<string> {
  const hash = createHash('sha256');
  for await (const part of fs.createReadStream(file)) hash.update(part as Buffer);
  return hash.digest('hex');
}

/** Latest release, if it's newer than the app and has an installer and a signature. */
export async function findRelease(source: Source, current: string, fetcher: Fetcher): Promise<Release | null> {
  const r = await fetcher(source.address, { signal: AbortSignal.timeout(15_000), headers: { accept: 'application/vnd.github+json' } });
  if (!r.ok) throw new Offline(`HTTP ${r.status}`);
  const { tag_name: marker, assets } = (await r.json()) as { tag_name?: unknown; assets?: { name: string; size: number; browser_download_url: string }[] };
  const version = /^v(\d+\.\d+\.\d+)$/.exec(String(marker))?.[1];
  if (!version || !isNewer(version, current) || !Array.isArray(assets)) return null;
  const find = (name: string) => assets.find((a) => a.name === name);
  const [exe, sig] = [find(installerName(version)), find(`${installerName(version)}.sig`)];
  if (!exe || !sig || !(exe.size > 0 && exe.size <= MAX_SIZE)) return null;
  return { version, size: exe.size, installer: exe.browser_download_url, signature: sig.browser_download_url };
}

/** Downloads and checks. Returns the path of the installer, which only gets its final name once checked. */
export async function download(l: Release, source: Source, folder: string, fetcher: Fetcher, notify: (percent: number) => void, stallMs = 60_000): Promise<string> {
  const ready = path.join(folder, installerName(l.version));
  const partial = `${ready}.partial`;
  const controller = new AbortController();
  // Counts from the last chunk received: slow internet may take its time, stalled internet may not.
  let timer = setTimeout(() => controller.abort(), stallMs);
  const arrived = () => {
    clearTimeout(timer);
    timer = setTimeout(() => controller.abort(), stallMs);
  };
  let destination: fs.promises.FileHandle | null = null;
  try {
    const open = async (address: string) => {
      const r = await fetcher(address, { signal: controller.signal });
      if (!r.ok || !r.body) throw new Offline(`HTTP ${r.status}`);
      arrived();
      return r;
    };
    const signature = await (await open(l.signature)).text();
    if (signature.length > 200) throw new Tampered('signature');
    fs.mkdirSync(folder, { recursive: true });
    const body = (await open(l.installer)).body!.getReader();
    const hash = createHash('sha256');
    destination = await fs.promises.open(partial, 'w');
    let received = 0;
    let last = -1;
    for (;;) {
      const { done, value } = await body.read();
      if (done) break;
      arrived();
      received += value.length;
      if (received > l.size) throw new Tampered('size');
      hash.update(value);
      await destination.writeFile(value);
      const percent = Math.floor((received / l.size) * 100);
      if (percent !== last) notify((last = percent));
    }
    await destination.close();
    destination = null;
    if (received < l.size) throw new Offline('incomplete');
    if (!passes(l.version, hash.digest('hex'), signature, source.key)) throw new Tampered('signature');
    fs.renameSync(partial, ready);
    return ready;
  } catch (e) {
    controller.abort();
    await destination?.close().catch(() => undefined);
    fs.rmSync(partial, { force: true });
    // A full disk or a folder without permission isn't the internet's fault.
    if (e instanceof Tampered || (e as NodeJS.ErrnoException).syscall) throw e;
    throw new Offline((e as Error).message);
  } finally {
    clearTimeout(timer);
  }
}

/** Deletes installers that already went in and interrupted downloads. */
export function cleanDownloads(folder: string, current: string): void {
  if (!fs.existsSync(folder)) return;
  for (const name of fs.readdirSync(folder)) {
    const version = /^Wish-Prompt-Setup-(\d+\.\d+\.\d+)\.exe$/.exec(name)?.[1];
    if (!version || !isNewer(version, current)) fs.rmSync(path.join(folder, name), { force: true });
  }
}
