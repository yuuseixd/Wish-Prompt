// Simula a tela interativa do Claude Code com o ditado em modo toque. Não usa microfone.
// O cenário vem de ditado.json na pasta do primeiro argumento: { fala, confianca, semGancho, semMicrofone, paraSozinho, ponteiro }.
import fs from 'node:fs';
import path from 'node:path';

const dir = process.argv[2];
const cenario = JSON.parse(fs.readFileSync(path.join(dir, 'ditado.json'), 'utf8'));
const args = process.argv.slice(2);
const ajustes = JSON.parse(args[args.indexOf('--settings') + 1]);
const gancho = ajustes.hooks.UserPromptSubmit[0].hooks[0];
fs.writeFileSync(path.join(dir, 'ditado-chamada.json'), JSON.stringify({ args, ajustes, pid: process.pid, semHistorico: process.env.CLAUDE_CODE_SKIP_PROMPT_HISTORY, cwd: process.cwd(), term: process.env.TERM }));

const inicio = Date.now();
// O Claude Code usa ">" quando não reconhece o terminal, como em um app aberto pelo ícone do Windows.
const ponteiro = cenario.ponteiro ?? '❯';
let campo = '';
let rodape = 'hold space to speak';
let confiar = cenario.confianca ? 'nao' : null;
let primeiro = true;
let relogio;
const traco = '─'.repeat(120);
const desenhar = () => {
  const linhas = confiar
    ? ['Trust this folder?', `${confiar === 'nao' ? ponteiro : ' '} No, exit`, `${confiar === 'sim' ? ponteiro : ' '} Yes, I trust this folder`]
    : ['Claude Code', traco, `${ponteiro} ${campo || (primeiro ? 'Try "how do I log an error?"' : '')}`, traco, `  ${rodape}`];
  process.stdout.write(`\x1b[2J\x1b[H${linhas.join('\r\n')}`);
};
const enviar = async () => {
  const prompt = campo;
  primeiro = false;
  campo = '';
  if (cenario.semGancho) return;
  const r = await fetch(gancho.url, { method: 'POST', headers: { Authorization: `Bearer ${process.env.WISH_PROMPT_GANCHO}` }, body: JSON.stringify({ hook_event_name: 'UserPromptSubmit', prompt }) });
  fs.appendFileSync(path.join(dir, 'ditado-envios.txt'), `${prompt} => ${(await r.json()).decision}\n`);
  // Como no Claude Code, o texto bloqueado volta ao campo um instante depois.
  setTimeout(() => { campo = prompt + campo; desenhar(); }, 200);
};
const tocar = () => {
  if (relogio) {
    clearInterval(relogio);
    relogio = null;
    rodape = 'Transcribing…';
    setTimeout(() => {
      rodape = '';
      desenhar();
      if (campo.split(' ').length >= 3) void enviar();
    }, 150);
    return;
  }
  if (cenario.semMicrofone) return void (rodape = 'Microphone access is denied. To enable it, go to Settings');
  rodape = '● REC · tap to send';
  const palavras = cenario.fala.split(' ').filter(Boolean);
  relogio = setInterval(() => {
    const p = palavras.shift();
    if (p) campo = `${campo} ${p}`.trim();
    else if (cenario.paraSozinho) {
      clearInterval(relogio);
      relogio = null;
      rodape = 'dictation stopped: lost the connection';
    }
    desenhar();
  }, 60);
};
process.stdin.setRawMode(true);
process.stdin.setEncoding('utf8').on('data', (d) => {
  if (confiar) {
    // Como no Claude Code, a pergunta aparece um instante antes de aceitar teclas.
    if (Date.now() - inicio < 900) return;
    if (d === '\x1b[B') confiar = 'sim';
    else if (d === '\r' && confiar === 'nao') process.exit(1);
    else if (d === '\r') confiar = null;
  } else if (d === ' ' && (relogio || !campo)) tocar();
  else if (d === '\r') void enviar();
  else if (/^\x15+$/.test(d)) campo = '';
  else if (d === '\x1b') {
    clearInterval(relogio);
    relogio = null;
    campo = '';
    rodape = '';
  } else campo += d;
  desenhar();
});
setTimeout(desenhar, 100);
