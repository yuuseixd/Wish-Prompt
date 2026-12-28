import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { loadContext, ignoreInGit, resolveConflict, saveAnalysis, saveEdit } from '../src/main/context';
import { analysis, errorFrom, tempFolder } from './support';

const md = (folder: string) => path.join(folder, '.wish-prompt', 'CONTEXT.md');
const next = { ...analysis, summary: 'New summary.' };

describe('saved context', () => {
  it('is reused the next time the app opens', () => {
    const folder = tempFolder();
    expect(loadContext(folder)).toBeNull();
    expect(saveAnalysis(folder, analysis)).toMatchObject({ kind: 'saved', askGitignore: false });
    const context = loadContext(folder);
    expect(context).toMatchObject({ name: 'Store', edited: false });
    expect(context?.markdown).toContain('The balance never goes negative (src/balance.ts:10)');
    expect(context?.markdown).not.toContain('test');
  });

  it('is replaced by itself when there was no edit, even with CRLF', () => {
    const folder = tempFolder();
    saveAnalysis(folder, analysis);
    fs.writeFileSync(md(folder), `\uFEFF${fs.readFileSync(md(folder), 'utf8').replaceAll('\n', '\r\n')}`);
    expect(loadContext(folder)?.edited).toBe(false);
    expect(saveAnalysis(folder, next).kind).toBe('saved');
  });

  it('never overwrites the edit without confirmation', () => {
    const folder = tempFolder();
    saveAnalysis(folder, analysis);
    fs.writeFileSync(md(folder), 'my correction\n');
    expect(loadContext(folder)).toMatchObject({ edited: true, markdown: 'my correction\n' });

    expect(saveAnalysis(folder, next)).toMatchObject({ kind: 'conflict', current: 'my correction\n' });
    expect(fs.readFileSync(md(folder), 'utf8')).toBe('my correction\n');

    expect(resolveConflict(folder, false)).toMatchObject({ edited: true, markdown: 'my correction\n', summary: 'New summary.' });
    expect(saveAnalysis(folder, next).kind).toBe('conflict');
    expect(resolveConflict(folder, true)).toMatchObject({ edited: false, summary: 'New summary.' });
    expect(fs.readFileSync(md(folder), 'utf8')).toContain('New summary.');
  });

  it('protects the edit even if context.json is corrupted', () => {
    const folder = tempFolder();
    saveAnalysis(folder, analysis);
    fs.writeFileSync(md(folder), 'my correction\n');
    fs.writeFileSync(path.join(folder, '.wish-prompt', 'context.json'), '{');
    expect(loadContext(folder)).toBeNull();
    expect(saveAnalysis(folder, next).kind).toBe('conflict');
  });

  it('does not replace a file that changed during the comparison', async () => {
    const folder = tempFolder();
    saveAnalysis(folder, analysis);
    fs.writeFileSync(md(folder), 'edit 1\n');
    saveAnalysis(folder, next);
    fs.writeFileSync(md(folder), 'edit 2\n');
    expect((await errorFrom(() => resolveConflict(folder, true))).kind).toBe('context');
    expect(fs.readFileSync(md(folder), 'utf8')).toBe('edit 2\n');
  });

  it('saves the edit made in the app, but not over an outside edit', async () => {
    const folder = tempFolder();
    saveAnalysis(folder, analysis);
    const original = loadContext(folder)!.markdown;
    expect(saveEdit(folder, 'through the app', original)).toMatchObject({ edited: true, markdown: 'through the app' });
    expect((await errorFrom(() => saveEdit(folder, 'other', original))).kind).toBe('context');
  });

  it('does not write through a link to outside the project', async () => {
    const folder = tempFolder();
    const outside = tempFolder('signed_out');
    fs.symlinkSync(outside, path.join(folder, '.wish-prompt'), 'junction');
    expect((await errorFrom(() => saveAnalysis(folder, analysis))).kind).toBe('context');
    expect(fs.readdirSync(outside)).toEqual([]);
  });
});

describe('gitignore', () => {
  it('asks only on the first save in a Git repository', async () => {
    const folder = tempFolder();
    execFileSync('git', ['init', '-q'], { cwd: folder });
    fs.writeFileSync(path.join(folder, '.gitignore'), 'node_modules');
    expect(saveAnalysis(folder, analysis)).toMatchObject({ askGitignore: true });
    expect(saveAnalysis(folder, analysis)).toMatchObject({ askGitignore: false });
    await ignoreInGit(folder);
    await ignoreInGit(folder);
    expect(fs.readFileSync(path.join(folder, '.gitignore'), 'utf8')).toBe('node_modules\n.wish-prompt/\n');
  });
});
