import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { Drafts } from '../src/main/drafts';
import { errorFrom, tempFolder } from './support';
import { interpretation, request, answers } from './hero-dj';

const FOLDER = 'C:\\game';
const version = { createdAt: '', title: 't', prompt: 'p', text: 'p', terms_used: [], suggested_effort: 'low' as const, answers };

it('closing and opening halfway through the answers loses nothing', () => {
  const dir = tempFolder();
  const before = new Drafts(dir);
  before.writeRequest(FOLDER, request);
  before.write(FOLDER, { interpretation });
  before.submitAnswers(FOLDER, { q1: { value: '1' }, a4: { value: 'free', text: 'up to the hal' } });
  expect(new Drafts(dir).read(FOLDER)).toEqual(before.read(FOLDER));
  expect(new Drafts(dir).read(FOLDER)).toMatchObject({ request, answers: { q1: { value: '1' }, a4: { value: 'free', text: 'up to the hal' } } });
  expect(new Drafts(dir).read('C:\\other').request).toBe('');
});

it('locks the request after it is read and refuses an unknown answer', async () => {
  const r = new Drafts(tempFolder());
  r.write(FOLDER, { request, interpretation });
  await errorFrom(() => r.writeRequest(FOLDER, 'other'));
  await errorFrom(() => r.submitAnswers(FOLDER, { a9: { value: 'yes' } }));
  expect(r.read(FOLDER)).toMatchObject({ request, answers: {} });
});

it('changing the request discards the interpretation, keeps the text and saves the prompt to the history', () => {
  const dir = tempFolder();
  const r = new Drafts(dir);
  r.write(FOLDER, { request, interpretation, answers, versions: [version] });
  r.editPrompt(FOLDER, 'edited by hand');
  expect(r.changeRequest(FOLDER, true)).toMatchObject({ request, interpretation: null, extra: null, answers: {}, versions: [] });
  const history = fs.readdirSync(dir).find((f) => f.endsWith('.history.jsonl'))!;
  expect(JSON.parse(fs.readFileSync(path.join(dir, history), 'utf8'))).toMatchObject({ request, answers, versions: [{ prompt: 'p', text: 'edited by hand' }] });
});

it('a new request starts blank, and the previous one comes back from the history with its answers, even without a prompt', () => {
  const r = new Drafts(tempFolder());
  r.write(FOLDER, { request, language: 'en', interpretation, answers });
  expect(r.changeRequest(FOLDER, false)).toMatchObject({ request: '', interpretation: null, answers: {} });
  const [previous] = r.history(FOLDER);
  expect(r.reopen(FOLDER, previous!.id)).toMatchObject({ request, language: 'en', interpretation, answers, versions: [] });
  // Text alone, with nothing interpreted, doesn't fill up the history.
  const empty = new Drafts(tempFolder());
  empty.writeRequest(FOLDER, request);
  empty.changeRequest(FOLDER, false);
  expect(empty.history(FOLDER)).toEqual([]);
});

it('a corrupted file is set aside, not deleted', () => {
  const dir = tempFolder();
  new Drafts(dir).writeRequest(FOLDER, request);
  const file = path.join(dir, fs.readdirSync(dir)[0]!);
  fs.writeFileSync(file, '{"draft": {"request": "cut');
  expect(new Drafts(dir).read(FOLDER).request).toBe('');
  const separated = fs.readdirSync(dir).find((f) => f.endsWith('.unreadable'))!;
  expect(fs.readFileSync(path.join(dir, separated), 'utf8')).toContain('"cut');
});

it('if the disk fails, says so and keeps the answers in the session', async () => {
  const dir = tempFolder();
  const r = new Drafts(dir);
  r.write(FOLDER, { request, interpretation });
  const failure = vi.spyOn(fs, 'renameSync').mockImplementation(() => { throw Object.assign(new Error(), { code: 'ENOSPC' }); });
  expect((await errorFrom(() => r.submitAnswers(FOLDER, { q1: { value: '0' } }))).kind).toBe('saving');
  failure.mockRestore();
  expect(r.read(FOLDER).answers).toEqual({ q1: { value: '0' } });
});

describe('history', () => {
  const file = (dir: string) => path.join(dir, fs.readdirSync(dir).find((f) => f.endsWith('.history.jsonl'))!);
  /** Two archived requests and one on screen. */
  function withThree() {
    const dir = tempFolder();
    const r = new Drafts(dir);
    for (const text of ['one', 'two']) {
      r.write(FOLDER, { request: text, interpretation, answers, versions: [version] });
      r.changeRequest(FOLDER, true);
    }
    r.write(FOLDER, { request: 'three', interpretation, answers: {}, versions: [] });
    return { dir, r };
  }
  const requests = (r: Drafts) => r.history(FOLDER).map((i) => i.request);

  it('lists from newest to oldest, only for the project itself', () => {
    const { r } = withThree();
    expect(requests(r)).toEqual(['two', 'one']);
    expect(r.history('C:\\other')).toEqual([]);
  });

  it('reopening swaps with the request on screen without losing either', () => {
    const { dir, r } = withThree();
    const one = r.history(FOLDER)[1]!;
    expect(r.reopen(FOLDER, one.id)).toEqual({ id: one.id, request: 'one', interpretation, extra: null, answers, versions: [version] });
    const reopened = new Drafts(dir);
    expect(reopened.read(FOLDER).request).toBe('one');
    expect(requests(reopened)).toEqual(['three', 'two']);
    expect(reopened.reopen(FOLDER, reopened.history(FOLDER)[0]!.id)).toMatchObject({ request: 'three', answers: {} });
    expect(requests(reopened)).toEqual(['one', 'two']);
  });

  it('deleting removes only the chosen one and keeps unreadable lines', async () => {
    const { dir, r } = withThree();
    fs.appendFileSync(file(dir), '{"cut\n');
    const { id } = r.history(FOLDER)[0]!;
    r.remove(FOLDER, id);
    expect(requests(r)).toEqual(['one']);
    expect(fs.readFileSync(file(dir), 'utf8')).toContain('{"cut');
    await errorFrom(() => r.reopen(FOLDER, id));
  });

  it('if the disk fails when saving the current one, does not reopen', async () => {
    const { r } = withThree();
    const failure = vi.spyOn(fs, 'appendFileSync').mockImplementation(() => { throw new Error('full'); });
    expect((await errorFrom(() => r.reopen(FOLDER, r.history(FOLDER)[0]!.id))).kind).toBe('saving');
    failure.mockRestore();
    expect(r.read(FOLDER).request).toBe('three');
  });
});
