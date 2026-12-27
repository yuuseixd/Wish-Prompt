import analiseMd from '../../resources/analise.md?raw';
import interpretacaoMd from '../../resources/interpretacao.md?raw';
import { lingua, tr } from '../shared/lingua';
import { linguaDe, situacao } from '../shared/confirmacao';
import { SEM_PROJETO, type Analise, type Entrega, type Fato, type Geracao, type Idioma, type Interpretacao, type LinguaDoPedido, type Rascunho, type ResultadoAnalise } from '../shared/tipos';
import { executarClaude, type Execucao, type Executavel } from './claude';
import { executarCodex } from './codex';
import type { Config } from './config';
import { carregarContexto, salvarAnalise } from './contexto';
import { Falha } from './erros';
import { fotografar } from './fotografia';
import { avisoPastaAmpla } from './pasta';
import { comLingua, entradaGeracao, entradaInterpretacao, instrucoesGeracao, montarPrompt, normalizarExtra, normalizarFatos, normalizarInterpretacao, SEM_PROJETO_NA_LEITURA } from './prompt';
import type { Rascunhos } from './rascunhos';
import { esquemaAnalise, esquemaGeracao, esquemaGeracaoFinal, esquemaInterpretacaoPedida } from './schema';

const MAX_PEDIDO = 100_000;

const executar = (o: Execucao) => (o.exe.casa ? executarCodex(o) : executarClaude(o));

/** Guarda a regra de um processo por vez e o cancelamento. */
export class Tradutor {
  private atual: AbortController | null = null;

  constructor(
    private readonly localizar: () => Executavel,
    private readonly config: () => Config,
    private readonly rascunhos: Rascunhos,
    private readonly dicionario: () => string,
    private readonly idioma: () => Idioma,
  ) {}

  cancelar(): void {
    this.atual?.abort();
  }

  exigirLivre(): void {
    if (this.atual) throw new Falha('ocupado');
  }

  private async sozinho<T>(tarefa: (sinal: AbortSignal) => Promise<T>): Promise<T> {
    this.exigirLivre();
    const controle = new AbortController();
    this.atual = controle;
    try {
      return await tarefa(controle.signal);
    } finally {
      this.atual = null;
    }
  }

  analisar(pasta: string, confirmouAmpla: boolean): Promise<ResultadoAnalise> {
    return this.sozinho(async (sinal) => {
      const aviso = avisoPastaAmpla(pasta);
      if (aviso && !confirmouAmpla) throw new Falha('pasta', `${aviso} ${tr('Confirme antes de analisar.')}`);
      // Antes da análise: o que mudar enquanto ela roda conta como mudança.
      const foto = await fotografar(pasta).catch(() => null);
      const { effortAnalise, minutosAnalise } = this.config();
      const analise = await executar({
        exe: this.localizar(),
        pasta,
        instrucoes: comLingua(analiseMd, lingua(), 'todos os textos da análise, mesmo que o projeto esteja em outro idioma. Não traduza caminhos, comandos, nomes nem textos citados do projeto.'),
        entrada: 'Analise o projeto da pasta atual.',
        schema: esquemaAnalise,
        effort: effortAnalise,
        ferramentas: 'Read,Glob,Grep',
        minutos: minutosAnalise,
        sinal,
      });
      return salvarAnalise(pasta, analise as Analise, foto);
    });
  }

  /** Sem projeto, a IA fica em uma pasta vazia e sem ferramentas: não há o que ler. */
  private chamar(o: Pick<Execucao, 'instrucoes' | 'entrada' | 'schema' | 'ferramentas' | 'sinal'> & { pasta: string }): Promise<unknown> {
    const { effortTraducao, minutosTraducao } = this.config();
    return executar({ ...o, ...(o.pasta === SEM_PROJETO && { pasta: null, ferramentas: '' }), instrucoes: `${o.instrucoes}\n${this.dicionario()}`, exe: this.localizar(), effort: effortTraducao, minutos: minutosTraducao });
  }

