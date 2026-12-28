import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, vi } from 'vitest';
import { runClaude, type Executable } from '../src/main/claude';
import { Failure } from '../src/main/errors';
import { generationSchema } from '../src/main/schema';
import type { Analysis, AppError, Generation } from '../src/shared/types';

export const fake: Executable = { command: process.execPath, before: [path.join(import.meta.dirname, 'fakes/claude.mjs')] };

const created: string[] = [];
export function tempFolder(name = "project 'café' & co"): string {
  const base = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'test-wish-prompt-')));
  created.push(base);
  const folder = path.join(base, name);
  fs.mkdirSync(folder);
  return folder;
}
afterEach(() => {
  for (const p of created.splice(0)) fs.rmSync(p, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});

export async function errorFrom(action: () => unknown): Promise<AppError> {
  try {
    await action();
  } catch (e) {
    if (e instanceof Failure) return e.error;
    throw e;
  }
  throw new Error('it should have failed');
}

export const analysis: Analysis = {
  name: 'Store', summary: 'Parts store with édition and café.', stack: ['TypeScript'], entry_points: ['src/index.ts'],
  commands: { run: 'npm run dev', test: null, build: null }, structure: [{ filePath: 'src', purpose: 'code' }], conventions: [],
  business_rules: [{ rule: 'The balance never goes negative', evidence: 'src/balance.ts:10' }], sensitive_areas: ['payment'], open_questions: [],
};

export const generation: Generation = {
  destination: 'agent',
  title: 'Duplicate save', parts: [{ text: 'Fix the duplicate save.', origins: ['request'] }],
  terms_used: [{ term: 'Root cause', reason: 'The defect is intermittent' }], suggested_effort: 'medium', images: [],
};

export function runWith(scenario: string, extra: { output?: unknown; minutes?: number; signal?: AbortSignal; folder?: string; input?: string; acceptsUsage?: boolean; model?: string } = {}) {
  vi.stubEnv('FAKE_SCENARIO', scenario);
  vi.stubEnv('FAKE_OUTPUT', JSON.stringify(extra.output ?? generation));
  return runClaude({
    exe: { ...fake, acceptsUsage: extra.acceptsUsage, model: extra.model }, folder: extra.folder ?? tempFolder(), instructions: 'instructions with café', input: extra.input ?? 'request', schema: generationSchema,
    effort: 'medium', allowedTools: 'Read', minutes: extra.minutes ?? 1, signal: extra.signal ?? new AbortController().signal,
  });
}
