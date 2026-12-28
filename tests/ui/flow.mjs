
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { PORTUGUESE } from '../portuguese.ts';
import { open, base, call, passes, pickInSidebar, runScreen, overflowWidth, folder, preferences, simulator, simulate } from './support.mjs';

const analysis = {
  name: 'Tower game', summary: 'Defense game with towers and heroes.', stack: ['Luau'], entry_points: ['src/main.lua'], commands: { run: null, test: 'npm test', build: null },
  structure: [], conventions: [], business_rules: [], sensitive_areas: [], open_questions: [],
};
const request = 'the save button sometimes saves twice';
const interpretation = {
  request_language: 'en', understanding: 'you want one click to save only once.',
  questions: [{ id: 'q', text: 'Where does it happen?', choices: ['On the profile screen', 'On every form'], recommendedOption: 1, reason: 'the button is shared.' }],
  assumptions: [{ id: 'q', text: 'The duplicate shows up in the database.' }, { id: 'r', text: 'The button is the only way to save.' }],
  suggestions: [
    { id: 'q', prompt_text: 'Explain the root cause before fixing it.', reason: 'the defect is intermittent.', recommended: true, risk: null },
    { id: 'r', prompt_text: 'Ask for approval before deleting duplicates.', reason: 'deleting is permanent.', recommended: false, risk: 'records could be lost.' },
  ],
  notices: ['Existing duplicates are not removed.'], relevant_files: [],
};
const generation = {
  destination: 'agent', title: 'Save only once', parts: [{ text: 'Fix the button that saves twice.', origins: ['request'] }, { text: 'x', origins: ['s1'] }],
  terms_used: [{ term: 'Root cause', reason: 'the defect is intermittent' }], suggested_effort: 'medium', images: ['docs/b.png'],
};

/** Everything the person reads or hears: text, tooltip, label and field example. */
const inPortuguese = (pattern) => {
  const portuguese = new RegExp(pattern, 'i');
  const seen = new Set([document.title]);
  for (const node of document.querySelectorAll('body *')) {
    if (['STYLE', 'SCRIPT'].includes(node.tagName)) continue;
    for (const n of node.childNodes) if (n.nodeType === 3 && n.data.trim()) seen.add(n.data.trim());
    for (const name of ['title', 'aria-label', 'placeholder']) if (node.getAttribute(name)) seen.add(node.getAttribute(name));
  }
  // The test folder has an accent on purpose, and its path shows on screen.
  return [...seen].filter((t) => !/[\\/]/.test(t) && portuguese.test(t));
};

