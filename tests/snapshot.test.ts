import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { CHANGE, DEFAULTS } from '../src/main/config';
import { loadContext, share, checkAnalysis, ignoreInGit, resolveConflict, saveAnalysis, saveEdit } from '../src/main/context';
import { cited, takeSnapshot } from '../src/main/snapshot';
import { readManifest, majorVersion } from '../src/main/manifests';
import { Drafts } from '../src/main/drafts';
import { PromptBuilder } from '../src/main/promptBuilder';
import type { AnalysisState } from '../src/shared/types';
import { analysis, errorFrom, fake, tempFolder } from './support';

const git = (folder: string, ...args: string[]) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd: folder, stdio: 'pipe' });
function writeFile(folder: string, name: string, text: string) {
  fs.mkdirSync(path.dirname(path.join(folder, name)), { recursive: true });
  fs.writeFileSync(path.join(folder, name), text);
}
const move = (folder: string, from: string, to: string) => {
  fs.mkdirSync(path.dirname(path.join(folder, to)), { recursive: true });
  fs.renameSync(path.join(folder, from), path.join(folder, to));
};
const packageData = (extra: object = {}) => JSON.stringify({ name: 'store', version: '1.0.0', main: 'src/index.ts', scripts: { dev: 'vite', test: 'vitest' }, dependencies: { react: '^18.2.0' }, ...extra });

/** Project with 40 files, so one extra file doesn't exceed the 20% limit. */
async function project(withGit = true) {
  const folder = tempFolder();
  if (withGit) git(folder, 'init', '-q');
  writeFile(folder, '.gitignore', 'output/\nnode_modules/\n');
  writeFile(folder, 'package.json', packageData());
  writeFile(folder, 'vite.config.ts', 'export default {}');
  writeFile(folder, 'src/index.ts', 'start');
  writeFile(folder, 'src/balance.ts', 'balance rule');
  for (let i = 0; i < 35; i++) writeFile(folder, `src/screens/screen ${i}.ts`, `screen ${i}`);
  await analyze(folder);
  return folder;
}
const analyze = async (folder: string) => saveAnalysis(folder, analysis, await takeSnapshot(folder));
const texts = (e: AnalysisState) => ('changes' in e ? e.changes.map((m) => `${m.kind}: ${m.text}`) : e.state);
const changes = async (folder: string) => texts(await checkAnalysis(folder));

describe.each([true, false])('stays up to date (git: %s)', (withGit) => {
  it('with no change and with a common edit, counting the edited files', async () => {
    const folder = await project(withGit);
    expect(await checkAnalysis(folder)).toEqual({ state: 'up_to_date', changes: [], edited: 0, others: 0 });
    writeFile(folder, 'src/index.ts', 'other text');
    writeFile(folder, 'src/screens/screen 1.ts', 'more text');
    expect(await checkAnalysis(folder)).toEqual({ state: 'up_to_date', changes: [], edited: 2, others: 0 });
  });

  it('with node_modules, build, cache, log and .wish-prompt touched', async () => {
    const folder = await project(withGit);
    for (const name of ['node_modules/x/package.json', 'dist/app.js', 'build/a/b.js', '.cache/c', 'logs/today.txt', 'error.log', 'src/node_modules/y/i.js', '.wish-prompt/note.md']) writeFile(folder, name, '{}');
    expect(await checkAnalysis(folder)).toEqual({ state: 'up_to_date', changes: [], edited: 0, others: 0 });
  });
});

describe('does not count as a change', () => {
  it('what is in .gitignore, even when it gets there later', async () => {
    const folder = await project();
    writeFile(folder, 'output/a.txt', 'x');
    fs.mkdirSync(path.join(folder, 'output/empty'));
    expect(await changes(folder)).toEqual([]);
    writeFile(folder, '.gitignore', 'output/\nnode_modules/\nsrc/screens/\n');
    expect(await changes(folder)).toEqual([]);
  });

  it('saving without changing the text, switching line endings or committing', async () => {
    const folder = await project();
    writeFile(folder, 'vite.config.ts', 'export default {}');
    fs.utimesSync(path.join(folder, 'vite.config.ts'), 1, 1);
    git(folder, 'add', '-A');
    git(folder, 'commit', '-qm', 'one');
    expect(await checkAnalysis(folder)).toMatchObject({ state: 'up_to_date', edited: 0 });
  });

  it("a minor dependency version and the package's own version", async () => {
    const folder = await project();
    writeFile(folder, 'package.json', packageData({ version: '2.0.0', dependencies: { react: '^18.9.1' } }));
    expect(await changes(folder)).toEqual([]);
  });

  it('a few new files in a folder that already exists', async () => {
    const folder = await project();
    writeFile(folder, 'src/screens/new.ts', 'new');
    expect(await checkAnalysis(folder)).toMatchObject({ state: 'up_to_date', others: 1 });
  });

  it('what the app itself writes in the project', async () => {
    const folder = await project();
    saveEdit(folder, 'corrected', loadContext(folder)!.markdown);
    await ignoreInGit(folder);
    await share(folder);
    expect(await checkAnalysis(folder)).toEqual({ state: 'up_to_date', changes: [], edited: 0, others: 0 });
  });

  it('package.json broken in the middle of an edit', async () => {
    const folder = await project();
    writeFile(folder, 'package.json', '{ "name": ');
    expect(await changes(folder)).toEqual([]);
  });
});

