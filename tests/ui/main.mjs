// Screen test: opens the real app with a simulated Claude Code. Doesn't use your subscription.
// Usage: npm run test:ui                (builds first)
//        node tests/ui/main.mjs <folder> (also saves pictures of the screens in that folder)
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { open, analysis, base, call, passes, sleep, pickInSidebar, pickedInSidebar, runScreen, installed, overflowWidth, folder, simulator, simulate } from './support.mjs';
import { CORRECTED, EDITED, generation, interpretation, request } from '../hero-dj.ts';

// The block at the top and the list item must show the same state, with icon, text and color.
const state = () => {
  const top = document.querySelector('header');
  const item = document.querySelector('nav [aria-current]');
  return {
    state: top.dataset.state,
    text: top.querySelector('[role=status]').innerText,
    short: item.innerText.split('\n').at(-1).trim(),
    iconList: [top, item].every((x) => x.querySelector('svg')),
    sameColor: getComputedStyle(top.querySelector('svg')).color === getComputedStyle(item.querySelector('svg')).color,
    // Only a changed project gets a frame.
    outline: getComputedStyle(top).borderTopColor !== 'rgba(0, 0, 0, 0)',
  };
};
const returnToWindow = () => window.dispatchEvent(new Event('focus'));
const selection = () => [...document.querySelectorAll('main input[type=radio]:checked')].map((i) => `${i.name}:${i.closest('label').innerText.replace(/\s+/g, ' ')}`);
const canGenerate = () => [...document.querySelectorAll('button')].some((b) => /^Generate (prompt|again)$/.test(b.innerText) && !b.disabled);
const CTRL = 2;

