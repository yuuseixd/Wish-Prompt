import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { openReader, FileList } from '../src/main/reader';
import { tempFolder } from './support';

let folder: string;
let files: FileList;
const create = (name: string, content: string | Buffer) => {
  const file = path.join(folder, name);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content);
};
const text = (r: ReturnType<FileList['read']>) => (r.type === 'text' ? r.text : r.mimeType);

beforeEach(() => {
  folder = tempFolder('Café store');
  create('src/Façade.tsx', 'const Save = 1;\nclick();');
  create('.env', 'KEY=BAIT');
  create('sub/api.env', 'KEY=BAIT');
  create('sub/key.pem', 'BAIT');
  create('.wish-prompt/CONTEXT.md', 'BAIT');
  create('.git/config', 'url=https://BAIT@x');
  create('node_modules/x/i.js', 'click');
  create('../outside.txt', 'BAIT');
  files = new FileList(folder);
});

describe('read', () => {
  it('reads text with accents, an image and a large file in parts', () => {
    expect(text(files.read({ filePath: 'src/Façade.tsx' }))).toBe('const Save = 1;\nclick();\n');
    create('a.png', Buffer.from([0x89, 0x50]));
    expect(files.read({ filePath: 'a.png' })).toEqual({ type: 'image', data: 'iVA=', mimeType: 'image/png' });
    create('large.txt', Array.from({ length: 9000 }, (_, n) => `line ${n + 1}`).join('\n'));
    const part = text(files.read({ filePath: 'large.txt' }));
    const next = Number(/from line (\d+) of 9000/.exec(part)![1]);
    expect(part).toContain(`line ${next - 1}\n[`);
    expect(text(files.read({ filePath: 'large.txt', line: next }))).toMatch(new RegExp(`^line ${next}\n`));
  });

  it.each([
    '.env', '.ENV', './.env', 'src/../.env', '.env.', '.env ', '.env::$DATA', 'sub/api.env', 'sub/key.pem', '.wish-prompt/CONTEXT.md', '.TRADUTOR/CONTEXT.md', '.git/config',
    '../outside.txt', '..\\outside.txt', 'src/../../outside.txt', 'C:\\Windows\\win.ini', '\\\\localhost\\C$\\Windows\\win.ini', '\\\\?\\C:\\Windows\\win.ini', 'C:win.ini', '.env/',
  ])('denies %s', (filePath) => {
    expect(() => files.read({ filePath })).toThrow(/DENIED|Does not exist/);
  });

  it('denies a folder link that leads outside or to a protected file', () => {
    const outside = path.join(path.dirname(folder), 'secrets');
    fs.mkdirSync(outside);
    fs.writeFileSync(path.join(outside, 'a.txt'), 'BAIT');
    fs.symlinkSync(outside, path.join(folder, 'shortcut'), 'junction');
    fs.symlinkSync(path.join(folder, '.git'), path.join(folder, 'data'), 'junction');
    expect(() => files.read({ filePath: 'shortcut/a.txt' })).toThrow('DENIED');
    expect(() => files.list({ filePath: 'shortcut' })).toThrow('DENIED');
    expect(() => files.read({ filePath: 'data/config' })).toThrow('DENIED');
    expect(text(files.search({ text: 'BAIT' }))).toBe('[nothing found]');
    expect(text(files.list({ levels: 4 }))).not.toContain('a.txt');
  });

  it('denies the short Windows name of a protected file', () => {
    create('a-long-secret.env', 'BAIT');
    const short = execSync('for %I in (a-long-secret.env) do @echo %~snxI', { cwd: folder, encoding: 'utf8' }).trim();
    expect(() => files.read({ filePath: short })).toThrow('DENIED');
  });

  it('refuses a folder, a binary file and an odd argument', () => {
    create('a.bin', Buffer.from([1, 0, 2]));
    expect(() => files.read({ filePath: 'src' })).toThrow('folder');
    expect(() => files.read({ filePath: 'a.bin' })).toThrow('Binary');
    expect(() => files.read({ filePath: 3 })).toThrow('Invalid');
    expect(() => files.read({ filePath: 'a\0b' })).toThrow('Invalid');
  });
});

it('list and search skip protected files and dependencies', () => {
  expect(text(files.list({ levels: 3 })).split('\n')).toEqual(['node_modules/', 'src/', 'src/Façade.tsx', 'sub/']);
  expect(text(files.search({ text: 'CLICK' }))).toBe('src/Façade.tsx:2: click();');
  expect(text(files.search({ text: 'façade' }))).toBe('src/Façade.tsx');
  expect(text(files.search({ text: 'BAIT' }))).toBe('[nothing found]');
});

describe('server', () => {
  it('serves only this computer, with the right key and not from a web page', async () => {
    const reader = await openReader(folder, ['read']);
    try {
      const callAi = (headers: Record<string, string>, body: object = { jsonrpc: '2.0', id: 1, method: 'tools/list' }) => fetch(reader.url, { method: 'POST', headers, body: JSON.stringify(body) });
      const isRight = { authorization: `Bearer ${reader.key}` };
      expect(reader.url).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/mcp$/);
      expect((await callAi({})).status).toBe(401);
      expect((await callAi({ authorization: `Bearer ${'0'.repeat(64)}` })).status).toBe(401);
      expect((await callAi({ ...isRight, origin: 'https://site.com' })).status).toBe(401);
      expect((await (await callAi(isRight)).json()).result.tools.map((f: { name: string }) => f.name)).toEqual(['read']);
      // A tool that exists but wasn't allowed for this call.
      expect((await (await callAi(isRight, { jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'search', arguments: { text: 'a' } } })).json()).error).toBeTruthy();
      const denied = (await (await callAi(isRight, { jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'read', arguments: { filePath: '.env' } } })).json()).result;
      expect(denied).toEqual({ isError: true, content: [{ type: 'text', text: 'DENIED: protected file.' }] });
    } finally {
      reader.close();
    }
    await expect(fetch(reader.url)).rejects.toThrow();
  });
});
