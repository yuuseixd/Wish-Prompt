import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, vi } from 'vitest';
import { executarClaude, type Executavel } from '../src/main/claude';
import { Falha } from '../src/main/erros';
import { esquemaGeracao } from '../src/main/schema';
import type { Analise, ErroApp, Geracao } from '../src/shared/tipos';

export const falso: Executavel = { comando: process.execPath, antes: [path.join(import.meta.dirname, 'falso-claude.mjs')] };

const criadas: string[] = [];
export function pastaTemporaria(nome = "projeto 'ação' & cia"): string {
  const base = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'teste-wish-prompt-')));
  criadas.push(base);
  const pasta = path.join(base, nome);
  fs.mkdirSync(pasta);
  return pasta;
}
afterEach(() => {
  for (const p of criadas.splice(0)) fs.rmSync(p, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});

export async function erroDe(acao: () => unknown): Promise<ErroApp> {
  try {
    await acao();
  } catch (e) {
    if (e instanceof Falha) return e.erro;
    throw e;
  }
  throw new Error('deveria ter falhado');
}

export const analise: Analise = {
  nome: 'Loja', resumo: 'Loja de peças com edição e coração.', stack: ['TypeScript'], entradas: ['src/index.ts'],
  comandos: { rodar: 'npm run dev', testar: null, compilar: null }, estrutura: [{ caminho: 'src', funcao: 'código' }], convencoes: [],
  regras_de_negocio: [{ regra: 'O saldo nunca fica negativo', evidencia: 'src/saldo.ts:10' }], areas_sensiveis: ['pagamento'], duvidas: [],
};

export const geracao: Geracao = {
  destino: 'agente',
  titulo: 'Gravação duplicada', partes: [{ texto: 'Corrija a gravação duplicada.', origens: ['pedido'] }],
  termos_usados: [{ termo: 'Causa raiz', motivo: 'O defeito é intermitente' }], effort_sugerido: 'medium', imagens: [],
};

export function executar(cenario: string, extra: { saida?: unknown; minutos?: number; sinal?: AbortSignal; pasta?: string; entrada?: string; aceitaUso?: boolean } = {}) {
  vi.stubEnv('FALSO_CENARIO', cenario);
  vi.stubEnv('FALSO_SAIDA', JSON.stringify(extra.saida ?? geracao));
  return executarClaude({
    exe: { ...falso, aceitaUso: extra.aceitaUso }, pasta: extra.pasta ?? pastaTemporaria(), instrucoes: 'instruções com ação', entrada: extra.entrada ?? 'pedido', schema: esquemaGeracao,
    effort: 'medium', ferramentas: 'Read', minutos: extra.minutos ?? 1, sinal: extra.sinal ?? new AbortController().signal,
  });
}
