import { execFile, spawn, spawnSync, type ChildProcess } from 'node:child_process';
import path from 'node:path';
import { tr } from '../shared/lingua';
import { Falha } from './erros';

export const TASKKILL = path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'taskkill.exe');
let filhoAtual: ChildProcess | null = null;

export function matarArvore(filho: ChildProcess): void {
  if (!filho.pid || filho.exitCode !== null) return;
  execFile(TASKKILL, ['/PID', String(filho.pid), '/T', '/F'], { windowsHide: true }, (erro) => {
    if (erro) filho.kill();
  });
}

/** Usado ao fechar o app: espera a árvore de processos terminar. */
export function encerrarAoSair(): void {
  if (filhoAtual?.pid && filhoAtual.exitCode === null) {
    spawnSync(TASKKILL, ['/PID', String(filhoAtual.pid), '/T', '/F'], { windowsHide: true, timeout: 5000 });
  }
}

export interface Processo<Evento> {
  comando: string;
  args: string[];
  cwd: string;
  env: NodeJS.ProcessEnv;
  entrada: string;
  minutos: number;
  sinal: AbortSignal;
  /** Recebe cada linha JSON da saída. `interromper` encerra tudo com aquela falha. */
  tratar(evento: Evento, interromper: (falha: Falha) => void): void;
  /** Chamado no fim, se nada interrompeu. Lança Falha quando a resposta não serve. */
  concluir(codigo: number | null, stderr: string): unknown;
  /** Falha para quando o programa sumiu e para quando o Windows não o abre. */
  naoAbriu(sumiu: boolean): Falha;
}

/** Roda um programa que responde em linhas JSON, com cancelamento e tempo limite. */
export function rodar<Evento>(o: Processo<Evento>): Promise<unknown> {
  return new Promise((resolve, reject) => {
    if (o.sinal.aborted) return reject(new Falha('cancelado'));

    const filho = spawn(o.comando, o.args, { cwd: o.cwd, env: o.env, shell: false, windowsHide: true });
    filhoAtual = filho;

    let motivo: Falha | null = null;
    let stderr = '';
    let resto = '';
    let terminou = false;
    let espera: NodeJS.Timeout | undefined;

    const terminar = (codigo: number | null) => {
      if (terminou) return;
      terminou = true;
      clearTimeout(relogio);
      clearTimeout(espera);
      o.sinal.removeEventListener('abort', aoCancelar);
      if (filhoAtual === filho) filhoAtual = null;
      if (motivo) return reject(motivo);
      try {
        resolve(o.concluir(codigo, stderr));
      } catch (e) {
        reject(e);
      }
    };

    const interromper = (falha: Falha) => {
      if (motivo || terminou) return;
      motivo = falha;
      matarArvore(filho);
      // Só libera a tela depois do fim do processo, com um teto para não travar.
      espera = setTimeout(() => terminar(null), 5000);
    };

    const aoCancelar = () => interromper(new Falha('cancelado'));
    o.sinal.addEventListener('abort', aoCancelar, { once: true });
    const relogio = setTimeout(
      () => interromper(new Falha('tempo', tr(o.minutos === 1 ? 'Passou de 1 minuto e foi encerrado. Seu pedido continua aqui.' : 'Passou de {n} minutos e foi encerrado. Seu pedido continua aqui.', { n: o.minutos }))),
      o.minutos * 60_000,
    );

    const tratarLinha = (linha: string) => {
      if (!linha.trim()) return;
      let evento: unknown;
      try {
        evento = JSON.parse(linha);
      } catch {
        return;
      }
      if (evento && typeof evento === 'object') o.tratar(evento as Evento, interromper);
    };

    filho.stdout.setEncoding('utf8').on('data', (parte: string) => {
      const linhas = (resto + parte).split('\n');
      resto = linhas.pop() ?? '';
      linhas.forEach(tratarLinha);
    });
    filho.stderr.setEncoding('utf8').on('data', (parte: string) => {
      stderr = (stderr + parte).slice(-2000);
    });
    filho.on('error', (erro: NodeJS.ErrnoException) => {
      motivo ??= o.naoAbriu(erro.code === 'ENOENT');
      terminar(null);
    });
    filho.on('close', (codigo) => {
      tratarLinha(resto);
      terminar(codigo);
    });
    // Se o processo cair antes de ler tudo, o erro útil chega pelo evento close.
    filho.stdin.on('error', () => undefined);
    filho.stdin.end(o.entrada, 'utf8');
  });
}
