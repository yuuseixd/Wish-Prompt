// Simulates Claude Code's interactive screen with tap-mode dictation. Doesn't use a microphone.
// The scenario comes from dictation.json in the folder of the first argument: { speech, trust, withoutHook, withoutMicrophone, stopsAlone, pointer }.
import fs from 'node:fs';
import path from 'node:path';

const dir = process.argv[2];
const scenario = JSON.parse(fs.readFileSync(path.join(dir, 'dictation.json'), 'utf8'));
const args = process.argv.slice(2);
const settings = JSON.parse(args[args.indexOf('--settings') + 1]);
const hookServer = settings.hooks.UserPromptSubmit[0].hooks[0];
fs.writeFileSync(path.join(dir, 'dictation-call.json'), JSON.stringify({ args, settings, pid: process.pid, withoutHistory: process.env.CLAUDE_CODE_SKIP_PROMPT_HISTORY, cwd: process.cwd(), term: process.env.TERM }));

const start = Date.now();
// Claude Code uses ">" when it doesn't recognize the terminal, as in an app opened from the Windows icon.
const pointer = scenario.pointer ?? '❯';
let field = '';
let footer = 'hold space to speak';
let trustFolder = scenario.trust ? 'no' : null;
let first = true;
let timer;
const strokeOf = '─'.repeat(120);
const drawFrame = () => {
  const lines = trustFolder
    ? ['Trust this folder?', `${trustFolder === 'no' ? pointer : ' '} No, exit`, `${trustFolder === 'yes' ? pointer : ' '} Yes, I trust this folder`]
    : ['Claude Code', strokeOf, `${pointer} ${field || (first ? 'Try "how do I log an error?"' : '')}`, strokeOf, `  ${footer}`];
  process.stdout.write(`\x1b[2J\x1b[H${lines.join('\r\n')}`);
};
const send = async () => {
  const prompt = field;
  first = false;
  field = '';
  if (scenario.withoutHook) return;
  const r = await fetch(hookServer.url, { method: 'POST', headers: { Authorization: `Bearer ${process.env.WISH_PROMPT_HOOK}` }, body: JSON.stringify({ hook_event_name: 'UserPromptSubmit', prompt }) });
  fs.appendFileSync(path.join(dir, 'dictation-sent.txt'), `${prompt} => ${(await r.json()).decision}\n`);
  // As in Claude Code, blocked text returns to the field a moment later.
  setTimeout(() => { field = prompt + field; drawFrame(); }, 200);
};
const play = () => {
  if (timer) {
    clearInterval(timer);
    timer = null;
    footer = 'Transcribing…';
    setTimeout(() => {
      footer = '';
      drawFrame();
      if (field.split(' ').length >= 3) void send();
    }, 150);
    return;
  }
  if (scenario.withoutMicrophone) return void (footer = 'Microphone access is denied. To enable it, go to Settings');
  footer = '● REC · tap to send';
  const words = scenario.speech.split(' ').filter(Boolean);
  timer = setInterval(() => {
    const p = words.shift();
    if (p) field = `${field} ${p}`.trim();
    else if (scenario.stopsAlone) {
      clearInterval(timer);
      timer = null;
      footer = 'dictation stopped: lost the connection';
    }
    drawFrame();
  }, 60);
};
process.stdin.setRawMode(true);
process.stdin.setEncoding('utf8').on('data', (d) => {
  if (trustFolder) {
    // As in Claude Code, the question appears a moment before keys are accepted.
    if (Date.now() - start < 900) return;
    if (d === '\x1b[B') trustFolder = 'yes';
    else if (d === '\r' && trustFolder === 'no') process.exit(1);
    else if (d === '\r') trustFolder = null;
  } else if (d === ' ' && (timer || !field)) play();
  else if (d === '\r') void send();
  else if (/^\x15+$/.test(d)) field = '';
  else if (d === '\x1b') {
    clearInterval(timer);
    timer = null;
    field = '';
    footer = '';
  } else field += d;
  drawFrame();
});
setTimeout(drawFrame, 100);