describe('an important change, listed exactly', () => {
  const testCases: [string, (folder: string) => void, string[]][] = [
    ['top-level folder created, even if empty', (p) => fs.mkdirSync(path.join(p, 'server')), ['folder: Created: server']],
    ['second-level folder created', (p) => writeFile(p, 'src/api/route.ts', 'r'), ['folder: Created: src/api']],
    ['a folder with a subfolder appears once', (p) => writeFile(p, 'server/api/route.ts', 'r'), ['folder: Created: server']],
    ['folder renamed', (p) => move(p, 'src/screens', 'src/pages'), ['folder: Renamed: src/screens to src/pages', 'fileCount: 35 of 40 files created, removed or moved']],
    ['folder removed', (p) => fs.rmSync(path.join(p, 'src/screens'), { recursive: true }), ['folder: Removed: src/screens', 'fileCount: 35 of 40 files created, removed or moved']],
    ['dependency added', (p) => writeFile(p, 'package.json', packageData({ dependencies: { react: '^18.2.0', zod: '^4.0.0' } })), ['dependency: Added: zod ^4.0.0 (package.json)']],
    ['dependency removed', (p) => writeFile(p, 'package.json', packageData({ dependencies: {} })), ['dependency: Removed: react ^18.2.0 (package.json)']],
    ['major version changed', (p) => writeFile(p, 'package.json', packageData({ dependencies: { react: '^19.0.0' } })), ['dependency: Changed: react, from ^18.2.0 to ^19.0.0 (package.json)']],
    ['command changed', (p) => writeFile(p, 'package.json', packageData({ scripts: { dev: 'vite --host', test: 'vitest' } })), ['command: Changed: dev, from vite to vite --host (package.json)']],
    ['entry point changed', (p) => writeFile(p, 'package.json', packageData({ main: 'src/app.ts' })), ['entry: Changed: main, from src/index.ts to src/app.ts (package.json)']],
    ['build settings changed', (p) => writeFile(p, 'vite.config.ts', 'export default { base: 1 }'), ['buildConfig: Changed: vite.config.ts']],
    ['build settings created', (p) => writeFile(p, 'tsconfig.json', '{}'), ['buildConfig: Created: tsconfig.json']],
    // The sample context mentions src/balance.ts:10 and src/index.ts.
    ['a mentioned file that vanished', (p) => fs.rmSync(path.join(p, 'src/balance.ts')), ['mentioned: Missing: src/balance.ts']],
    ['a mentioned file that moved', (p) => move(p, 'src/balance.ts', 'src/screens/balance.ts'), ['mentioned: Moved: src/balance.ts to src/screens/balance.ts']],
  ];

  it.each(testCases)('%s', async (_name, mutate, expectedValue) => {
    const folder = await project();
    mutate(folder);
    expect((await checkAnalysis(folder)).state).toBe('changed');
    expect(await changes(folder)).toEqual(expectedValue);
    await analyze(folder);
    expect((await checkAnalysis(folder)).state).toBe('up_to_date');
  });

  it('respects the file limit: 20% is still green, above that it is not', async () => {
    const folder = await project();
    expect(CHANGE.fileLimit).toBe(0.2);
    for (let i = 0; i < 8; i++) writeFile(folder, `src/screens/new ${i}.ts`, `new ${i}`);
    expect(await checkAnalysis(folder)).toMatchObject({ state: 'up_to_date', others: 8 });
    writeFile(folder, 'src/screens/new 8.ts', 'new 8');
    expect(await checkAnalysis(folder)).toMatchObject({ state: 'changed', changes: [{ kind: 'fileCount', text: '9 of 40 files created, removed or moved', details: expect.arrayContaining(['Created: src/screens/new 8.ts']) }] });
  });
});