async function run() {
  // A choice an old version may have left saved.
  fs.writeFileSync(preferences, JSON.stringify({ language: 'pt-BR' }));
  fs.writeFileSync(path.join(simulator, 'account.json'), '"signedOut"');
  fs.writeFileSync(path.join(simulator, 'chatgpt-account.json'), '"signedOut"');
  simulate({ output: analysis });
  let a = await open();
  const check = async (name) => {
    for (const [width, theme] of [[720, 'dark'], [1240, 'dark'], [1240, 'light']]) {
      await a.screen(width, theme);
      assert.ok((await a.js(overflowWidth)) <= 0, `${name} exceeds the width at ${width}`);
      await a.snapshot(`en-${name}-${width}-${theme}`);
    }
    assert.deepEqual(await a.js(inPortuguese, PORTUGUESE.source), [], name);
  };

  await a.contains('Sign in with your Claude account');
  assert.equal(await a.js(() => document.documentElement.lang), 'en');
  await check('entry');
  passes('the app opens in English, even with Portuguese saved by an old version');
  await a.click('Use ChatGPT');
  await a.contains('Sign in with your ChatGPT account');
  await check('chatgpt-sign-in');
  await a.click('Use Claude');
  await a.contains('Sign in with your Claude account');
  await a.click('Sign in with Claude');
  fs.writeFileSync(path.join(simulator, 'browser'), 'accepted-max');
  await a.contains('Signed in with the Max plan.');
  await a.contains('Which project are we using?');
  await check('project');

  await a.type('form input', path.join(base, 'nothing'));
  await a.click('Open project');
  await a.contains('The folder doesn\'t exist');
  await a.type('form input', folder);
  await a.click('Open project');
  await a.contains('Analysis up to date.');
  assert.ok(fs.readFileSync(call, 'utf8').includes('Write every text of the analysis in English'));
  assert.ok(fs.readFileSync(path.join(folder, '.wish-prompt', 'CONTEXT.md'), 'utf8').includes('## Entry points'));
  await check('request');
  await a.click('Speak');
  await a.contains('Language you will speak');
  assert.ok(await a.js(() => ['English', 'Portuguese', 'Spanish', 'Japanese'].every((l) => [...document.querySelectorAll('[role=dialog] option')].some((o) => o.text === l))));
  await check('voice');
  await a.pressKey('Escape', 27);
  await a.until(() => !document.querySelector('[role=dialog]'));

  await a.type('textarea', request);
  const marked = () => [...document.querySelectorAll('[role=group] button[aria-pressed=true]')].map((b) => b.innerText.trim()).join();
  await a.until(() => document.querySelector('[role=group] button[aria-pressed=true]')?.innerText.trim() === 'Auto');
  await a.click('Image');
  await a.click('Video');
  assert.equal(await a.js(marked), 'Image,Video');
  await check('kinds');
  await a.click('Image');
  await a.click('Video');
  assert.equal(await a.js(marked), 'Auto');
  await a.click('Code');
  await a.click('Auto');
  assert.equal(await a.js(marked), 'Auto');
  await a.click('Video');
  await a.click('Image');
  await a.close();
  a = await open();
  await a.contains('Analysis up to date.');
  assert.equal(await a.js(marked), 'Image,Video');
  passes('type: picks one or more, clearing all goes back to Auto, and the choice is saved');
  simulate({ output: interpretation });
  await a.click('Refine');
  await a.contains('Type: Image + Video');
  assert.ok(JSON.parse(fs.readFileSync(call, 'utf8')).input.includes('<chosen_types>\nimage, video\n'));
  await a.contains('Here\'s what I understood: you want one click');
  await a.contains('You still need to answer question 1; confirm assumptions 1 and 2; decide on suggestions 1 and 2.');
  assert.ok(!(await a.text()).includes('translated into'));
  await check('confirm');
  passes('sign-in, project, request and questions');

  await a.tick('q1', 2);
  await a.type('#free-q1', 'Only on mobile');
  await a.tick('a1', 1);
  await a.tick('a2', 2);
  await a.tick('s1', 0);
  await a.tick('s2', 1);
  await a.contains('Warning: you left out a safety suggestion.');
  await check('answered');
  simulate({ output: generation });
  await a.click('Generate prompt');
  await a.contains('Suggested effort: medium');
  // Decided in English with the prompt in English: the approved text goes in as is.
  assert.equal(await a.js(() => document.querySelector('main textarea').value), 'Fix the button that saves twice.\n\nExplain the root cause before fixing it.');
  await a.contains('Images to attach');
  await a.js(() => document.querySelectorAll('aside details').forEach((d) => { d.open = true; }));
  await check('outcome');
  await a.js(pickInSidebar, 'pt-BR');
  await a.contains('This prompt is in English, and you chose Portuguese (Brazil).');
  await a.click('Change answers');
  await a.contains('You decide in the language of your request. The approved text goes into the prompt translated into Portuguese (Brazil).');
  await check('other-language');
  await a.js(pickInSidebar, 'en');
  passes('answers, prompt, images and switching the prompt language');

  await a.click('Buy me a coffee');
  const opened = path.join(simulator, 'opened.txt');
  for (const end = Date.now() + 5000; !fs.existsSync(opened) && Date.now() < end; ) await new Promise((r) => setTimeout(r, 50));
  assert.equal(fs.readFileSync(opened, 'utf8'), 'https://buymeacoffee.com/yuuseixd');
  passes('donation: the button opens only the fixed address');
  for (const [label, text, name] of [['View context', 'What the app knows', 'context'], ['History', 'On screen now.', 'history'], ['Claude account', 'Signed in with', 'account']]) {
    await a.click(label);
    await a.contains(text);
    await check(name);
    await a.click('Close');
    await a.until(() => !document.querySelector('[role=dialog]'));
  }
  assert.ok(!(await a.js(() => document.querySelector('nav').innerText)).includes('Dictionary'));
  fs.mkdirSync(path.join(folder, 'server'));
  await a.js(() => window.dispatchEvent(new Event('focus')));
  await a.contains('The project structure has changed. We recommend a new analysis.');
  await a.click('See what changed');
  await a.contains('Created: server');
  await check('changes');
  await a.click('Close');
  simulate({ scenario: 'limitEvent' });
  await a.click('Generate again');
  await a.contains('Usage limit reached');
  await check('error');
  passes('windows, changed project and error');

  await a.click('New');
  await a.contains('Your previous request is in the history.');
  await a.until(() => document.querySelector('main textarea')?.value === '');
  assert.equal(await a.js(marked), 'Auto');
  await check('fresh');
  await a.click('History');
  await a.until(() => document.querySelector('[role=dialog] details'));
  await a.js(() => { document.querySelector('[role=dialog] details').open = true; });
  await a.click('Reopen');
  await a.contains('Change answers');
  await a.click('Edit my prompt');
  assert.equal(await a.until(() => document.querySelector('main textarea')?.value), request);
  passes('New starts blank, Edit my prompt keeps the text, and the previous one comes back from the history');

  // Just Prompt: no project, no analysis and no tools.
  fs.rmSync(call);
  await a.click('New project');
  await a.contains('Which project are we using?');
  const buttons = await a.js(() => [...document.querySelectorAll('form button')].map((b) => b.innerText.trim()));
  assert.deepEqual(buttons.slice(0, 3), ['Just Prompt', 'Open project', 'Choose folder']);
  await check('three-buttons');
  await a.click('Just Prompt');
  await a.contains('What do you want to create?');
  assert.equal(fs.existsSync(call), false, 'nothing may be analyzed');
  const label = (n) => [...document.querySelectorAll('button')].some((b) => b.innerText.trim() === n);
  for (const n of ['View context', 'Analyze project', 'Analyze again']) assert.equal(await a.js(label, n), false, n);
  await check('just-prompt');
  await a.type('textarea', 'a website for my bakery');
  simulate({ output: { ...interpretation, relevant_files: ['package.json'] } });
  await a.click('Refine');
  await a.contains('Here\'s what I understood');
  const withoutProject = JSON.parse(fs.readFileSync(call, 'utf8'));
  assert.equal(withoutProject.args[withoutProject.args.indexOf('--tools') + 1], '');
  assert.ok(!withoutProject.input.includes('project_context') && withoutProject.instructionsText.includes('NO PROJECT'));
  await a.tick('q1', 0);
  for (const n of ['a1', 'a2', 's1', 's2']) await a.tick(n, 0);
  simulate({ output: { ...generation, parts: [{ text: 'Build a website for a bakery.', origins: ['request'] }, { text: 'x', origins: ['s1'] }, { text: 'y', origins: ['s2'] }] } });
  await a.click('Generate prompt');
  await a.contains('Suggested effort: medium');
  assert.ok((await a.js(() => document.querySelector('main textarea').value)).startsWith('Build a website for a bakery.'));
  assert.ok(!(await a.text()).includes('Images to attach'));
  await check('just-prompt-result');
  await a.close();
  a = await open();
  await a.contains('No project. Only what you write or say counts.');
  await a.until(() => document.querySelector('main textarea')?.value.startsWith('Build a website'));
  await a.click('New');
  await a.contains('What do you want to create?');
  await a.contains('Recent requests');
  await a.js(() => document.querySelectorAll('nav li button')[1].click());
  await a.contains('We recommend a new analysis.');
  await a.until((p) => document.querySelector('main textarea')?.value === p, request);
  passes('Just Prompt: starts without a project, analyzes nothing, keeps its own request and lives alongside projects');

  assert.ok(!(await a.js(() => [...document.querySelectorAll('button')].map((b) => b.innerText.trim()))).includes('Português'));
  passes('there is no longer a button to switch the screen language');

  assert.deepEqual(a.errors, []);
  await a.close();
}

await runScreen(run);
