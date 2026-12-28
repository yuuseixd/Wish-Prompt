// Suporte dos testes de tela: abre o app de verdade com o Claude Code simulado.
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const RAIZ = path.join(import.meta.dirname, '..');
export const FOTOS = process.argv[2];
export const base = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'teste-tela-')));
export const pasta = path.join(base, 'Jogo do herói & cia');
fs.mkdirSync(path.join(pasta, 'docs'), { recursive: true });
for (const nome of ['Folha 1.png', 'b.png']) fs.copyFileSync(path.join(RAIZ, 'build', 'icon.png'), path.join(pasta, 'docs', nome));
if (FOTOS) fs.mkdirSync(FOTOS, { recursive: true });
export const preferencias = path.join(base, 'dados', 'preferencias.json');
fs.mkdirSync(path.join(base, 'dados'));
// Os roteiros conferem os textos em português, a língua das chaves no código. O tela-ingles.mjs confere o que a pessoa vê.
process.env.WISH_PROMPT_LINGUA = 'pt-BR';

export const analise = {
  nome: 'Jogo de torres', resumo: 'Jogo de defesa com torres e heróis.', stack: ['Luau'], entradas: [], comandos: { rodar: null, testar: null, compilar: null },
  estrutura: [], convencoes: [], regras_de_negocio: [], areas_sensiveis: [], duvidas: [],
};
export const simulador = path.join(base, 'simulador');
fs.mkdirSync(simulador);
export const simular = (dados) => fs.writeFileSync(path.join(simulador, 'falso.json'), JSON.stringify(dados));
export const chamada = path.join(simulador, 'chamada.json');
export const instalado = path.join(base, 'instalado');
export const dormir = (ms) => new Promise((r) => setTimeout(r, ms));
const executavel = path.join(RAIZ, 'node_modules/electron/dist/electron.exe');
let processo;

/** Contraste abaixo do mínimo e alvos pequenos demais no que está visível agora. */
const problemasVisuais = () => {
  const pincel = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  const rgba = (cor) => { pincel.clearRect(0, 0, 1, 1); pincel.fillStyle = cor; pincel.fillRect(0, 0, 1, 1); return [...pincel.getImageData(0, 0, 1, 1).data]; };
  const luz = (c) => { const [r, g, b] = c.map((x) => { const v = x / 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  const fundo = getComputedStyle(document.body).backgroundColor;
  const atras = (el) => {
    for (let e = el; e; e = e.parentElement) {
      const s = getComputedStyle(e);
      if (s.backgroundImage.includes('gradient')) return s.backgroundImage.includes('rgba(0, 0, 0, 0)') ? rgba(fundo) : rgba(/rgb\([^)]+\)/.exec(s.backgroundImage)[0]);
      const c = rgba(s.backgroundColor);
      if (c[3] > 200) return c;
    }
    return rgba(fundo);
  };
  const ruins = new Set();
  const dialogo = document.querySelector('[role=dialog]');
  for (const el of (dialogo ?? document.querySelector('#root')).querySelectorAll('*')) {
    if (!el.checkVisibility({ opacityProperty: true }) || el.closest(':disabled')) continue;
    if (el.tagName === 'BUTTON' && el.offsetHeight < 32) ruins.add(`alvo ${el.offsetHeight}px: ${el.innerText.slice(0, 30)}`);
    const temTexto = [...el.childNodes].some((n) => n.nodeType === 3 && n.data.trim()) || (el.tagName === 'TEXTAREA' && el.value);
    if (!temTexto || ['OPTION', 'STYLE'].includes(el.tagName)) continue;
    const s = getComputedStyle(el);
    const [a, b] = [luz(rgba(s.color)), luz(atras(el))].sort((x, y) => y - x);
    const razao = (a + 0.05) / (b + 0.05);
    const grande = parseFloat(s.fontSize) >= 24 || (parseFloat(s.fontSize) >= 18.66 && Number(s.fontWeight) >= 700);
    if (razao < (grande ? 3 : 4.5)) ruins.add(`contraste ${razao.toFixed(2)}: ${(el.innerText || el.value || '').slice(0, 30)}`);
  }
  // Nada pode sair da barra de projetos e invadir a tela ao lado.
  const barra = document.querySelector('nav');
  if (barra && !dialogo) {
    const { left, right } = barra.getBoundingClientRect();
    for (const el of barra.querySelectorAll('button, label')) {
      if (el.closest('ul') || !el.checkVisibility()) continue;
      const r = el.getBoundingClientRect();
      if (r.left < left || r.right > right) ruins.add(`fora da barra: ${el.innerText.slice(0, 30)}`);
    }
  }
  return [...ruins];
};
/**
 * Observa cada mudança da janela: com uma IA escolhida, nenhum texto pode citar a outra, nem por um instante.
 * Ficam de fora o seletor da lateral, que mostra as duas, e o CLAUDE.md, que é um arquivo do projeto.
 */
const vigiarNomes = () => {
  const conflitos = new Set();
  const olhar = () => {
    const ia = document.querySelector('nav input[name=ia]:checked')?.value;
    if (!ia) return;
    const outra = ia === 'claude' ? /ChatGPT|OpenAI|Codex/i : /Claude|Anthropic/i;
    for (const el of document.body.querySelectorAll('*')) {
      if (el.closest('nav fieldset') || ['SCRIPT', 'STYLE', 'TEXTAREA'].includes(el.tagName)) continue;
      const textos = [...el.childNodes].filter((n) => n.nodeType === 3).map((n) => n.data);
      for (const a of ['aria-label', 'title', 'placeholder']) textos.push(el.getAttribute(a) ?? '');
      for (const t of textos) if (outra.test(t) && !t.includes('CLAUDE.md') && el.checkVisibility()) conflitos.add(`com ${ia}: ${t.slice(0, 90)}`);
    }
  };
  window.conflitosDeNome = () => { olhar(); return [...conflitos]; };
  new MutationObserver(olhar).observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['aria-label', 'title', 'hidden'] });
};
/** Problemas de todas as telas fotografadas, para reprovar no fim com a lista inteira. */
const visuais = new Map();

