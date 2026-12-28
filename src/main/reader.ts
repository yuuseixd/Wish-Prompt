import { randomBytes, timingSafeEqual } from 'node:crypto';
import { once } from 'node:events';
import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { CHANGE } from './config';
import { OLD_CONTEXT_FOLDER } from './legacy';
import { isSensitive } from './sensitive';

/** Neither listed nor read: the app's context and Git data, which may have a password in the repository address. */
const DENIED_FOLDERS = ['.wish-prompt', OLD_CONTEXT_FOLDER, '.git'];
const IMAGES: Record<string, string> = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif' };
const MAX_FILE = 2_000_000;
const MAX_IMAGE = 5_000_000;
const MAX_ANSWER = 30_000;
const MAX_ITEMS = 400;
const MAX_MATCHES = 100;
const MAX_BODY = 1_000_000;
const SEARCH_SECONDS = 10;

type Content = { type: 'text'; text: string } | { type: 'image'; data: string; mimeType: string };
type RunOptions = Record<string, unknown>;

/** Reads, lists and searches only inside the folder. Writes nothing. */
export class FileList {
  private readonly rootDir: string;

  constructor(folder: string) {
    this.rootDir = fs.realpathSync.native(folder);
  }

  /** Checks the requested path and the real path, so a link or a Windows short name can't escape. */
  private target(filePath: string): string {
    const request = path.resolve(this.rootDir, filePath);
    this.check(request);
    let real: string;
    try {
      real = fs.realpathSync.native(request);
    } catch {
      throw new Error('Does not exist.');
    }
    this.check(real);
    return real;
  }

  private check(complete: string): void {
    const relativePath = path.relative(this.rootDir, complete);
    if (relativePath === '..' || relativePath.startsWith(`..${path.sep}`) || path.isAbsolute(relativePath)) throw new Error('DENIED: outside the project folder.');
    // A colon opens an NTFS alternate stream, and Windows ignores dots and spaces at the end of a name.
    if (relativePath.includes(':')) throw new Error('DENIED: invalid path.');
    if (relativePath.split(path.sep).some((part) => this.denied(part))) throw new Error('DENIED: protected file.');
  }

  private denied(name: string): boolean {
    const clean = name.replace(/[. ]+$/, '');
    return isSensitive(name) || isSensitive(clean) || DENIED_FOLDERS.includes(clean.toLowerCase());
  }

  private children(folder: string): fs.Dirent[] {
    return fs.readdirSync(folder, { withFileTypes: true }).filter((f) => !this.denied(f.name));
  }

  private relativePath = (complete: string) => path.relative(this.rootDir, complete).replaceAll('\\', '/');

  read({ filePath, line = 1 }: RunOptions): Content {
    const file = this.target(text(filePath));
    const info = fs.statSync(file);
    if (!info.isFile()) throw new Error('This is a folder. Use list.');
    const mimeType = IMAGES[path.extname(file).toLowerCase()];
    if (info.size > (mimeType ? MAX_IMAGE : MAX_FILE)) throw new Error('File too large.');
    const data = fs.readFileSync(file);
    if (mimeType) return { type: 'image', data: data.toString('base64'), mimeType };
    if (data.subarray(0, 8000).includes(0)) throw new Error('Binary file.');
    const lines = data.toString('utf8').split('\n');
    const start = Math.max(1, Number.isInteger(line) ? (line as number) : 1);
    let output = '';
    for (let n = start; n <= lines.length; n++) {
      if (output && output.length + lines[n - 1]!.length > MAX_ANSWER) return { type: 'text', text: `${output}[continues: ask from line ${n} of ${lines.length}]` };
      output += `${lines[n - 1]!.slice(0, MAX_ANSWER)}\n`;
    }
    return { type: 'text', text: output };
  }

  list({ filePath = '.', levels = 1 }: RunOptions): Content {
    const limit = Math.min(4, Math.max(1, Number(levels) || 1));
    const items: string[] = [];
    const walk = (folder: string, depth: number) => {
      for (const f of this.children(folder)) {
        if (items.length >= MAX_ITEMS) return;
        const complete = path.join(folder, f.name);
        items.push(this.relativePath(complete) + (f.isDirectory() ? '/' : ''));
        // A folder link doesn't count as a folder here, so the search never leaves the project.
        if (f.isDirectory() && depth < limit && !CHANGE.ignoredFolders.includes(f.name)) walk(complete, depth + 1);
      }
    };
    walk(this.target(text(filePath)), 1);
    if (items.length >= MAX_ITEMS) items.push('[list cut: ask for a more specific folder]');
    return { type: 'text', text: items.join('\n') || '[empty folder]' };
  }