async function run() {
  let a = await open();
  // The theme is the app's real one, so the test's theme simulation steps aside.
  await a.screen(1240, null);
  const dark = () => matchMedia('(prefers-color-scheme: dark)').matches;
  const background = () => getComputedStyle(document.body).backgroundColor;
  await a.until(() => document.querySelector('form'));
  const [beforeDark, beforeBackground] = [await a.js(dark), await a.js(background)];
  await a.click(beforeDark ? 'Light theme' : 'Dark theme');
  await a.until((v) => matchMedia('(prefers-color-scheme: dark)').matches !== v, beforeDark);
  assert.notEqual(await a.js(background), beforeBackground);
  await a.close();
  a = await open();
  await a.screen(1240, null);
  await a.until(() => document.querySelector('form'));
  assert.equal(await a.js(dark), !beforeDark);
  await a.click(beforeDark ? 'Dark theme' : 'Light theme');
  await a.until((v) => matchMedia('(prefers-color-scheme: dark)').matches === v, beforeDark);
  passes('the theme button switches both ways and the choice is saved');
  await a.screen(1240, 'light');
  simulate({ output: analysis });
  await a.type('form input', folder);
  await a.click('Open project');
  await a.contains('Tower game');
  await a.contains('Analysis up to date.');

  const promptLanguage = (value) => a.js(pickInSidebar, value);
  await a.until(pickedInSidebar, 'en');
  for (const width of [720, 1240]) {
    await a.screen(width, 'light');
    assert.ok((await a.js(overflowWidth)) <= 0);
    await a.snapshot(`prompt-language-${width}`);
  }
  await promptLanguage('pt-BR');
  await a.until(pickedInSidebar, 'pt-BR');
  passes('prompt language: English by default, switched next to the theme');

  const field = () => document.querySelector('textarea').value;
  await a.type('textarea', 'already here');
  await a.click('Speak');
  await a.contains('The audio goes to Anthropic');
  assert.equal(fs.existsSync(path.join(simulator, 'dictation-call.json')), false);
  for (const theme of ['dark', 'light']) {
    await a.screen(1240, theme);
    await a.snapshot(`voice-choice-${theme}`);
  }
  await a.click('Not now');
  await a.until(() => !document.querySelector('[role=dialog]'));
  assert.equal((await a.js(() => window.wishPrompt.beginDictation('claude'))).error?.kind, 'dictation');
  assert.equal(fs.existsSync(path.join(simulator, 'dictation-call.json')), false);
  passes('voice: the first time explains where the audio goes, and "Not now" turns nothing on');

  const ask = (o) => navigator.mediaDevices.getUserMedia(o).then((f) => { f.getTracks().forEach((x) => x.stop()); return 'allowed'; }, (e) => e.name);
  assert.deepEqual([await a.js(ask, { video: true }), await a.js(ask, { video: true, audio: true }), await a.js(ask, { audio: true })], ['NotAllowedError', 'NotAllowedError', 'allowed']);
  passes('the camera stays blocked');

  const dictate = (data) => fs.writeFileSync(path.join(simulator, 'dictation.json'), JSON.stringify(data));
  const session = () => JSON.parse(fs.readFileSync(path.join(simulator, 'dictation-call.json'), 'utf8'));
  const died = async (pid) => {
    for (let i = 0; i < 40; i++, await sleep(50)) try { process.kill(pid, 0); } catch { return true; }
    return false;
  };
  const speakIn = (v) => {
    const list = document.querySelector('[role=dialog] select, [name=speech-language]');
    list.value = v;
    list.dispatchEvent(new Event('change', { bubbles: true }));
  };
  const box = () => document.querySelector('[name=speech-language]')?.value;
  assert.equal(await a.js(box), undefined, "without the person's yes, only the speak button appears");
  const speech = 'create a debounce hook in the search field and run lint before the commit';
  dictate({ speech, trust: true });
  await a.click('Speak');
  await a.until(() => document.querySelector('[role=dialog] select')?.options.length === 20);
  await a.js(speakIn, 'pt');
  await a.until(() => document.querySelector('[role=dialog] select').value === 'pt');
  await a.click('Use Claude dictation');
  await a.contains('Claude dictation ready');
  assert.equal(await a.js(box), 'pt');
  assert.equal(session().settings.language, 'pt');
  await a.snapshot('dictation-ready');
  await a.click('Speak');
  await a.contains('Listening with Claude dictation');
  const seen = new Set();
  await a.until((v) => { (window.seen ??= new Set()).add(document.querySelector('textarea').value); return document.querySelector('textarea').value === v; }, `already here ${speech}`);
  for (const v of await a.js(() => [...window.seen])) seen.add(v);
  assert.ok(seen.size >= 4, `only ${seen.size} partial texts`);
  assert.ok([...seen].every((v) => `already here ${speech}`.startsWith(v.trim())));
  assert.equal(await a.js(() => document.querySelector('textarea').readOnly), true);
  for (const [theme, width] of [['light', 1240], ['dark', 1240], ['light', 720]]) {
    await a.screen(width, theme);
    assert.ok((await a.js(overflowWidth)) <= 0);
    await a.snapshot(`dictation-listening-${theme}-${width}`);
  }
  await a.screen(1240, 'light');
  await a.click('Stop');
  await a.contains('Claude dictation ready');
  assert.equal(await a.js(field), `already here ${speech}`);
  assert.ok(await a.js(() => document.activeElement.tagName === 'TEXTAREA' && document.activeElement.selectionStart === document.activeElement.value.length));
  passes('Claude dictation: words enter the field while the person speaks, and "Stop" settles the text');

  await a.click('Speak');
  await a.contains('Listening with Claude dictation');
  await sleep(300);
  await a.click('Cancel');
  await a.until((v) => document.querySelector('textarea').value === v, `already here ${speech}`);
  await a.contains('Claude dictation ready');
  passes('canceling dictation discards only the speech');

  const first = session().pid;
  await a.close();
  assert.ok(await died(first));
  dictate({ speech, withoutMicrophone: true });
  a = await open();
  await a.contains('Claude dictation ready');
  assert.equal(await a.js(box), 'pt', 'the spoken language stays saved');
  assert.notEqual(session().pid, first);
  passes('the choice is saved, and Claude Code opens with the app and closes with it');

  await a.click('Speak');
  await a.contains('Windows blocked the microphone');
  await a.until((v) => document.querySelector('textarea').value === v, `already here ${speech}`);
  for (const width of [720, 1240]) {
    await a.screen(width, 'light');
    assert.ok((await a.js(overflowWidth)) <= 0);
    await a.snapshot(`dictation-failed-${width}`);
  }
  passes('if dictation fails, gives the reason and the request stays as it was');

  const second = session().pid;
  dictate({ speech });
  // With the real mouse: the list opens fully inside the window, with all 20 languages and the option to turn off.
  const opened = () => document.querySelector('[name=speech-language]').matches(':open');
  const spot = (v) => { if (!v) document.querySelector('[name=speech-language]').scrollIntoView({ block: 'center' }); const r = (v ? document.querySelector(`[name=speech-language] option[value=${v}]`) : document.querySelector('[name=speech-language]')).getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2, top: r.top, end: r.bottom }; };
  assert.equal(await a.js(() => document.querySelectorAll('[name=speech-language] option').length), 21);
  for (const [width, height, theme] of [[720, 560, 'light'], [1240, 900, 'dark'], [1240, 900, 'light']]) {
    await a.screen(width, theme, height);
    // Opening at the very moment the window changes size, which nobody does by hand, sometimes uses the old position.
    await sleep(150);
    const c = await a.js(spot);
    await a.mouse(c.x, c.y);
    await a.until(opened);
    const { top, end } = await a.js(spot, 'pt');
    if (height === 900) assert.ok(top > c.y, `with room below, the list opens downward: ${top}, click at ${c.y}`);
    assert.ok(top >= 0 && end <= height, `the current language shows in the list: ${top} a ${end} at ${height}`);
    assert.ok((await a.js(overflowWidth)) <= 0);
    await a.snapshot(`speech-language-${theme}-${width}`);
    await a.pressKey('Escape', 27);
    await a.until(() => !document.querySelector('[name=speech-language]').matches(':open'));
  }
  const middle = await a.js(spot);
  await a.mouse(middle.x, middle.y);
  await a.until(opened);
  await a.js(() => document.querySelector('[name=speech-language] option[value=en]').scrollIntoView({ block: 'center' }));
  const englishOption = await a.js(spot, 'en');
  await a.mouse(englishOption.x, englishOption.y);
  await a.until(() => document.querySelector('[name=speech-language]').value === 'en');
  assert.ok(await died(second));
  await a.contains('Claude dictation ready');
  assert.equal(session().settings.language, 'en');
  passes('switching the spoken language reopens dictation in it and is saved');
  const third = session().pid;
  await a.js(speakIn, 'turnOff');
  await a.until(() => !document.querySelector('[name=speech-language]'));
  assert.ok(await died(third));
  assert.deepEqual(Object.keys(JSON.parse(fs.readFileSync(path.join(base, 'data', 'preferences.json'), 'utf8'))).sort(), ['promptLanguage', 'speech', 'theme']);
  assert.equal((await a.js(() => window.wishPrompt.beginDictation('claude'))).error?.kind, 'dictation');
  passes('turning dictation off closes Claude Code, and it only comes back with another yes');

  await a.type('textarea', request);
  simulate({ output: interpretation });
  await a.pressKey('Enter', 13, CTRL);
  await a.contains('Confirm before generating the prompt');

  const center = await a.js(() => { const sidebar = document.querySelector('aside').innerText; return document.querySelector('main').innerText.replace(sidebar, ''); });
  const sidebar = await a.js(() => document.querySelector('aside').innerText);
  for (const { prompt_text } of interpretation.suggestions) assert.ok(center.includes(prompt_text) && !sidebar.includes(prompt_text));
  assert.ok(sidebar.includes(interpretation.notices[0]) && !center.includes(interpretation.notices[0]));
  passes('DJ hero: 2 suggestions in the center and 1 notice on the side');
  assert.deepEqual(await a.js(selection), []);
  assert.ok(center.includes('0 of 9 answered'));
  // With no choice made, the person sees the type the AI worked out.
  assert.ok(center.includes('Type: Code (auto)'));
  passes('nothing comes preselected');
  await a.snapshot('1-nothing-answered');

  const tryToBypass = async (missing) => {
    fs.rmSync(call, { force: true });
    assert.equal(await a.js(canGenerate), false);
    await a.pressKey('Enter', 13, CTRL);
    const r = await a.js((p) => window.wishPrompt.generate(p), folder);
    assert.equal(r.error?.kind, 'unanswered');
    assert.ok(r.error.message.includes(missing), r.error.message);
    assert.equal(fs.existsSync(call), false);
  };
  await tryToBypass('questions 1, 2 and 3');
  passes('blocked on the button, on Ctrl+Enter and on the direct call');

  await a.js(() => document.querySelector('input[name=q1]').focus());
  await a.pressKey(' ', 32, 0, ' ');
  await a.pressKey('ArrowRight', 39);
  await a.until((m) => document.querySelectorAll('input[name=q1]')[m].checked, 1);
  const focused = await a.js(() => { const l = document.activeElement.closest('label'); return { outlineShape: getComputedStyle(l).outlineStyle, signal: l.innerText.includes('✓') }; });
  assert.deepEqual(focused, { outlineShape: 'solid', signal: true });
  await a.pressKey('Tab', 9);
  assert.equal(await a.js(() => document.activeElement.name), 'q2');
  passes('keyboard: space, arrows and Tab, with visible focus and a mark on the chosen one');

  await a.tick('q2', 2);
  await a.until(() => document.activeElement.id === 'free-q2');
  await a.tick('q3', 0);
  await a.tick('a3', 1);
  await a.tick('a4', 2);
  assert.equal(await a.until(() => document.querySelector('#free-a4')?.value), interpretation.assumptions[3].text);
  await a.type('#free-a4', CORRECTED);
  await a.tick('s1', 1);
  await a.contains('You still need to write the text for question 2; confirm assumptions 1 and 2; decide on suggestion 2.');
  passes('an empty Other does not count and the footer says what is missing');
  await a.snapshot('2-partial');

  const before = await a.js(selection);
  await a.close();
  a = await open();
  await a.contains('Confirm before generating the prompt');
  assert.deepEqual(await a.js(selection), before);
  assert.equal(await a.js(() => document.querySelector('#free-a4').value), CORRECTED);
  passes('closing and opening halfway through the answers loses nothing');

  await a.type('#free-q2', 'A taiko frog');
  await a.click('Confirm the rest (2)');
  assert.deepEqual((await a.js(selection)).filter((m) => m.startsWith('a')).map((m) => m.slice(0, 5)), ['a1:✓ ', 'a2:✓ ', 'a3:✓ ', 'a4:✓ ']);
  assert.ok((await a.js(selection)).includes('a3:✓ No'));
  await tryToBypass('suggestion 2');
  await a.click('Include the rest (1)');
  assert.ok((await a.js(selection)).includes('s1:✓ Leave out'));
  await a.tick('s2', 2);
  await a.type('#free-s2', ' ');
  await tryToBypass('write the text for suggestion 2');
  await a.type('#free-s2', EDITED);
  await a.contains('9 of 9 answered');
  passes('confirming and including the rest keep refusals; an empty suggestion blocks');
  await a.snapshot('3-complete');
  for (const [width, theme] of [[760, 'light'], [1240, 'dark']]) {
    await a.screen(width, theme);
    assert.ok((await a.js(overflowWidth)) <= 0, `horizontal scroll at ${width}`);
    await a.snapshot(`4-complete-${width}-${theme}`);
  }
  await a.screen(1240, 'light');

  simulate({ scenario: 'stuck' });
  await a.pressKey('Enter', 13, CTRL);
  await a.click('Cancel');
  await a.contains('9 of 9 answered');
  simulate({ scenario: 'network' });
  await a.click('Generate prompt');
  await a.until(() => document.querySelector('[role=alert]'));
  await a.contains('9 of 9 answered');
  assert.equal(await a.js(canGenerate), true);
  passes('canceling and a network error keep the answers');

  const extra = { id: 'z', text: 'Does the frog have its own sound?', choices: ['Yes', 'No'], recommendedOption: 0, reason: 'it reinforces the theme.' };
  simulate({ output: { ...generation, parts: [], new_question: extra } });
  await a.click('Generate prompt');
  await a.contains('Your answers raised one more question');
  await a.contains('9 of 10 answered');
  assert.equal(await a.js(() => document.querySelectorAll('main fieldset').length), 1);
  await a.snapshot('5-extra-question');
  await a.tick('x1', 0);
  simulate({ output: generation });
  await a.click('Generate prompt');
  await a.contains('Suggested effort');
  const prompt = await a.js(() => document.querySelector('main textarea').value);
  assert.ok(prompt.includes(EDITED) && !prompt.includes('Benjamin') && !prompt.includes(generation.parts[2].text));
  assert.ok(fs.readFileSync(call, 'utf8').includes(CORRECTED));
  passes("a single extra round; an edited suggestion goes in with the person's text and a refused one does not");
  assert.deepEqual(await a.js(() => [...document.querySelectorAll('aside details')].map((d) => [d.querySelector('summary').innerText, d.open])), [['Questions (4)', false], ['Assumptions (4)', false], ['Suggestions (2)', false]]);
  await a.js(() => document.querySelectorAll('aside details').forEach((d) => { d.open = true; }));
  const answered = await a.js(() => document.querySelector('aside').innerText);
  for (const t of ['A taiko frog', `Corrected: ${CORRECTED}`, 'Left out', `Edited: ${EDITED}`]) assert.ok(answered.includes(t), t);
  passes('after generating, items are collapsed on the side with their answers');
  await a.snapshot('6-result');

  await a.type('main textarea', 'my text');
  await a.click('Change answers');
  await a.contains('10 of 10 answered');
  await a.tick('q1', 0);
  await a.click('Back to the prompt');
  await a.contains('Prompt out of date.');
  await a.snapshot('7-outdated');
  fs.rmSync(call);
  await a.click('Generate again');
  await a.contains('Generate a new version?');
  assert.equal(fs.existsSync(call), false);
  await a.click('Keep my text');
  assert.equal(await a.js(() => document.querySelector('main textarea').value), 'my text');
  await a.click('Generate again');
  await a.click('Generate new version');
  await a.until(() => document.querySelector('main textarea')?.value.includes('taiko frog'));
  assert.ok(!(await a.text()).includes('Prompt out of date.'));
  passes('changing an answer marks it as outdated and does not erase an edit without confirming');

  // Both buttons act right away. Nothing is lost: the previous request stays in the history.
  const colors = await a.js(() => ['New', 'Edit my prompt'].map((n) => getComputedStyle([...document.querySelectorAll('main button')].find((b) => b.innerText === n)).color));
  assert.notEqual(colors[0], colors[1]);
  assert.equal(await a.js(() => document.querySelectorAll('main select').length), 0);
  const [fresh, editText] = await a.js(() => ['New', 'Edit my prompt'].map((n) => [...document.querySelectorAll('main button')].find((b) => b.innerText === n).getBoundingClientRect().toJSON()));
  assert.ok(fresh.bottom < editText.top && fresh.left === editText.left && fresh.width === editText.width, 'New on top and Edit below, with the same width');
  const aligned = await a.js(() => {
    const field = document.querySelector('main textarea');
    const strip = document.createRange();
    strip.selectNodeContents(document.querySelector('[data-effort]'));
    return Math.round(strip.getBoundingClientRect().right - (field.getBoundingClientRect().right - parseFloat(getComputedStyle(field).paddingRight)));
  });
  assert.equal(aligned, 0, 'the effort ends together with the prompt text');
  await a.click('Edit my prompt');
  assert.equal(await a.until(() => document.querySelector('main textarea')?.value), request);
  const stored = fs.readdirSync(path.join(base, 'data', 'requests')).find((f) => f.endsWith('.history.jsonl'));
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(base, 'data', 'requests', stored), 'utf8')).versions.map((v) => v.text === 'my text'), [true, false]);
  await a.until(() => document.querySelector('[aria-label="Recent requests"] button'));
  await a.snapshot('8-recent');
  await a.screen(1240, 'dark');
  await a.snapshot('8-recent-dark');
  await a.screen(1240, 'light');
  await a.contains('Your previous request is in the history.');
  passes('editing the request keeps the text, saves both versions and shows the request in the recent list');

  simulate({ output: { ...interpretation, questions: [], assumptions: [], suggestions: [], notices: [] }, generation: { ...generation, parts: [{ text: 'Create the hero directly.', origins: ['request'] }] } });
  await a.click('Refine');
  await a.until(() => document.querySelector('main textarea')?.value === 'Create the hero directly.');
  passes('with nothing to decide, generation starts by itself');

  await promptLanguage('en');
  await a.contains('This prompt is in Portuguese (Brazil), and you chose English.');
  for (const [width, theme] of [[720, 'light'], [1240, 'dark'], [1240, 'light']]) {
    await a.screen(width, theme);
    assert.ok((await a.js(overflowWidth)) <= 0);
    await a.snapshot(`language-changed-${width}-${theme}`);
  }
  simulate({ output: { ...generation, destination: 'external', parts: [{ text: 'Create the hero like docs/b.png.', origins: ['request'] }], images: ['docs/Sheet 1.png', 'docs/does-not-exist.png'] } });
  await a.click('Generate in English');
  await a.until(() => document.querySelector('main textarea')?.value === 'Create the hero like docs/b.png.');
  assert.ok(!(await a.text()).includes('This prompt is in'));
  assert.ok(fs.readFileSync(call, 'utf8').includes('The text of the parts is in English.'));
  assert.equal((await a.js(() => window.wishPrompt.changePromptLanguage('xx').catch(() => null)))?.error?.kind, 'other');
  assert.equal(await a.js(() => window.wishPrompt.promptLanguage().then((r) => r.data)), 'en');
  passes('switching the language after generating offers to generate again in the chosen one');

  // Copying, dragging and opening the folder affect the desktop of whoever runs the test, so only the refusals are checked here.
  const frame = () => document.querySelector('[aria-labelledby=images-title]')?.innerText ?? '';
  await a.contains('Images to attach');
  assert.ok((await a.text()).includes('To paste into another tool') && !(await a.text()).includes('Suggested effort'));
  await a.until(() => [...document.querySelectorAll('[aria-labelledby=images-title] img')].filter((i) => i.naturalWidth > 0).length === 2);
  for (const t of ['1. Sheet 1.png', '3. b.png', '2 images. These are copies']) assert.ok((await a.js(frame)).includes(t), t);
  assert.ok(!(await a.js(frame)).includes('does-not-exist'));
  for (const [width, theme] of [[720, 'light'], [1240, 'dark'], [1240, 'light']]) {
    await a.screen(width, theme);
    await a.click('See 2 images');
    assert.equal(await a.js(() => document.activeElement.id), 'images-title');
    assert.ok((await a.js(overflowWidth)) <= 0);
    await a.snapshot(`images-${width}-${theme}`);
  }
  await a.js(() => document.querySelectorAll('[aria-labelledby=images-title] input')[0].click());
  await a.contains('1 of 2 images.');
  await a.snapshot('images-one-out');
  await a.js(() => document.querySelectorAll('[aria-labelledby=images-title] input')[1].click());
  await a.contains('0 of 2 images.');
  assert.deepEqual(await a.js(() => [...document.querySelectorAll('button')].filter((b) => /^(Copy images|Open folder with the copies)$/.test(b.innerText)).map((b) => [b.innerText, b.disabled])), [['Copy images', true], ['Open folder with the copies', true]]);
  const refusal = (numbers) => a.js(async (p, n) => [(await window.wishPrompt.dragImages(p, n)).error?.kind, (await window.wishPrompt.copyImages(p, n)).error?.kind].join(), folder, numbers);
  assert.deepEqual([await refusal([]), await refusal([2, 99]), await refusal('1')], ['images,images', 'images,images', 'other,other']);
  assert.equal(fs.existsSync(path.join(base, 'data', 'attachments')), false);
  passes('prompt images: thumbnails, numbers, unselecting and refusing what is not in the list');

  await a.click('History');
  await a.contains('On screen now.');
  await a.until(() => document.querySelectorAll('[role=dialog] details').length === 2);
  await a.js(() => { document.querySelectorAll('[role=dialog] details')[1].open = true; });
  await a.contains('my text');
  await a.snapshot('9-history');
  await a.click('Reopen');
  await a.until(() => !document.querySelector('[role=dialog]'));
  await a.contains('Change answers');
  assert.ok((await a.js(() => document.querySelector('main textarea').value)).includes('taiko frog'));
  assert.equal(await a.js(() => document.querySelectorAll('aside details').length), 3);
  await a.click('History');
  await a.until(() => document.querySelectorAll('[role=dialog] details').length === 2);
  await a.js(() => { document.querySelectorAll('[role=dialog] details')[1].open = true; });
  await a.click('Delete');
  await a.contains("Delete permanently? This can't be undone.");
  await a.click('Delete permanently');
  await a.until(() => document.querySelectorAll('[role=dialog] details').length === 1);
  await a.click('Close');
  passes('history: versions, reopening with the answers and deleting with confirmation');

  await a.click('View context');
  await a.click('Share with other agents');
  await a.contains('+ @.wish-prompt/CONTEXT.md');
  assert.equal(fs.existsSync(path.join(folder, 'CLAUDE.md')), false);
  await a.click('Add the line');
  await a.contains('Line added to CLAUDE.md.');
  assert.equal(fs.readFileSync(path.join(folder, 'CLAUDE.md'), 'utf8'), '@.wish-prompt/CONTEXT.md\n');
  passes('sharing shows the line before writing to CLAUDE.md');

  const other = path.join(base, 'Second project');
  fs.mkdirSync(other);
  await a.click('New project');
  await a.contains('Which project are we using?');
  simulate({ output: { ...analysis, name: 'Parts store' } });
  await a.type('form input', other);
  await a.click('Open project');
  await a.until(() => document.querySelector('h1')?.innerText === 'Parts store');
  await a.until(() => document.querySelectorAll('nav li').length === 2);
  fs.mkdirSync(path.join(folder, 'server'));
  fs.rmSync(call);
  await a.js(() => document.querySelectorAll('nav li')[1].querySelector('button').click());
  await a.contains('The project structure has changed. We recommend a new analysis.');
  assert.ok((await a.js(() => document.querySelector('main textarea').value)).includes('taiko frog'));
  assert.equal(fs.existsSync(call), false);
  await a.snapshot('11-project-changed');
  for (const width of [720, 1100, 1360]) {
    await a.screen(width, 'dark');
    assert.ok((await a.js(overflowWidth)) <= 0, `horizontal scroll at ${width}`);
    await a.snapshot(`12-sidebar-${width}`);
  }
  await a.screen(1240, 'light');
  simulate({ output: analysis });
  await a.click('Analyze again');
  await a.contains('Analysis up to date.');
  passes('two projects in the list; a change is reported, without analyzing by itself, and solved with "Analyze again"');

  const drop = () => getComputedStyle(document.querySelector('[aria-label="Remove Parts store from the list"]')).opacity;
  assert.equal(await a.js(drop), '0');
  await a.js(() => document.querySelector('[aria-label="Remove Parts store from the list"]').previousElementSibling.focus());
  assert.equal(await a.js(drop), '1');
  await a.js(() => document.querySelector('[aria-label="Remove Parts store from the list"]').click());
  await a.until(() => document.querySelectorAll('nav li').length === 1);
  assert.ok(fs.existsSync(path.join(other, '.wish-prompt', 'context.json')));
  passes('remove from the list: the × appears on reaching the project, and nothing in it is deleted');

  const waiting = (name) => a.until((n) => document.querySelector('header')?.dataset.state === n, name);
  const manifest = path.join(folder, 'package.json');
  const savedContext = (file) => path.join(folder, '.wish-prompt', file);
  // 40 files, so a small edit doesn't exceed the 20% limit.
  fs.mkdirSync(path.join(folder, 'src'));
  for (let i = 0; i < 40; i++) fs.writeFileSync(path.join(folder, 'src', `${i}.lua`), `print(${i})`);
  fs.writeFileSync(manifest, JSON.stringify({ dependencies: { react: '^18.0.0' } }));
  await a.js(returnToWindow);
  await waiting('changed');
  await a.click('Analyze again');
  await waiting('up_to_date');
  fs.rmSync(call);
  for (let i = 0; i < 12; i++) fs.writeFileSync(path.join(folder, 'src', `${i}.lua`), `print("text ${i}")`);
  fs.mkdirSync(path.join(folder, 'node_modules', 'x'), { recursive: true });
  fs.writeFileSync(path.join(folder, 'node_modules', 'x', 'package.json'), '{}');
  await a.js(returnToWindow);
  await a.contains('12 files edited since the analysis.');
  assert.deepEqual(await a.js(state), { state: 'up_to_date', text: 'Analysis up to date. 12 files edited since the analysis.', short: 'Up to date', iconList: true, sameColor: true, outline: false });
  passes('green: common edits and node_modules do not change the state');
  const shots = async (name) => { for (const [width, theme] of [[1360, 'dark'], [1360, 'light'], [720, 'light']]) { await a.screen(width, theme); assert.ok((await a.js(overflowWidth)) <= 0); await a.snapshot(`${name}-${width}-${theme}`); } };
  await shots('state-1-green');
  const some = () => getComputedStyle(document.querySelector('header [role=status]')).visibility === 'hidden';
  await a.until(some);
  await a.js(returnToWindow);
  await sleep(300);
  assert.ok(await a.js(some), 'checking again, with nothing new, does not bring the notice back');
  assert.equal(await a.js(() => document.querySelector('nav [aria-current]').innerText.split('\n').at(-1).trim()), 'Up to date');
  await a.screen(1240, 'light');
  await a.snapshot('state-1-green-after');
  passes('green: the notice at the top leaves by itself, and the state stays in the sidebar');

  const projectMenu = () => { const b = document.querySelector('nav [aria-current]'); const { x, y } = b.getBoundingClientRect(); b.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: x + 60, clientY: y + 30 })); };
  const rename = async (name, snapshot) => {
    await a.js(projectMenu);
    await a.until(() => document.querySelector('[role=menuitem]'));
    if (snapshot) await a.snapshot('rename-1-menu');
    await a.js(() => document.querySelector('[role=menuitem]').click());
    await a.type('[role=dialog] input', name || ' ');
    if (snapshot) await a.snapshot('rename-2-window');
    await a.click('Save name');
    await a.until(() => !document.querySelector('[role=dialog]'));
  };
  const title = () => document.querySelector('header h1').innerText;
  const original = await a.js(title);
  await rename('My name', true);
  assert.equal(await a.js(title), 'My name');
  assert.ok((await a.js(() => document.querySelector('nav [aria-current]').innerText)).includes('My name'));
  assert.ok(fs.existsSync(folder));
  await a.snapshot('rename-3-done');
  fs.mkdirSync(path.join(folder, 'extra'));
  await a.js(returnToWindow);
  await waiting('changed');
  await a.click('Analyze again');
  await waiting('up_to_date');
  assert.equal(await a.js(title), 'My name');
  await a.close();
  a = await open();
  await waiting('up_to_date');
  assert.equal(await a.js(title), 'My name');
  await rename('');
  assert.equal(await a.js(title), original);
  fs.rmSync(call);
  passes('renaming with a right-click applies only in the app, survives a new analysis and reopening, and empty goes back to the original');

  fs.mkdirSync(path.join(folder, 'client'));
  fs.writeFileSync(manifest, JSON.stringify({ dependencies: { react: '^18.0.0', zod: '^4.0.0' } }));
  await a.js(returnToWindow);
  await waiting('changed');
  assert.deepEqual(await a.js(state), { state: 'changed', text: 'The project structure has changed. We recommend a new analysis.', short: 'Project changed', iconList: true, sameColor: true, outline: true });
  await shots('state-2-red');
  await a.screen(1360, 'light');
  await a.click('See what changed');
  await a.until(() => document.querySelector('[role=dialog] li'));
  assert.deepEqual(await a.js(() => [...document.querySelectorAll('[role=dialog] li')].map((l) => l.innerText)), ['Created: client', 'Added: zod ^4.0.0 (package.json)']);
  await a.snapshot('state-2-red-list');
  await a.click('Close');
  assert.equal(fs.existsSync(call), false);
  passes('red: new folder and dependency, listed exactly, without calling Claude');

  await a.click('New');
  await a.until(() => document.querySelector('main textarea')?.value === '');
  await a.type('main textarea', request);
  simulate({ output: { ...interpretation, assumptions: [], suggestions: [] } });
  await a.click('Refine');
  await a.contains('Confirm before generating the prompt');
  assert.equal((await a.js(state)).state, 'changed');
  assert.ok(await a.js(() => document.querySelector('main section').getBoundingClientRect().bottom < innerHeight));
  passes('red does not stop refining, stays visible and does not push the request');

  for (const scenario of ['network', 'stuck']) {
    simulate({ scenario });
    await a.click('Analyze again');
    if (scenario === 'stuck') await a.click('Cancel');
    await a.until(() => document.querySelector('[aria-label="Close message"]'));
    await a.js(() => document.querySelector('[aria-label="Close message"]').click());
    assert.equal((await a.js(state)).state, 'changed');
  }
  passes('a failed or canceled analysis keeps it red');

  fs.writeFileSync(savedContext('CONTEXT.md'), 'my correction');
  simulate({ output: analysis });
  await a.click('Analyze again');
  await a.contains('The new analysis differs from the context you corrected');
  await a.click('Keep my text');
  await waiting('up_to_date');
  assert.equal(fs.readFileSync(savedContext('CONTEXT.md'), 'utf8'), 'my correction');
  passes('a new analysis shows the difference, keeps the correction and goes back to green');

  fs.rmSync(savedContext('snapshot.json'));
  await a.js(returnToWindow);
  await waiting('no_baseline');
  assert.deepEqual(await a.js(state), { state: 'no_baseline', text: 'Nothing to compare with. Analyze again to turn on change alerts. Context includes your corrections.', short: 'Nothing to compare', iconList: true, sameColor: true, outline: false });
  await shots('state-3-neutral');
  await a.screen(1240, 'light');
  await a.click('Analyze again');
  await a.click('Keep my text');
  await waiting('up_to_date');
  passes('neutral: an old analysis shows no green and starts comparing after analyzing');

  const hiddenOne = `${folder} moved`;
  fs.renameSync(folder, hiddenOne);
  await a.js(returnToWindow);
  await a.contains('Project folder not found');
  assert.equal((await a.js(state)).state, 'absent');
  assert.ok(!(await a.text()).includes('structure has changed'));
  await a.close();
  a = await open();
  await a.contains('Project folder not found');
  fs.renameSync(hiddenOne, folder);
  await a.js(() => document.querySelector('nav li button').click());
  await waiting('up_to_date');
  assert.ok(!(await a.text()).includes('folder not found'));
  passes('a moved folder is its own error, even on opening the app, and goes away when it returns');

  const strip = () => document.querySelector('section[aria-label="App update"]')?.innerText ?? '';
  const updateButton = () => { const b = [...document.querySelectorAll('button')].find((x) => /^(Update now|Try again)$/.test(x.innerText)); return b ? !b.disabled : null; };
  assert.equal(await a.js(strip), '');
  fs.mkdirSync(path.join(installed, '.nova'), { recursive: true });
  fs.writeFileSync(path.join(installed, '.nova', 'patch.json'), JSON.stringify({ version: '99.0.0', files: {} }));
  await a.js(returnToWindow);
  await a.contains('Version 99.0.0 is available.');
  assert.equal(await a.js(updateButton), true);
  for (const [theme, width] of [['light', 1240], ['dark', 1240], ['light', 720]]) {
    await a.screen(width, theme);
    assert.ok((await a.js(overflowWidth)) <= 0);
    assert.ok(await a.js(() => document.documentElement.scrollHeight <= innerHeight));
    await a.snapshot(`update-${theme}-${width}`);
  }
  await a.screen(1240, 'light');
  passes('new version: the alert appears on returning to the window, in both themes and at 720 px');
  fs.rmSync(savedContext('snapshot.json'));
  await a.js(returnToWindow);
  await waiting('no_baseline');
  simulate({ scenario: 'stuck' });
  await a.click('Analyze again');
  await a.contains('You can update once the current task finishes.');
  assert.equal(await a.js(updateButton), false);
  assert.equal(await a.js(async () => (await window.wishPrompt.installUpdate()).error?.kind), 'busy');
  await a.click('Cancel');
  await a.contains('Your requests stay saved.');
  await a.click('Update now');
  await a.contains("Version 99.0.0 wasn't installed. Windows didn't allow the new version to open.");
  assert.equal(await a.js(updateButton), true);
  passes('does not update during a call; a failure explains why, keeps the app open and lets you repeat');
  await a.click('Later');
  await a.until((f) => !document.querySelector(f), 'section[aria-label="App update"]');
  await a.close();
  a = await open();
  await a.contains('Version 99.0.0 is available.');
  passes('"Later" hides the alert until the app opens again');

  assert.deepEqual(a.errors, []);
  passes('no errors in the console');
  await a.close();
}

await runScreen(run);
