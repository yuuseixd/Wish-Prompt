// Sign-in screen test, with a simulated Claude Code. Doesn't open the browser or touch the real account.
// Usage: same as main.mjs. Both can run at the same time.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { open, analysis, passes, runScreen, overflowWidth, folder, simulator, simulate } from './support.mjs';

const account = (who) => fs.writeFileSync(path.join(simulator, 'account.json'), JSON.stringify(who));
const browser = (answer) => fs.writeFileSync(path.join(simulator, 'browser'), answer);
const call = path.join(simulator, 'login-call.json');
const mainWindow = () => document.querySelector('[role=dialog]')?.innerText ?? '';

async function run() {
  simulate({ output: analysis });
  account('signedOut');
  let a = await open();
  const shots = async (name) => {
    for (const [theme, width] of [['light', 1240], ['dark', 1240], ['light', 720]]) {
      await a.screen(width, theme);
      assert.ok((await a.js(overflowWidth)) <= 0, `${name} exceeds the width at ${width}`);
      await a.snapshot(`${name}-${theme}-${width}`);
    }
    await a.screen(1240, 'light');
  };
  await a.contains('Sign in with your Claude account');
  assert.equal(await a.js(() => document.querySelector('form input')), null);
  assert.equal(fs.existsSync(call), false);
  await shots('login-start');
  passes('someone signed out sees the start screen, and no sign-in starts by itself');

  await a.click('Sign in with Claude');
  await a.contains('Finish signing in in your browser');
  await shots('login-waiting');
  await a.until(() => true);
  while (!fs.existsSync(call)) await new Promise((r) => setTimeout(r, 30));
  assert.deepEqual(JSON.parse(fs.readFileSync(call, 'utf8')).args, ['auth', 'login', '--claudeai']);
  await a.click('Cancel sign-in');
  await a.contains('Sign in with Claude');
  assert.ok(!(await a.text()).includes("Sign-in didn't finish"));
  passes('canceling goes back to the choice, with no error message');

  await a.click('Sign in with Claude');
  browser('declined');
  await a.contains("Sign-in didn't finish");
  await a.contains('claude auth login');
  await shots('login-failed');
  await a.click('Sign in with Claude');
  browser('accepted');
  await a.contains('Which project are we using?');
  await a.contains('Signed in with the Pro plan.');
  assert.ok(!(await a.js(() => document.documentElement.outerHTML)).includes('LOGIN-SECRET'));
  passes('a failure explains and lets you repeat; after signing in, the app goes on by itself and nothing from the sign-in reaches the screen');

  await a.type('form input', folder);
  await a.click('Open project');
  await a.contains('Analysis up to date.');
  await a.click('Claude account');
  await a.contains('Signed in with the Pro plan.');
  assert.ok(!(await a.js(mainWindow)).includes('@'));
  await shots('account-window');
  await a.click('Refresh plan');
  await a.contains('Sign in to Claude');
  await shots('account-refreshing');
  browser('accepted-max');
  await a.contains('Signed in with the Max plan.');
  await a.until(() => !document.querySelector('[role=dialog]'));
  passes('a plan change shows up after "Refresh plan"');
  await a.click('Claude account');
  await a.click('Switch account');
  await a.contains('Switching applies to the whole computer');
  await shots('account-switch');
  await a.click('Close');
  await a.until(() => !document.querySelector('[role=dialog]'));
  await a.click('Claude account');
  await a.click('Sign out');
  await a.contains('Sign out of Claude?');
  await shots('account-sign-out');
  assert.equal(JSON.parse(fs.readFileSync(path.join(simulator, 'account.json'), 'utf8')), 'max');
  await a.click('Sign out');
  await a.contains("You haven't signed in on this computer yet, or your sign-in expired.");
  assert.ok((await a.text()).includes('Tower game'));
  await shots('account-expired');
  passes('account: shows the plan, signing out asks for confirmation and the project stays on screen');

  await a.js(() => document.querySelector('.MuiAlert-message button').click());
  await a.click('Sign in with Console');
  browser('accepted');
  await a.contains('Signed in with pay-as-you-go billing.');
  await a.until(() => !document.querySelector('[role=dialog]') && !document.body.innerText.includes("You haven't signed in"));
  await a.close();
  a = await open();
  await a.contains('Connected');
  await a.click('Claude account');
  await a.contains('Signed in with pay-as-you-go billing.');
  passes('a Console sign-in lasts after reopening the app');

  await a.click('Switch account');
  await a.click('Sign in with Claude');
  browser('accepted');
  await a.contains('Signed in with the Pro plan.');
  await a.until(() => !document.querySelector('[role=dialog]'));
  account('key');
  await a.close();
  a = await open();
  await a.contains('Claude Code is set to pay-as-you-go billing');
  await shots('account-key');
  await a.click('Choose how to continue');
  await shots('account-key-window');
  await a.click('Accept pay-as-you-go billing');
  await a.contains('Signed in with pay-as-you-go billing.');
  await a.until(() => !document.body.innerText.includes('Choose how to continue'));
  passes('someone signed in with the subscription does not start paying per use without agreeing');

  account('ok');
  for (const [scenario, title, message, status] of [
    ['ancient', 'This Claude Code is too old', 'This PC has Claude Code 2.1.200, and the app needs 2.1.295 or newer.', 'Needs an update'],
    ['mute', "Claude Code can't be used right now", "didn't answer when the app asked for its version", 'Not working'],
  ]) {
    simulate({ output: analysis, scenario });
    await a.close();
    a = await open();
    await a.contains(title);
    await a.contains(message);
    await a.contains(status);
    await a.contains('See how');
    await shots(`program-${scenario}`);
  }
  await a.js(() => { document.querySelector('details').open = true; });
  await a.contains('Exit code 9');
  await shots('program-details');
  simulate({ output: analysis });
  await a.click('Check again');
  await a.until(() => !document.body.innerText.includes("can't be used right now"));
  passes('an old or damaged Claude Code: says what happened, the version and what to do, and goes on after fixing it');

  simulate({ output: analysis, scenario: 'dropped' });
  await a.type('textarea', 'fix the shop');
  await a.click('Refine');
  await a.contains('Claude Code stopped before finishing');
  await a.contains('Claude Code said: internal failure');
  await a.contains('Connected');
  await a.js(() => { document.querySelector('details').open = true; });
  await a.contains('Claude Code 2.1.357');
  await shots('program-stopped');
  await a.click('Copy details');
  await a.until(() => /details copied|Couldn't copy/.test(document.body.innerText));
  passes('a failure in the middle of a request shows the reason and the details, without signing anyone out');

  assert.deepEqual(a.errors, []);
  await a.close();
}

await runScreen(run);
