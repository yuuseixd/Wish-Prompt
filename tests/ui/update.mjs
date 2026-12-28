// Screen test for the internet update, with a fake GitHub on this computer. No installer runs: the app records what it would run.
import assert from 'node:assert/strict';
import { createHash, generateKeyPairSync, randomBytes } from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { signRelease } from '../../src/main/newVersion.ts';
import { open, base, passes, sleep, runScreen, overflowWidth, simulate } from './support.mjs';

const { privateKey, publicKey } = generateKeyPairSync('ed25519');
const EXE = randomBytes(3 * 1024 * 1024);
const name = 'Wish-Prompt-Setup-99.0.0.exe';
const github = { exe: EXE, pauseMs: 0, requests: 0 };
const server = http.createServer(async (request, answer) => {
  const rootDir = `http://127.0.0.1:${server.address().port}`;
  if (request.url === '/latest') {
    github.requests++;
    return answer.end(JSON.stringify({ tag_name: 'v99.0.0', assets: [{ name: name, size: EXE.length, browser_download_url: `${rootDir}/exe` }, { name: `${name}.sig`, size: 89, browser_download_url: `${rootDir}/sig` }] }));
  }
  if (request.url === '/sig') return answer.end(signRelease('99.0.0', createHash('sha256').update(EXE).digest('hex'), privateKey));
  for (let i = 0; i < 10 && !answer.destroyed; i++) {
    answer.write(github.exe.subarray((i * EXE.length) / 10, ((i + 1) * EXE.length) / 10));
    await sleep(github.pauseMs);
  }
  answer.end();
});

const strip = () => document.querySelector('section[aria-label="App update"]')?.innerText ?? '';
const noted = path.join(base, 'installer.json');
const downloaded = path.join(base, 'data', 'update', name);

async function run() {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  process.env.WISH_PROMPT_RELEASES = JSON.stringify({ address: `http://127.0.0.1:${server.address().port}/latest`, key: publicKey.export({ type: 'spki', format: 'pem' }) });
  process.env.WISH_PROMPT_INSTALLER = noted;

  let a = await open();
  await a.contains('Version 99.0.0 is available. The app downloads 3 MB, then closes and reopens.');
  for (const [theme, width] of [['light', 1240], ['dark', 1240], ['light', 720]]) {
    await a.screen(width, theme);
    assert.ok((await a.js(overflowWidth)) <= 0);
    await a.snapshot(`internet-${theme}-${width}`);
  }
  await a.screen(1240, 'light');
  await a.js(() => window.dispatchEvent(new Event('focus')));
  await sleep(200);
  assert.equal(github.requests, 1);
  assert.ok(!fs.existsSync(downloaded));
  passes('a published version shows up on opening, without downloading anything, and GitHub is not queried every time the window gets focus');

  github.exe = Buffer.from(EXE);
  github.exe[5000] ^= 1;
  await a.click('Update now');
  await a.contains("Version 99.0.0 wasn't installed. The downloaded file failed the security check and was deleted. Nothing was installed.");
  await a.js(() => window.dispatchEvent(new Event('focus')));
  await sleep(200);
  await a.contains("Version 99.0.0 wasn't installed.");
  await a.snapshot('internet-tampered');
  assert.ok(!fs.existsSync(noted) && !fs.existsSync(downloaded));
  passes('a tampered file is deleted, does not run, and the app stays open');

  github.exe = EXE;
  github.pauseMs = 300;
  await a.click('Just Prompt');
  await a.type('main textarea', 'a request in the middle of the download');
  await a.click('Try again');
  await a.contains('Downloading: 50%. You can keep using the app.');
  await a.snapshot('internet-downloading');
  simulate({ scenario: 'stuck' });
  await a.click('Refine');
  await a.contains('Version 99.0.0 is available. You can update once the current task finishes.');
  assert.ok(fs.existsSync(downloaded) && !fs.existsSync(noted));
  passes('you can work during the download, and a running task is not interrupted');

  await a.click('Cancel');
  await a.contains('The app closes and reopens in a few seconds.');
  const didClose = a.didClose();
  await a.click('Update now').catch(() => undefined);
  await didClose;
  assert.deepEqual(JSON.parse(fs.readFileSync(noted, 'utf8')), [downloaded, '--updated', '/S', '--force-run']);
  assert.ok(fs.readFileSync(downloaded).equals(EXE));
  passes('with the file already downloaded, closes the app and hands the installer only the verified file');

  server.close();
  server.closeAllConnections();
  a = await open();
  await a.until((t) => document.querySelector('main textarea')?.value === t, 'a request in the middle of the download');
  await sleep(500);
  assert.equal(await a.js(strip), '');
  assert.deepEqual(a.errors, []);
  passes('the request is still there after updating, and offline the app opens with no alert or error');
  await a.close();
}

await runScreen(run);
server.close();
server.closeAllConnections();
