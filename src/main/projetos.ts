import fs from 'node:fs';
import path from 'node:path';
import type { Projeto, ProjetoRecente } from '../shared/tipos';
import { gravarAtomico } from './arquivo';

const integro = (v: ProjetoRecente | null) =>
  typeof v?.pasta === 'string' && typeof v.nome === 'string' && (v.analisadoEm === null || typeof v.analisadoEm === 'string');

/** Projetos já abertos, do mais recente para o mais antigo. */
export class Projetos {
  private readonly arquivo: string;

  constructor(private readonly dir: string) {
    this.arquivo = path.join(dir, 'projetos.json');
  }

  listar(): ProjetoRecente[] {
    try {
      const lista = JSON.parse(fs.readFileSync(this.arquivo, 'utf8')) as ProjetoRecente[];
      return Array.isArray(lista) ? lista.filter(integro) : [];
    } catch {
      return this.daFase1();
    }
  }

  registrar({ pasta, nome, contexto }: Pick<Projeto, 'pasta' | 'nome' | 'contexto'>): void {
    this.gravar([{ pasta, nome, analisadoEm: contexto?.analisadoEm ?? null }, ...this.listar().filter((p) => p.pasta !== pasta)]);
  }

  /** Tira só da lista. O contexto, o pedido e o histórico continuam guardados. */
  esquecer(pasta: string): void {
    this.gravar(this.listar().filter((p) => p.pasta !== pasta));
  }

  private gravar(lista: ProjetoRecente[]): void {
    gravarAtomico(this.arquivo, JSON.stringify(lista));
  }

  /** Até a Fase 1, o app guardava só o último projeto. */
  private daFase1(): ProjetoRecente[] {
    try {
      const { ultimaPasta } = JSON.parse(fs.readFileSync(path.join(this.dir, 'estado.json'), 'utf8')) as { ultimaPasta: unknown };
      return typeof ultimaPasta === 'string' ? [{ pasta: ultimaPasta, nome: path.basename(ultimaPasta), analisadoEm: null }] : [];
    } catch {
      return [];
    }
  }
}
