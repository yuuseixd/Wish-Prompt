import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { copyImages, promptImages } from '../src/main/images';
import { buildPrompt } from '../src/main/prompt';
import type { Draft, PromptVersion } from '../src/shared/types';
import { errorFrom, generation, tempFolder } from './support';
import { interpretation, answers } from './hero-dj';

const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex');
const JPG = Buffer.from('ffd8ffe000104a46494600010100000100', 'hex');

function project(...files: string[]) {
  const folder = tempFolder();
  for (const a of files) {
    fs.mkdirSync(path.dirname(path.join(folder, a)), { recursive: true });
    fs.writeFileSync(path.join(folder, a), a.endsWith('png') ? PNG : JPG);
  }
  return folder;
}
function draft(prompt: string, images?: string[], plus: Partial<Draft> = {}): Draft {
  const version: PromptVersion = { createdAt: '', title: 't', prompt, text: prompt, terms_used: [], suggested_effort: 'low', answers: plus.answers ?? {}, ...(images && { images }) };
  return { id: 'r', request: 'p', interpretation: null, extra: null, answers: {}, versions: [version], ...plus };
}
const names = (folder: string, r: Draft) => promptImages(folder, r).map((i) => `${i.number} ${i.filePath}`);

describe('prompt images', () => {
  it('finds the ones mentioned in the text, in order, even in a prompt from before this feature', () => {
    const folder = project('docs/b.png', 'docs/a.jpg', 'docs/Sheet 2.png');
    const prompt = 'Use `docs/b.png`, (docs\\a.jpg) and "docs/Sheet 2.png". Repeat docs/b.png. Save to docs/new.png.';
    expect(names(folder, draft(prompt, undefined, { interpretation: { ...interpretation, questions: [], assumptions: [], suggestions: [], relevant_files: ['docs/Sheet 2.png', 'docs/a.jpg'] } }))).toEqual(['1 docs/b.png', '2 docs/a.jpg', '3 docs/Sheet 2.png']);
    expect(names(folder, { ...draft(''), versions: [] })).toEqual([]);
    expect(names(folder, draft('Follow docs/b.png. And docs/a.jpg.bak is not an image.'))).toEqual(['1 docs/b.png']);
  });

  it("uses the AI's order, keeps the attachment number and adds the mentioned ones", () => {
    const folder = project('a.png', 'b.png', 'c.png');
    expect(names(folder, draft('Attachment 1 and attachment 3. See c.png and b.png.', ['b.png', 'gone.png', './a.png']))).toEqual(['1 b.png', '3 a.png', '4 c.png']);
  });

  it('refuses what is outside the project, what is not an image and a link to outside', () => {
    const folder = project('a.png');
    const outside = project('secret.png');
    fs.writeFileSync(path.join(folder, 'key.png'), 'PASSWORD=1');
    fs.writeFileSync(path.join(folder, '.env'), PNG);
    fs.mkdirSync(path.join(folder, 'folder.png'));
    fs.symlinkSync(outside, path.join(folder, 'shortcut'), 'junction');
    const badOnes = [path.join(outside, 'secret.png'), path.relative(folder, path.join(outside, 'secret.png')), 'shortcut/secret.png', 'key.png', '.env', 'folder.png', '', '\0.png'];
    expect(names(folder, draft(badOnes.join(' '), badOnes))).toEqual([]);
  });

  it('an image from a refused item does not go along, unless the prompt mentions it', () => {
    const folder = project('x.png');
    const suggestions = [{ ...interpretation.suggestions[0]!, prompt_text: 'Follow the image x.png.' }];
    const plus = { interpretation: { ...interpretation, questions: [], assumptions: [], suggestions }, answers: { s1: { value: 'no' } } };
    expect(names(folder, draft('Do it.', ['x.png'], plus))).toEqual([]);
    expect(names(folder, draft('Delete x.png.', ['x.png'], plus))).toEqual(['1 x.png']);
    expect(names(folder, draft('Do it.', ['x.png'], { ...plus, answers: { s1: { value: 'yes' } } }))).toEqual(['1 x.png']);
  });

  it('copies only the chosen ones, with nothing left from last time and without touching the originals', async () => {
    const folder = project('docs/a.png', 'photos/a.png');
    const destination = path.join(tempFolder(), 'attachments');
    const images = promptImages(folder, draft('docs/a.png photos/a.png'));
    expect(copyImages(destination, images).map((c) => path.basename(c))).toEqual(['1-a.png', '2-a.png']);
    copyImages(destination, images.slice(1));
    expect(fs.readdirSync(destination)).toEqual(['2-a.png']);
    expect(fs.readFileSync(path.join(folder, 'docs/a.png'))).toEqual(PNG);
    expect((await errorFrom(() => copyImages(destination, []))).kind).toBe('images');
  });
});

it('consecutive items of the same list have no blank line between them', () => {
  const r = { ...draft(''), interpretation, answers };
  const assemble = (...texts: string[]) => buildPrompt(r, [...texts.map((text) => ({ text, origins: ['request'] })), ...generation.parts.slice(1), { text: '', origins: ['s2'] }], 'pt-BR').split('\n\n').slice(0, -1).join('\n\n');
  expect(assemble('Goal.', 'Done when:\n- a', '- b', '- c\n- d', 'End.')).toBe('Goal.\n\nDone when:\n- a\n- b\n- c\n- d\n\nEnd.');
  expect(assemble('1. a', '2. b', '- c', '**Note** d')).toBe('1. a\n2. b\n\n- c\n\n**Note** d');
});