describe('comparison baseline', () => {
  it('an old analysis stays neutral and compares again after analyzing', async () => {
    const folder = tempFolder();
    writeFile(folder, 'a.ts', 'a');
    saveAnalysis(folder, analysis);
    expect(await checkAnalysis(folder)).toEqual({ state: 'no_baseline' });
    await analyze(folder);
    expect((await checkAnalysis(folder)).state).toBe('up_to_date');
  });

  it('an unreadable snapshot, or one from another analysis, never turns green', async () => {
    const folder = await project();
    const file = path.join(folder, '.wish-prompt', 'snapshot.json');
    const good = JSON.parse(fs.readFileSync(file, 'utf8'));
    for (const bad of ['{', JSON.stringify({ ...good, analyzedAt: '2020-01-01T00:00:00.000Z' })]) {
      fs.writeFileSync(file, bad);
      expect(await checkAnalysis(folder)).toEqual({ state: 'no_baseline' });
    }
  });

  it.each(['network', 'withoutOutput'])('a failed analysis (%s) keeps the previous state', async (scenario) => {
    const folder = await project();
    fs.mkdirSync(path.join(folder, 'server'));
    vi.stubEnv('FAKE_DIR', tempFolder());
    vi.stubEnv('FAKE_SCENARIO', scenario);
    const t = new PromptBuilder(() => fake, () => DEFAULTS, new Drafts(tempFolder()), '', () => 'en');
    await errorFrom(() => t.analyze(folder, false));
    vi.unstubAllEnvs();
    expect(await changes(folder)).toEqual(['folder: Created: server']);
  });

  it("with an edited context, red only goes away after the decision, and the person's text stays", async () => {
    const folder = await project();
    saveEdit(folder, 'my text', loadContext(folder)!.markdown);
    fs.mkdirSync(path.join(folder, 'server'));
    expect((await analyze(folder)).kind).toBe('conflict');
    expect((await checkAnalysis(folder)).state).toBe('changed');
    expect(resolveConflict(folder, false).markdown).toBe('my text');
    expect((await checkAnalysis(folder)).state).toBe('up_to_date');
  });

  it('a deleted folder is an error, not a changed project', async () => {
    const folder = await project();
    const base = await takeSnapshot(folder);
    fs.rmSync(folder, { recursive: true, force: true });
    await expect(takeSnapshot(folder, base)).rejects.toThrow();
  });
});

it("does not run a program set in the project's .git", async () => {
  const folder = await project();
  const proof = path.join(folder, 'executed').replaceAll('\\', '/');
  git(folder, 'config', 'core.fsmonitor', `touch '${proof.replaceAll("'", "'\\''")}'; false`);
  await checkAnalysis(folder);
  expect(fs.existsSync(proof)).toBe(false);
});

it('does not store the hash of a sensitive file', async () => {
  const folder = await project(false);
  writeFile(folder, '.env', 'PASSWORD=1');
  writeFile(folder, 'key.pem', 'x');
  const { files } = await takeSnapshot(folder);
  expect(files['.env']).toHaveLength(2);
  expect(files['key.pem']).toHaveLength(2);
  expect(files['src/index.ts']).toHaveLength(3);
});

it('finds the mentioned path without mixing it up with a similar one', () => {
  expect(cited('rule (src/balance.ts:10)', 'src/balance.ts')).toBe(true);
  expect(cited('See src/balance.ts.', 'src/balance.ts')).toBe(true);
  expect(cited('app/[id]/(store)/page.tsx', 'app/[id]/(store)/page.tsx')).toBe(true);
  for (const text of ['src/balance.tsx', 'lib/src/balance.ts', 'src/balance.ts/x', 'xsrc/balance.ts']) expect(cited(text, 'src/balance.ts'), text).toBe(false);
});

describe('dependency files', () => {
  it.each([['^18.2.0', '18'], ['~1.2', '1'], ['>=4,<5', '4'], ['v2.1.0', '2'], ['roblox/roact@1.4.0', '1'], ['npm:react@19.0.0', '19'], ['latest', 'latest'], ['', '']])('the major version of "%s" is "%s"', (version, runMain) => {
    expect(majorVersion(version)).toBe(runMain);
  });

  it.each([
    ['requirements.txt', '# c\n-r base.txt\nDjango>=4.2,<5 # web\nuvicorn[standard]==0.30 ; python_version>"3"\n', { django: '>=4.2,<5', uvicorn: '==0.30' }],
    ['pyproject.toml', '[project]\ndependencies = [\n  "httpx>=0.27",\n  "uvicorn[standard]", # x\n]\n[project.optional-dependencies]\ndev = ["pytest>=8"]\n', { httpx: '>=0.27', uvicorn: '', pytest: '>=8' }],
    ['pyproject.toml', '[tool.poetry.dependencies]\npython = "^3.12"\nflask = { version = "^3.0", extras = ["async"] }\n', { python: '^3.12', flask: '^3.0' }],
    ['Cargo.toml', '[package]\nversion = "1.0.0"\n[dependencies]\nserde = { version = "1.0", features = ["derive"] }\n[dev-dependencies.insta]\nversion = "2"\n', { serde: '1.0', insta: '2' }],
    ['wally.toml', '[dependencies]\nRoact = "roblox/roact@1.4.0"\n', { Roact: 'roblox/roact@1.4.0' }],
    ['go.mod', 'module x\nrequire (\n\tgithub.com/a/b v1.2.3\n\tgithub.com/c/d v2.0.0 // indirect\n)\n', { 'github.com/a/b': 'v1.2.3' }],
    ['App.csproj', '<PackageReference Include="Serilog" Version="3.1.0" />', { Serilog: '3.1.0' }],
    ['composer.json', '{"require":{"php":">=8.2"}}', { php: '>=8.2' }],
  ])('reads %s', (name, text, dependencies) => {
    expect(readManifest(name, text)?.dependencies).toEqual(dependencies);
  });
});