  /** Primeira chamada: levanta o que falta decidir. Não escreve o prompt. */
  interpretar(pasta: string): Promise<Rascunho> {
    return this.sozinho(async (sinal) => {
      const { pedido, escolha = [], interpretacao } = this.rascunhos.ler(pasta);
      if (interpretacao) throw new Falha('outro', tr('Este pedido já foi interpretado. Use "Editar meu prompt" para recomeçar.'));
      if (!pedido.trim()) throw new Falha('outro', tr('Escreva o pedido antes de traduzir.'));
      if (pedido.length > MAX_PEDIDO) throw new Falha('outro', tr('O pedido passou de 100 mil caracteres. Encurte antes de traduzir.'));
      const { lingua_do_pedido, tipos_de_entrega, fatos, ...resposta } = (await this.chamar({
        pasta,
        instrucoes: pasta === SEM_PROJETO ? interpretacaoMd + SEM_PROJETO_NA_LEITURA : interpretacaoMd,
        entrada: entradaInterpretacao(this.contexto(pasta), pedido, escolha),
        schema: esquemaInterpretacaoPedida,
        ferramentas: 'Read,Glob,Grep',
        sinal,
      })) as Interpretacao & { lingua_do_pedido: LinguaDoPedido; tipos_de_entrega: Entrega[]; fatos: Omit<Fato, 'id'>[] };
      const entregas = escolha.length ? escolha : [...new Set(tipos_de_entrega)];
      return this.rascunhos.gravar(pasta, { lingua: lingua_do_pedido, interpretacao: normalizarInterpretacao(pasta, resposta), entregas, fatos: normalizarFatos(pasta, fatos, entregas), extra: null, respostas: {}, versoes: [] });
    });
  }

  /** Segunda chamada: só roda com tudo respondido, mesmo que a tela peça antes. */
  gerar(pasta: string): Promise<Rascunho> {
    return this.sozinho(async (sinal) => {
      const r = this.rascunhos.ler(pasta);
      if (!r.interpretacao) throw new Falha('pendencia', tr('Traduza o pedido antes de gerar o prompt.'));
      const { falta } = situacao(r);
      if (falta) throw new Falha('pendencia', falta);
      const idioma = this.idioma();
      const resposta = (await this.chamar({
        pasta,
        instrucoes: instrucoesGeracao(idioma, linguaDe(r), r.entregas, !!r.escolha?.length, pasta === SEM_PROJETO),
        entrada: entradaGeracao(this.contexto(pasta), r),
        schema: r.extra ? esquemaGeracaoFinal : esquemaGeracao,
        // Sem Glob e Grep: a geração não procura arquivos pelo projeto.
        ferramentas: 'Read',
        sinal,
      })) as Geracao;
      if (resposta.nova_pergunta) {
        if (resposta.partes.length) throw new Falha('resposta_invalida');
        return this.rascunhos.gravar(pasta, { extra: normalizarExtra(resposta.nova_pergunta) });
      }
      const prompt = montarPrompt(r, resposta.partes, idioma, pasta === SEM_PROJETO);
      const { destino, titulo, termos_usados, effort_sugerido, imagens } = resposta;
      const versao = { criadaEm: new Date().toISOString(), idioma, destino, titulo, prompt, texto: prompt, termos_usados, effort_sugerido, imagens, respostas: r.respostas };
      return this.rascunhos.gravar(pasta, { versoes: [...this.rascunhos.ler(pasta).versoes, versao] });
    });
  }

  private contexto(pasta: string): string {
    if (pasta === SEM_PROJETO) return '';
    const contexto = carregarContexto(pasta);
    if (!contexto) throw new Falha('contexto', tr('O contexto deste projeto não foi encontrado. Analise o projeto de novo.'));
    return contexto.markdown;
  }
}
