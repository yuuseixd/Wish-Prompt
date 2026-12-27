import { execFile, spawn, spawnSync, type ChildProcess } from 'node:child_process';
import os from 'node:os';
import { tr } from '../shared/lingua';
import type { Cobranca } from '../shared/tipos';
import { limparAmbiente, type Executavel } from './claude';
import { ambienteCodex, LOGIN_CODEX } from './codex';
import { Falha } from './erros';
import { matarArvore, TASKKILL } from './processo';

const MINUTOS = 10;
let atual: { filho: ChildProcess; cancelar: () => void } | null = null;

const iaDe = (exe: Executavel) => (exe.casa ? 'chatgpt' : 'claude');
const ambiente = (exe: Executavel) => (exe.casa ? ambienteCodex(process.env, exe.casa) : limparAmbiente(process.env));

/**
 * Abre o login oficial do Claude Code ou do Codex, que segue no navegador, e espera terminar.
 * Entrada e saída ficam desligadas: o app não vê o link, o código nem a credencial.
 */
export function entrar(exe: Executavel, cobranca: Cobranca, minutos = MINUTOS): Promise<void> {
  return new Promise((resolve, reject) => {
    if (atual) return reject(new Falha('ocupado'));
    const filho = spawn(exe.comando, [...exe.antes, ...(exe.casa ? ['login', ...LOGIN_CODEX] : ['auth', 'login', cobranca === 'uso' ? '--console' : '--claudeai'])], {
      cwd: os.tmpdir(),
      env: ambiente(exe),
      shell: false,
      windowsHide: true,
      stdio: 'ignore',
    });
    let motivo: Falha | null = null;
    const interromper = (falha: Falha) => {
      motivo ??= falha;
      matarArvore(filho);
    };
    const relogio = setTimeout(() => interromper(new Falha('login', tr('O login passou de {n} minutos e foi encerrado. Tente de novo.', { n: MINUTOS }), iaDe(exe))), minutos * 60_000);
    atual = { filho, cancelar: () => interromper(new Falha('cancelado')) };
    const terminar = (falha: Falha | null) => {
      clearTimeout(relogio);
      if (atual?.filho === filho) atual = null;
      if (falha) reject(falha);
      else resolve();
    };
    filho.once('error', () => terminar(new Falha('login', exe.casa ? tr('O Windows não conseguiu iniciar o Codex.') : tr('O Windows não conseguiu iniciar o Claude Code.'), iaDe(exe))));
    filho.once('exit', (codigo) => terminar(motivo ?? (codigo === 0 ? null : new Falha('login', undefined, iaDe(exe)))));
  });
}

export function cancelarLogin(): void {
  atual?.cancelar();
}

/** Usado ao fechar o app. */
export function encerrarLogin(): void {
  if (atual?.filho.pid) spawnSync(TASKKILL, ['/PID', String(atual.filho.pid), '/T', '/F'], { windowsHide: true, timeout: 5000 });
}

export function sair(exe: Executavel): Promise<void> {
  return new Promise((resolve, reject) => {
    execFile(exe.comando, [...exe.antes, ...(exe.casa ? ['logout', ...LOGIN_CODEX] : ['auth', 'logout'])], { cwd: os.tmpdir(), env: ambiente(exe), windowsHide: true, timeout: 20_000 }, (erro) => {
      if (erro) reject(exe.casa ? new Falha('login', tr('O Codex não conseguiu sair da conta. Tente de novo.'), 'chatgpt') : new Falha('login', tr('O Claude Code não conseguiu sair da conta. Tente de novo ou rode "claude auth logout" no terminal.')));
      else resolve();
    });
  });
}
