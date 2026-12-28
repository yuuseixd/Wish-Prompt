// Prepares and applies updates to the installed app.
//   npm run patch            builds the new version and hands it to the app, which shows the alert
//   Update.cmd               applies it from outside if the app won't open (or: npm run update)
//   Update.cmd --back        undoes the last update
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { applyUpdate, EXE, prepareUpdate, publish, recordVersion, goBack, type FileManifest } from '../src/main/update.ts';

const dist = path.join(import.meta.dirname, '..', 'dist');
const origin = path.join(dist, 'win-unpacked');
const manifestPath = path.join(dist, 'patch.json');
// Whoever installed before 0.15 is still in the folder with the old name.
const [fresh, old] = ['wish-prompt', 'tradutor-de-prompts'].map((p) => path.join(process.env.LOCALAPPDATA ?? '', 'Programs', p)) as [string, string];
const destination = fs.existsSync(path.join(old, EXE)) ? old : fresh;

function reopen(args: string[]): void {
  // Without terminal variables that would change Electron's mode.
  const { ELECTRON_RUN_AS_NODE: _, ...env } = process.env;
  // Any option not handled here goes to the app, such as --user-data-dir in rehearsals.
  spawn(path.join(destination, EXE), args.filter((a) => a !== '--back'), { cwd: destination, env, detached: true, stdio: 'ignore' }).unref();
}

function runMain(args: string[]): void {
  if (args.includes('--prepare')) {
    const list = prepareUpdate(origin);
    fs.writeFileSync(manifestPath, JSON.stringify(list));
    console.log(`Patch ${list.version} is ready.`);
    if (!args.includes('--deliver')) return;
    publish(origin, list, destination);
    console.log('Handed to the installed app: the alert appears when you open it or go back to its window.');
    return;
  }
  if (args.includes('--back')) {
    const { from, to } = goBack(destination);
    recordVersion(destination, to);
    console.log(`Done: went back from version ${from} to ${to}.`);
  } else {
    if (!fs.existsSync(manifestPath)) throw new Error('No patch is ready. Create one with "npm run patch".');
    const { from, to, swappedFiles } = applyUpdate(origin, JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as FileManifest, destination);
    recordVersion(destination, to);
    console.log(swappedFiles.length ? `Done: from version ${from} to ${to}, with ${swappedFiles.length} files replaced.
Your projects, requests and preferences were not touched.` : `The app is already at version ${to}.`);
  }
  reopen(args);
}

try {
  runMain(process.argv.slice(2));
} catch (e) {
  console.error(`\n${(e as Error).message}`);
  process.exitCode = 1;
}
