import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { lingua, tr } from '../shared/lingua';
import type { Conta } from '../shared/tipos';
import { Falha } from './erros';
import { rodar } from './processo';
import { valida } from './schema';
import { LEITURA_NEGADA } from './sensiveis';

export const MODELO = 'claude-opus-5-6';

/** Nos testes, `antes` aponta para o script que simula o Claude Code. */
export interface Executavel {
  comando: string;
  antes: string[];
  /** A pessoa aceitou pagar por uso. Sem isto, chave de API é recusada, para não cobrar por engano quem tem assinatura. */
  aceitaUso?: boolean;
  /** Quando é o Codex: pasta só do app, com o login do ChatGPT separado do que a pessoa usa em outros programas. */
  casa?: string;
}

export function localizarClaude(env: NodeJS.ProcessEnv = process.env, casa = os.homedir()): Executavel {
  const valorPath = Object.entries(env).find(([k]) => k.toUpperCase() === 'PATH')?.[1] ?? '';
  const pastas = valorPath.split(path.delimiter).map((p) => p.trim().replace(/^"|"$/g, '')).filter((p) => path.isAbsolute(p));
  pastas.push(path.join(casa, '.local', 'bin'));
  const exe = pastas.map((p) => path.join(p, 'claude.exe')).find((p) => fs.existsSync(p));
  if (exe) return { comando: exe, antes: [] };
  if (pastas.some((p) => fs.existsSync(path.join(p, 'claude.cmd')))) {
    throw new Falha(
      'nao_instalado',
      tr('O Claude Code deste PC foi instalado pelo npm (claude.cmd), que o app não consegue iniciar com segurança. Instale a versão para Windows com o comando abaixo e clique em "Verificar de novo".'),
    );
  }
  throw new Falha('nao_instalado');
}

/** Tira credenciais que venceriam a assinatura e variáveis herdadas de outra sessão do Claude Code. */
export function limparAmbiente(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  return Object.fromEntries(
    Object.entries(env).filter(([k]) => /^CLAUDE_CONFIG_DIR$/i.test(k) || !/^(ANTHROPIC_|CLAUDE)/i.test(k)),
  );
}

// Regras de Read também valem para Grep e Glob. Regras Grep(...) são ignoradas pelo Claude Code.
export function montarArgumentos(o: { effort: string; schema: object; arquivoInstrucoes: string; ferramentas: string }): string[] {
  return [
    '-p',
    '--model', MODELO,
    '--effort', o.effort,
    '--safe-mode',
    '--restricted',
    '--strict-mcp-config',
    '--tools', o.ferramentas,
    '--permission-mode', 'dontAsk',
    '--permission-prompts', 'none',
    '--no-session-persistence',
    // stream-json, e não json: mostra qual credencial foi usada e avisa das repetições na hora.
    '--output-format', 'stream-json', '--verbose',
    '--json-schema', JSON.stringify(o.schema),
    '--append-system-prompt-file', o.arquivoInstrucoes,
    '--disallowedTools', 'mcp__*', ...LEITURA_NEGADA.map((p) => `Read(${p})`),
  ];
}

interface Status {
  loggedIn?: boolean;
  authMethod?: string;
  subscriptionType?: string | null;
}

function lerStatus(stdout: string): Status | null {
  try {
    return JSON.parse(stdout) as Status | null;
  } catch {
    return null;
  }
}

/** O status também traz e-mail e organização. O app só lê a forma de login e o plano. */
export function verificarLogin(exe: Executavel, env: NodeJS.ProcessEnv = process.env): Promise<Conta> {
  return new Promise((resolve, reject) => {
    execFile(
      exe.comando,
      [...exe.antes, 'auth', 'status'],
      { cwd: os.tmpdir(), env: limparAmbiente(env), windowsHide: true, timeout: 20_000 },
      // Sem login o código de saída é 1, mas o JSON vem mesmo assim.
      (_erro, stdout) => {
        const status = lerStatus(stdout);
        if (!status) reject(new Falha('outro', tr('O Claude Code não informou o estado do login. Rode "claude auth status" no terminal para ver o motivo.')));
        else if (!status.loggedIn) reject(new Falha('sem_login'));
        else if (status.authMethod === 'claude.ai') resolve({ cobranca: 'assinatura', plano: status.subscriptionType ?? null });
        else if (exe.aceitaUso) resolve({ cobranca: 'uso', plano: null });
        else reject(new Falha('chave_api'));
      },
    );
  });
}

interface Evento {
  type?: string;
  subtype?: string;
  apiKeySource?: string;
  model?: string;
  attempt?: number;
  error?: string;
  error_status?: number | null;
  api_error_status?: number | null;
  usage_limit?: { resets_at?: number };
  rate_limit_info?: { status?: string; resetsAt?: number };
  message?: { model?: string };
  is_error?: boolean;
  result?: string;
  structured_output?: unknown;
}

