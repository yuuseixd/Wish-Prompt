import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { share, alreadyShared } from '../src/main/context';
import { Projects } from '../src/main/projects';
import { tempFolder } from './support';

const writeFile = (folder: string, name: string, text: string) => {
  fs.mkdirSync(path.dirname(path.join(folder, name)), { recursive: true });
  fs.writeFileSync(path.join(folder, name), text);
};

describe('share with other agents', () => {
  it('adds the line once, without touching the rest', async () => {
    const folder = tempFolder();
    expect(alreadyShared(folder)).toBe(false);
    writeFile(folder, 'CLAUDE.md', '# Rules\nUse tabs');
    await share(folder);
    await share(folder);
    expect(fs.readFileSync(path.join(folder, 'CLAUDE.md'), 'utf8')).toBe('# Rules\nUse tabs\n@.wish-prompt/CONTEXT.md\n');
    expect(alreadyShared(folder)).toBe(true);
  });

  it('creates CLAUDE.md when it does not exist', async () => {
    const folder = tempFolder();
    await share(folder);
    expect(fs.readFileSync(path.join(folder, 'CLAUDE.md'), 'utf8')).toBe('@.wish-prompt/CONTEXT.md\n');
  });
});

describe('recent projects', () => {
  const p = (name: string) => ({ folder: `C:\\${name}`, name, context: null });

  it('puts the last one opened first, without repeating, and forgets only from the list', () => {
    const dir = tempFolder();
    const projects = new Projects(dir);
    for (const name of ['a', 'b', 'a']) projects.register(p(name));
    expect(new Projects(dir).list().map((x) => x.name)).toEqual(['a', 'b']);
    projects.forget('C:\\a');
    expect(projects.list().map((x) => x.name)).toEqual(['b']);
  });

  it('the name the person gave lasts after analyzing, reopening and removing from the list, and does not change the folder', () => {
    const dir = tempFolder();
    const projects = new Projects(dir);
    projects.register(p('a'));
    projects.rename('C:\\a', '  My   game ');
    projects.register({ ...p('a'), name: 'Name from the analysis' });
    expect(new Projects(dir).list()).toEqual([{ folder: 'C:\\a', name: 'My game', analyzedAt: null }]);
    projects.forget('C:\\a');
    projects.register(p('a'));
    expect(projects.givenNameOf('C:\\a')).toBe('My game');
    projects.rename('C:\\a', ' ');
    expect(projects.list()[0]!.name).toBe('a');
    fs.writeFileSync(path.join(dir, 'names.json'), '{broken');
    expect(projects.list()[0]!.name).toBe('a');
  });
});
