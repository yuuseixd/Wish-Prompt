import fs from 'node:fs';
import path from 'node:path';
import { afterEach } from 'vitest';
import { Ditado } from '../src/main/ditado';
import type { EventoDitado, Fala } from '../src/shared/tipos';
import { pastaTemporaria } from './apoio';

const abertos: Ditado[] = [];
afterEach(() => {
  for (const d of abertos.splice(0)) d.encerrar();
});

export function cenario(dados: object, fala: Fala = 'pt') {
  const dir = pastaTemporaria();
  const mudar = (novo: object) => fs.writeFileSync(path.join(dir, 'ditado.json'), JSON.stringify({ fala: '', ...novo }));
  mudar(dados);
  const eventos: EventoDitado[] = [];
  const ditado = new Ditado(() => ({ comando: process.execPath, antes: [path.join(import.meta.dirname, 'falso-ditado.mjs'), dir] }), path.join(dir, 'sessao'), (e) => eventos.push(e), () => fala);
  abertos.push(ditado);
  const ler = (nome: string) => fs.readFileSync(path.join(dir, nome), 'utf8');
  return { ditado, eventos, mudar, ler, textos: () => eventos.flatMap((e) => (e.tipo === 'texto' ? [e.texto] : [])) };
}
/** Lê na tela do simulador se o microfone está ligado. */
export const ligado = (d: Ditado) => (d as unknown as { texto(): string }).texto().includes('● REC');
export const vivo = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};