function falhaLimite(renovaEm: number | undefined, texto: string): Falha {
  if (renovaEm) {
    const quando = new Intl.DateTimeFormat(lingua(), { weekday: 'long', day: '2-digit', month: lingua() === 'en' ? 'short' : '2-digit', hour: '2-digit', minute: '2-digit' });
    return new Falha('limite', tr('O limite renova em {quando}. Seu pedido continua aqui.', { quando: quando.format(renovaEm * 1000) }));
  }
  const informado = /resets\s+([^\n·]+)/i.exec(texto)?.[1]?.trim();
  return new Falha('limite', informado ? tr('Horário de renovação informado pelo Claude: {informado}. Seu pedido continua aqui.', { informado }) : undefined);
}

/** Traduz a falha do Claude Code para um erro da tela. `subtype` é ignorado: vem "success" mesmo com erro. */
function classificar(categoria: string | undefined, status: number | null | undefined, texto: string, renovaEm?: number): Falha {
  if (renovaEm || categoria === 'rate_limit' || status === 429 || /hit your .*limit/i.test(texto)) return falhaLimite(renovaEm, texto);
  if (categoria === 'authentication_failed' || categoria === 'oauth_org_not_allowed' || status === 401 || /not logged in|login expired|run \/login/i.test(texto)) {
    return new Falha('sem_login');
  }
  if (['model_not_found', 'overloaded', 'server_error'].includes(categoria ?? '') || status === 404 || (status ?? 0) >= 500 || /selected model|overloaded/i.test(texto)) {
    return new Falha('modelo');
  }
  if (/unable to connect|connection error|ENOTFOUND|ECONNREFUSED|ECONNRESET|ETIMEDOUT/i.test(texto)) return new Falha('rede');
  const resumo = texto.replace(/\s+/g, ' ').trim().slice(0, 200);
  return new Falha('outro', resumo ? tr('O Claude Code respondeu: {resumo}', { resumo }) : tr('O Claude Code fechou sem responder. Tente de novo.'));
}

export interface Execucao {
  exe: Executavel;
  /** Null quando não há projeto: a IA abre em uma pasta vazia. */
  pasta: string | null;
  instrucoes: string;
  entrada: string;
  schema: object;
  effort: string;
  /** Só ferramentas de leitura: Read, Glob e Grep. Vazio desliga todas. */
  ferramentas: string;
  minutos: number;
  sinal: AbortSignal;
}

export async function executarClaude(o: Execucao): Promise<unknown> {
  const temporaria = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'wish-prompt-'));
  try {
    const arquivoInstrucoes = path.join(temporaria, 'instrucoes.md');
    await fs.promises.writeFile(arquivoInstrucoes, o.instrucoes, 'utf8');
    const vazia = path.join(temporaria, 'vazia');
    await fs.promises.mkdir(vazia);
    return await conversar(o, o.pasta ?? vazia, montarArgumentos({ effort: o.effort, schema: o.schema, arquivoInstrucoes, ferramentas: o.ferramentas }));
  } finally {
    await fs.promises.rm(temporaria, { recursive: true, force: true, maxRetries: 3 }).catch(() => undefined);
  }
}

function conversar(o: Execucao, pasta: string, argumentos: string[]): Promise<unknown> {
  let final: Evento | null = null;
  let categoria: string | undefined;
  let renovaEm: number | undefined;
  return rodar<Evento>({
    comando: o.exe.comando,
    args: [...o.exe.antes, ...argumentos],
    cwd: pasta,
    env: limparAmbiente(process.env),
    entrada: o.entrada,
    minutos: o.minutos,
    sinal: o.sinal,
    tratar(e, interromper) {
      if (e.type === 'system' && e.subtype === 'init') {
        if (e.apiKeySource !== 'none' && !o.exe.aceitaUso) interromper(new Falha('chave_api'));
        else if (e.model !== MODELO) interromper(new Falha('modelo'));
      } else if (e.type === 'system' && e.subtype === 'api_retry') {
        // O Claude Code repete até 10 vezes, por mais de um minuto. O que não se resolve sozinho para antes.
        const tentativa = e.attempt ?? 0;
        if (e.usage_limit) interromper(falhaLimite(e.usage_limit.resets_at, ''));
        else if (tentativa >= 2 && (e.error === 'authentication_failed' || e.error_status === 401)) interromper(new Falha('sem_login'));
        else if (tentativa >= 4 && e.error_status === null) interromper(new Falha('rede'));
      } else if (e.type === 'rate_limit_event') {
        renovaEm = e.rate_limit_info?.status === 'rejected' ? e.rate_limit_info.resetsAt : undefined;
      } else if (e.type === 'assistant') {
        if (e.error) categoria = e.error;
        const modelo = e.message?.model;
        if (modelo && modelo !== '<synthetic>' && modelo !== MODELO) interromper(new Falha('modelo'));
      } else if (e.type === 'result') {
        final = e;
      }
    },
    concluir(codigo, stderr) {
      if (!final || final.is_error !== false || codigo !== 0) throw classificar(categoria, final?.api_error_status, final?.result ?? stderr, renovaEm);
      if (!valida(o.schema, final.structured_output ?? null)) throw new Falha('resposta_invalida');
      return final.structured_output;
    },
    naoAbriu: (sumiu) => (sumiu ? new Falha('nao_instalado') : new Falha('outro', tr('O Windows não conseguiu iniciar o Claude Code.'))),
  });
}