  search({ text: lookedFor, filePath = '.' }: RunOptions): Content {
    const target = text(lookedFor).toLowerCase();
    if (!target.trim()) throw new Error('Say what to search for.');
    const end = Date.now() + SEARCH_SECONDS * 1000;
    const matches: string[] = [];
    let cutOff = false;
    const walk = (folder: string) => {
      for (const f of this.children(folder)) {
        if (matches.length >= MAX_MATCHES || Date.now() > end) {
          cutOff = true;
          return;
        }
        const complete = path.join(folder, f.name);
        if (f.isDirectory()) {
          if (!CHANGE.ignoredFolders.includes(f.name)) walk(complete);
          continue;
        }
        if (!f.isFile()) continue;
        if (f.name.toLowerCase().includes(target)) matches.push(this.relativePath(complete));
        try {
          if (fs.statSync(complete).size > MAX_FILE) continue;
          const data = fs.readFileSync(complete);
          if (data.subarray(0, 8000).includes(0)) continue;
          data.toString('utf8').split('\n').forEach((l, n) => {
            if (matches.length < MAX_MATCHES && l.toLowerCase().includes(target)) matches.push(`${this.relativePath(complete)}:${n + 1}: ${l.trim().slice(0, 200)}`);
          });
        } catch {
          // File open in another program or without permission.
        }
      }
    };
    walk(this.target(text(filePath)));
    if (cutOff) matches.push('[search cut: use a more specific text or folder]');
    return { type: 'text', text: matches.join('\n') || '[nothing found]' };
  }
}

function text(v: unknown): string {
  if (typeof v !== 'string' || v.includes('\0')) throw new Error('Invalid argument.');
  return v;
}

const field = (type: string, description: string) => ({ type, description });
const TOOLS = {
  read: { description: 'Reads a project file. Path relative to the project folder.', properties: { filePath: field('string', 'E.g. src/main.ts'), line: field('integer', 'First line, starting at 1') }, required: ['filePath'] },
  list: { description: 'Lists project files and folders.', properties: { filePath: field('string', 'Folder. Empty: the project root'), levels: field('integer', '1 to 4 folder levels') }, required: [] },
  search: { description: 'Searches for a text in the names and contents of the project files, ignoring case.', properties: { text: field('string', 'Exact text'), filePath: field('string', 'Folder to search in') }, required: ['text'] },
} as const;
export type ToolCall = keyof typeof TOOLS;

interface Message { id?: string | number; method?: string; params?: { protocolVersion?: string; name?: string; arguments?: RunOptions } }

function respond(files: FileList, unlocked: ToolCall[], m: Message): object {
  switch (m.method) {
    case 'initialize':
      return { result: { protocolVersion: m.params?.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: 'reader', version: '1' } } };
    case 'ping':
      return { result: {} };
    case 'tools/list':
      return {
        result: {
          tools: unlocked.map((name) => ({
            name, description: TOOLS[name].description,
            inputSchema: { type: 'object', properties: TOOLS[name].properties, required: TOOLS[name].required, additionalProperties: false },
            annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
          })),
        },
      };
    case 'tools/call': {
      const name = unlocked.find((f) => f === m.params?.name);
      if (!name) return { error: { code: -32602, message: 'unknown tool' } };
      try {
        return { result: { content: [files[name](m.params?.arguments ?? {})] } };
      } catch (e) {
        // A Windows error would carry the full path, with the user's name.
        const code = (e as NodeJS.ErrnoException).code;
        return { result: { isError: true, content: [{ type: 'text', text: code ? `Could not open (${code}).` : (e as Error).message }] } };
      }
    }
    default:
      return { error: { code: -32601, message: 'unknown method' } };
  }
}

export interface FileReader {
  url: string;
  key: string;
  close(): void;
}

/** MCP server for this computer only, with a random key, that lives for the length of one Codex call. */
export async function openReader(folder: string, unlocked: ToolCall[]): Promise<FileReader> {
  const files = new FileList(folder);
  const key = randomBytes(32).toString('hex');
  const expected = Buffer.from(`Bearer ${key}`);
  const server = http.createServer((request, answer) => {
    const end = (status: number, body?: object) => {
      answer.writeHead(status, body && { 'content-type': 'application/json' });
      answer.end(body && JSON.stringify(body));
    };
    const received = Buffer.from(request.headers.authorization ?? '');
    // A web page sends Origin; Codex doesn't.
    if (request.headers.origin || received.length !== expected.length || !timingSafeEqual(received, expected)) return end(401);
    if (request.method !== 'POST') return end(405);
    const parts: Buffer[] = [];
    let byteSize = 0;
    request.on('data', (part: Buffer) => {
      byteSize += part.length;
      if (byteSize > MAX_BODY) request.destroy();
      else parts.push(part);
    });
    request.on('end', () => {
      let m: Message;
      try {
        m = JSON.parse(Buffer.concat(parts).toString('utf8')) as Message;
      } catch {
        return end(400);
      }
      if (!m || typeof m !== 'object' || m.id === undefined) return end(202);
      end(200, { jsonrpc: '2.0', id: m.id, ...respond(files, unlocked, m) });
    });
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/mcp`,
    key,
    close() {
      server.close();
      server.closeAllConnections();
    },
  };
}
