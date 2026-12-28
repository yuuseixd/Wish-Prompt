import { createHash, generateKeyPairSync } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { expect, it } from 'vitest';
import { Tampered, signRelease, download, passes, cleanDownloads, OFFICIAL, findRelease, Offline, type Source } from '../src/main/newVersion';
import { tempFolder } from './support';

const { privateKey, publicKey } = generateKeyPairSync('ed25519');
const source: Source = { address: 'https://test/latest', key: publicKey.export({ type: 'spki', format: 'pem' }) as string };
const EXE = Buffer.alloc(300_000, 'installer');
const sha = (b: Buffer) => createHash('sha256').update(b).digest('hex');

/** Fake GitHub: the Release announces `versionName`, and each part can be swapped. */
function github({ version = '2.0.0', exe = EXE, byteSize = exe.length, signature = signRelease(version, sha(EXE), privateKey), withoutSignature = false, pieces = 4, locks = false }: { version?: string; exe?: Buffer; byteSize?: number; signature?: string; withoutSignature?: boolean; pieces?: number; locks?: boolean } = {}) {
  const name = `Wish-Prompt-Setup-${version}.exe`;
  const requests: string[] = [];
  const fetcher = async (address: string, { signal }: { signal: AbortSignal }) => {
    requests.push(address);
    if (address.endsWith('latest')) return Response.json({ tag_name: `v${version}`, assets: [{ name: name, size: byteSize, browser_download_url: 'https://test/exe' }, ...(withoutSignature ? [] : [{ name: `${name}.sig`, size: 89, browser_download_url: 'https://test/sig' }])] });
    if (address.endsWith('sig')) return new Response(`${signature}\n`);
    const part = Math.ceil(exe.length / pieces);
    let i = 0;
    return new Response(new ReadableStream({
      pull(c) {
        if (locks && i === 1) return new Promise((_, failed) => signal.addEventListener('abort', () => failed(new Error('aborted'))));
        if (i * part >= exe.length) return c.close();
        c.enqueue(exe.subarray(i * part, ++i * part));
      },
    }));
  };
  return { fetcher, requests };
}
async function tryOnce(choices: Parameters<typeof github>[0], stallMs?: number) {
  const { fetcher } = github(choices);
  const folder = path.join(tempFolder('downloads'), 'update');
  const percents: number[] = [];
  const l = (await findRelease(source, '1.0.0', fetcher))!;
  const outcome = await download(l, source, folder, fetcher, (p) => percents.push(p), stallMs).catch((e: unknown) => e);
  return { outcome, percents, leftover: fs.existsSync(folder) ? fs.readdirSync(folder) : [] };
}

it('finds only a newer version, with installer and signature', async () => {
  expect(await findRelease(source, '1.9.9', github().fetcher)).toMatchObject({ version: '2.0.0', size: EXE.length });
  expect(await findRelease(source, '2.0.0', github().fetcher)).toBeNull();
  expect(await findRelease(source, '2.1.0', github().fetcher)).toBeNull();
  expect(await findRelease(source, '1.0.0', github({ withoutSignature: true }).fetcher)).toBeNull();
  expect(await findRelease(source, '1.0.0', github({ byteSize: 10 ** 9 }).fetcher)).toBeNull();
  expect(await findRelease(source, '1.0.0', async () => Response.json({ tag_name: 'v2.0.0/../../x', assets: [] }))).toBeNull();
  await expect(findRelease(source, '1.0.0', async () => new Response('limit', { status: 403 }))).rejects.toThrow(Offline);
});

it('downloads, shows progress and keeps the verified installer', async () => {
  const { outcome, percents, leftover } = await tryOnce({});
  expect(fs.readFileSync(outcome as string).equals(EXE)).toBe(true);
  expect(percents).toEqual([25, 50, 75, 100]);
  expect(leftover).toEqual(['Wish-Prompt-Setup-2.0.0.exe']);
});

it('refuses and deletes what the author did not sign', async () => {
  const swapped = Buffer.from(EXE);
  swapped[1000]! ^= 1;
  const other = generateKeyPairSync('ed25519').privateKey;
  for (const choices of [
    { exe: swapped },
    { signature: signRelease('2.0.0', sha(EXE), other) },
    // Old installer, genuinely signed, announced as new.
    { signature: signRelease('1.0.0', sha(EXE), privateKey) },
    { signature: '' },
    { signature: 'x'.repeat(5000) },
    { byteSize: EXE.length - 1 },
  ]) {
    const { outcome, leftover } = await tryOnce(choices);
    expect(outcome).toBeInstanceOf(Tampered);
    expect(leftover).toEqual([]);
  }
});

it('a connection that drops or stalls midway asks to try again and leaves nothing behind', async () => {
  for (const [choices, stall] of [[{ byteSize: EXE.length + 1 }, undefined], [{ locks: true }, 200]] as const) {
    const { outcome, leftover } = await tryOnce(choices, stall);
    expect(outcome).toBeInstanceOf(Offline);
    expect(leftover).toEqual([]);
  }
});

it('cleans what is already installed and keeps what is still needed', () => {
  const folder = tempFolder('clean');
  for (const v of ['1.0.0.exe', '2.0.0.exe', '3.0.0.exe', '3.0.0.exe.partial']) fs.writeFileSync(path.join(folder, `Wish-Prompt-Setup-${v}`), '');
  cleanDownloads(folder, '2.0.0');
  expect(fs.readdirSync(folder)).toEqual(['Wish-Prompt-Setup-3.0.0.exe']);
  cleanDownloads(path.join(folder, 'does-not-exist'), '2.0.0');
});

it("the app's key is valid and does not accept another key's signature", () => {
  expect(passes('2.0.0', sha(EXE), signRelease('2.0.0', sha(EXE), privateKey), OFFICIAL.key)).toBe(false);
});
