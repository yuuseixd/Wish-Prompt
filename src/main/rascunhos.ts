import { createHash, randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { tr } from '../shared/lingua';
import { respostaValida } from '../shared/confirmacao';
import type { Arquivado, Escolha, Rascunho, RespostaItem } from '../shared/tipos';
import { gravarAtomico } from './arquivo';
import { Falha } from './erros';
import { esquemaInterpretacao, valida } from './schema';

const novo = (pedido = ''): Rascunho => ({ id: randomUUID(), pedido, interpretacao: null, extra: null, respostas: {}, versoes: [] });

function integro(v: Rascunho | null | undefined): v is Rascunho {
  return (
    typeof v?.id === 'string' && typeof v.pedido === 'string' && Array.isArray(v.versoes) &&
    typeof v.respostas === 'object' && v.respostas !== null &&
    (v.interpretacao === null || valida(esquemaInterpretacao, v.interpretacao))
  );
}

/** Pedido em andamento e histórico de cada projeto, em userData. Toda mudança vai para o disco na hora. */
export class Rascunhos {
  private readonly memoria = new Map<string, Rascunho>();

  constructor(private readonly dir: string) {}

  private arquivo(pasta: string): string {
    return path.join(this.dir, `${createHash('sha256').update(pasta.toLowerCase()).digest('hex').slice(0, 32)}.json`);
  }

  ler(pasta: string): Rascunho {
    const guardado = this.memoria.get(pasta);
    if (guardado) return guardado;
    const arquivo = this.arquivo(pasta);
    let rascunho: Rascunho | null = null;
    if (fs.existsSync(arquivo)) {
      try {
        rascunho = (JSON.parse(fs.readFileSync(arquivo, 'utf8')) as { rascunho: Rascunho | null }).rascunho;
      } catch {
        // Conferido abaixo.
      }
      // Arquivo ilegível é separado, e não sobrescrito: pode ter respostas recuperáveis.
      if (!integro(rascunho)) {
        rascunho = null;
        fs.renameSync(arquivo, `${arquivo}.${Date.now()}.ilegivel`);
      }
    }
    const atual = rascunho ?? novo();
    this.memoria.set(pasta, atual);
    return atual;
  }

  gravar(pasta: string, mudanca: Partial<Rascunho>): Rascunho {
    const rascunho = { ...this.ler(pasta), ...mudanca };
    // A memória muda antes do disco: se a gravação falhar, a sessão aberta não perde nada.
    this.memoria.set(pasta, rascunho);
    try {
      fs.mkdirSync(this.dir, { recursive: true });
      gravarAtomico(this.arquivo(pasta), JSON.stringify({ pasta, rascunho }));
    } catch {
      throw new Falha('gravacao');
    }
    return rascunho;
  }

  escreverPedido(pasta: string, pedido: string): void {
    if (this.ler(pasta).interpretacao) throw new Falha('outro', tr('Use "Editar meu prompt" antes de alterar o texto.'));
    this.gravar(pasta, { pedido });
  }

  escolherTipos(pasta: string, escolha: Escolha[]): void {
    if (this.ler(pasta).interpretacao) throw new Falha('outro', tr('Use "Editar meu prompt" antes de alterar o texto.'));
    this.gravar(pasta, { escolha });
  }

  responder(pasta: string, novas: Record<string, RespostaItem>): void {
    const atual = this.ler(pasta);
    const limpas = Object.entries(novas).map(([id, r]) => {
      if (!respostaValida(atual, id, r)) throw new Falha('outro', tr('Esta resposta não pertence ao pedido atual. Abra o projeto de novo.'));
      return [id, r.texto === undefined ? { valor: r.valor } : { valor: r.valor, texto: r.texto }] as const;
    });
    this.gravar(pasta, { respostas: { ...atual.respostas, ...Object.fromEntries(limpas) } });
  }

  editarPrompt(pasta: string, texto: string): void {
    const { versoes } = this.ler(pasta);
    const ultima = versoes.at(-1);
    if (ultima) this.gravar(pasta, { versoes: [...versoes.slice(0, -1), { ...ultima, texto }] });
  }

  /** Recomeça com o mesmo texto ou em branco. O pedido anterior, com as respostas, vai para o histórico. */
  mudarPedido(pasta: string, manterTexto: boolean): Rascunho {
    const atual = this.ler(pasta);
    if (atual.interpretacao || atual.versoes.length) this.arquivar(pasta, atual);
    // A escolha do tipo é do pedido: em um pedido novo volta para o automático.
    return this.gravar(pasta, { ...novo(manterTexto ? atual.pedido : ''), escolha: manterTexto ? atual.escolha : undefined, entregas: undefined, fatos: undefined });
  }

  /** Pedidos arquivados, do mais recente para o mais antigo. */
  historico(pasta: string): Arquivado[] {
    const vistos = new Set([this.ler(pasta).id]);
    return this.linhas(pasta)
      .map((l) => l.item)
      .reverse()
      .filter((i): i is Arquivado => !!i && !vistos.has(i.id) && !!vistos.add(i.id));
  }

  /** Traz um pedido de volta. O que estava na tela vai para o histórico. */
  reabrir(pasta: string, id: string): Rascunho {
    const item = this.historico(pasta).find((i) => i.id === id);
    if (!item) throw new Falha('outro', tr('Este pedido não está mais no histórico.'));
    const atual = this.ler(pasta);
    if (atual.pedido.trim()) this.arquivar(pasta, atual);
    const { pedido, escolha, lingua, interpretacao, entregas, fatos, extra, respostas, versoes } = item;
    const reaberto = this.gravar(pasta, { id, pedido, escolha, lingua, interpretacao, entregas, fatos, extra, respostas, versoes });
    // Por último: uma queda antes daqui deixa uma cópia a mais, nunca a menos.
    this.excluir(pasta, id);
    return reaberto;
  }

  excluir(pasta: string, id: string): void {
    const restantes = this.linhas(pasta).filter((l) => l.item?.id !== id);
    try {
      gravarAtomico(this.arquivoHistorico(pasta), restantes.map((l) => `${l.bruta}\n`).join(''));
    } catch {
      throw new Falha('gravacao', tr('O app não conseguiu alterar o histórico. Nada foi excluído.'));
    }
  }

  private arquivoHistorico(pasta: string): string {
    return this.arquivo(pasta).replace(/\.json$/, '.historico.jsonl');
  }

  /** Linha ilegível fica com item null e é mantida ao regravar. */
  private linhas(pasta: string): { bruta: string; item: Arquivado | null }[] {
    const arquivo = this.arquivoHistorico(pasta);
    if (!fs.existsSync(arquivo)) return [];
    return fs.readFileSync(arquivo, 'utf8').split('\n').filter(Boolean).map((bruta) => {
      try {
        const item = JSON.parse(bruta) as Arquivado;
        return { bruta, item: integro(item) && typeof item.arquivadoEm === 'string' ? item : null };
      } catch {
        return { bruta, item: null };
      }
    });
  }

  private arquivar(pasta: string, rascunho: Rascunho): void {
    try {
      const linha = JSON.stringify({ arquivadoEm: new Date().toISOString(), pasta, ...rascunho });
      fs.mkdirSync(this.dir, { recursive: true });
      fs.appendFileSync(this.arquivoHistorico(pasta), `${linha}\n`, 'utf8');
    } catch {
      throw new Falha('gravacao', tr('O app não conseguiu guardar o pedido atual no histórico, então nada foi descartado.'));
    }
  }
}