export async function abrir() {
  const env = { ...process.env, FALSO_DIR: simulador, WISH_PROMPT_NAVEGADOR: path.join(simulador, 'aberto.txt'), WISH_PROMPT_PASTA_DO_APP: instalado, WISH_PROMPT_DITADO: JSON.stringify([process.execPath, path.join(import.meta.dirname, 'falso-ditado.mjs'), simulador]), WISH_PROMPT_SIMULADOR: JSON.stringify([process.execPath, path.join(import.meta.dirname, 'falso-claude.mjs')]), WISH_PROMPT_SIMULADOR_CODEX: JSON.stringify([process.execPath, process.env.TESTE_CODEX ?? path.join(import.meta.dirname, 'falso-codex.mjs')]) };
  delete env.ELECTRON_RUN_AS_NODE;
  delete env.ELECTRON_RENDERER_URL;
  processo = spawn(executavel, [RAIZ, '--remote-debugging-port=0', '--use-fake-device-for-media-stream', '--disable-backgrounding-occluded-windows', `--user-data-dir=${path.join(base, 'dados')}`], { env });
  const porta = await new Promise((ok, falhou) => {
    let log = '';
    processo.stderr.on('data', (d) => {
      log += d;
      const achou = /ws:\/\/127\.0\.0\.1:(\d+)/.exec(log);
      if (achou) ok(achou[1]);
    });
    setTimeout(() => falhou(new Error(`o app não abriu: ${log}`)), 15_000).unref();
  });
  let alvo;
  while (!alvo) {
    alvo = (await (await fetch(`http://127.0.0.1:${porta}/json`)).json()).find((x) => x.type === 'page');
    if (!alvo) await dormir(100);
  }
  const ws = new WebSocket(alvo.webSocketDebuggerUrl);
  await new Promise((r) => ws.addEventListener('open', r));
  let id = 0;
  const espera = new Map();
  const erros = [];
  ws.addEventListener('message', ({ data }) => {
    const m = JSON.parse(data);
    if (m.id) return espera.get(m.id)?.(m);
    if (m.method === 'Runtime.exceptionThrown') erros.push(m.params.exceptionDetails.exception?.description);
    if (m.method === 'Runtime.consoleAPICalled' && ['error', 'warning'].includes(m.params.type)) erros.push(m.params.args.map((a) => a.value ?? a.description).join(' '));
    if (m.method === 'Log.entryAdded' && m.params.entry.level === 'error') erros.push(m.params.entry.text);
  });
  // Sem resposta da janela, o roteiro reprova e diz onde parou, em vez de esperar para sempre.
  const cmd = (method, params = {}) => new Promise((ok, falhou) => {
    const limite = setTimeout(() => falhou(new Error(`a janela não respondeu em 30 s: ${method} ${String(params.expression ?? '').slice(0, 300)}`)), 30_000);
    espera.set(++id, (m) => { clearTimeout(limite); ok(m); });
    ws.send(JSON.stringify({ id, method, params }));
  });
  await Promise.all([cmd('Runtime.enable'), cmd('Log.enable'), cmd('Page.enable')]);
  const tela = (width, tema, height = 900) => Promise.all([
    cmd('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false }),
    cmd('Emulation.setEmulatedMedia', { features: [...(tema ? [{ name: 'prefers-color-scheme', value: tema }] : []), { name: 'prefers-reduced-motion', value: 'reduce' }] }),
  ]);
  await tela(1240, 'light');
  const js = async (fn, ...args) => {
    const r = await cmd('Runtime.evaluate', { expression: `Promise.resolve((${fn})(...${JSON.stringify(args)})).then((v) => (v instanceof Element ? true : v))`, awaitPromise: true, returnByValue: true, userGesture: true });
    if (r.error) return undefined; // página ainda trocando de documento
    if (r.result.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description);
    return r.result.result.value;
  };
  const ate = async (fn, ...args) => {
    for (const fim = Date.now() + 10_000; Date.now() < fim; await dormir(50)) {
      const v = await js(fn, ...args);
      if (v) return v;
    }
    throw new Error(`não apareceu: ${fn} ${args}\n${await js(() => document.body.innerText)}`);
  };
  const tecla = async (key, code, modifiers = 0, text) => {
    await cmd('Input.dispatchKeyEvent', { type: text ? 'keyDown' : 'rawKeyDown', key, code: key === ' ' ? 'Space' : key, windowsVirtualKeyCode: code, modifiers, text });
    await cmd('Input.dispatchKeyEvent', { type: 'keyUp', key, code: key === ' ' ? 'Space' : key, windowsVirtualKeyCode: code, modifiers });
  };
  await js(vigiarNomes);
  const conferirNomes = async () => { for (const c of await js(() => window.conflitosDeNome())) visuais.set(`nome da IA errada ${c}`, 'texto'); };
  return {
    js, ate, erros, tecla, tela,
    texto: () => js(() => document.body.innerText),
    contem: (t) => ate((x) => document.body.innerText.includes(x), t),
    /** Espera a IA escolhida na lateral. */
    comIa: (ia) => ate((x) => document.querySelector('nav input[name=ia]:checked')?.value === x, ia),
    clicar: async (nome) => {
      const achar = (n, clicar) => {
        const b = [...document.querySelectorAll('button')].filter((x) => (x.innerText.trim() === n || x.ariaLabel === n) && !x.disabled).at(-1);
        if (clicar) b?.click();
        return !!b;
      };
      await ate(achar, nome, false);
      await js(achar, nome, true);
    },
    mouse: async (x, y) => {
      for (const type of ['mousePressed', 'mouseReleased']) await cmd('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 });
    },
    marcar: (nome, posicao) => js((n, p) => document.querySelectorAll(`input[name="${n}"]`)[p].click(), nome, posicao),
    escrever: async (seletor, texto) => {
      await ate((s) => document.querySelector(s), seletor);
      await js((s) => { const c = document.querySelector(s); c.focus(); c.select(); }, seletor);
      await cmd('Input.insertText', { text: texto });
    },
    foto: async (nome) => {
      for (const p of (await js(problemasVisuais)) ?? []) if (!visuais.has(p)) visuais.set(p, nome);
      if (!FOTOS) return;
      await dormir(400);
      const { result } = await cmd('Page.captureScreenshot', { format: 'png' });
      fs.writeFileSync(path.join(FOTOS, `${nome}.png`), Buffer.from(result.data, 'base64'));
    },
    /** Quando o app fecha sozinho. */
    fechou: () => new Promise((r) => processo.once('exit', r)),
    fechar: async () => {
      await conferirNomes();
      const saiu = new Promise((r) => processo.once('exit', r));
      ws.send(JSON.stringify({ id: ++id, method: 'Browser.close' }));
      await saiu;
    },
  };
}

/** Seletores da lateral: "ia" ou "idioma". */
export const escolherNaLateral = (v, nome = 'idioma') => document.querySelector(`nav input[name=${nome}][value="${v}"]`).click();
export const escolhidoNaLateral = (v, nome = 'idioma') => document.querySelector(`nav input[name=${nome}]:checked`)?.value === v;
export const larguraSobrando = () => document.documentElement.scrollWidth - innerWidth;
export const confere = (nome) => console.log(`ok  ${nome}`);

/** Roda o roteiro, mostra o resultado e sempre fecha o app e apaga a pasta temporária. */
export async function executarTela(rodar) {
  const inicio = Date.now();
  try {
    await rodar();
    if (visuais.size) throw new Error(`visual reprovado:\n${[...visuais].map(([p, nome]) => `  ${nome}: ${p}`).join('\n')}`);
    console.log(`\nTela aprovada em ${Math.round((Date.now() - inicio) / 1000)}s.`);
  } catch (e) {
    if (visuais.size) console.error([...visuais].map(([p, nome]) => `${nome}: ${p}`).join('\n'));
    console.error(`\nFALHOU: ${e.stack}`);
    process.exitCode = 1;
  } finally {
    if (processo && processo.exitCode === null) spawnSync('taskkill', ['/PID', String(processo.pid), '/T', '/F']);
    fs.rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  }
}
