import { tr, type Lingua } from './lingua';

/** Quem interpreta e escreve o prompt. */
export const IAS = { claude: 'Claude', chatgpt: 'ChatGPT' } as const;
export type Ia = keyof typeof IAS;
export const IA_PADRAO: Ia = 'claude';
export type SituacaoDaConta = 'conectada' | 'fora' | 'sem_programa';
export const ehIa = (v: unknown): v is Ia => typeof v === 'string' && Object.hasOwn(IAS, v);

export interface Analise {
  nome: string;
  resumo: string;
  stack: string[];
  entradas: string[];
  comandos: { rodar: string | null; testar: string | null; compilar: string | null };
  estrutura: { caminho: string; funcao: string }[];
  convencoes: string[];
  regras_de_negocio: { regra: string; evidencia: string }[];
  areas_sensiveis: string[];
  duvidas: string[];
}

export interface Pergunta {
  id: string;
  texto: string;
  opcoes: string[];
  /** Posição em opcoes. -1 quando a IA não recomendou uma opção válida. */
  recomendada: number;
  motivo: string;
}

export interface Ajuste {
  id: string;
  texto_no_prompt: string;
  motivo: string;
  recomendado: boolean;
  /** O que acontece se for recusado. Só em segurança ou ação irreversível. */
  risco: string | null;
}

export interface Interpretacao {
  entendimento: string;
  perguntas: Pergunta[];
  premissas: { id: string; texto: string }[];
  ajustes: Ajuste[];
  avisos: string[];
  arquivos_relevantes: string[];
}

/** O que vai existir quando o pedido for cumprido. Decide quais detalhes do projeto vão ao prompt. */
export const ENTREGAS = ['codigo', 'imagem', 'video', 'documento', 'outro'] as const;
export type Entrega = (typeof ENTREGAS)[number];

/** Tipos que a pessoa pode marcar no pedido, um ou mais. Nenhum marcado é o automático: a IA descobre. */
export const ESCOLHAS = ['codigo', 'imagem', 'video'] as const satisfies readonly Entrega[];
export type Escolha = (typeof ESCOLHAS)[number];

/** Algo que a primeira etapa viu em um arquivo do projeto e que a segunda leva ao prompt. */
export interface Fato {
  id: string;
  texto: string;
  /** Relativo à pasta do projeto, com barras normais. */
  arquivo: string;
}

/** "externo": texto para colar em uma ferramenta que não abre o projeto, como um gerador de imagem. */
export type Destino = 'agente' | 'externo';

export interface Geracao {
  destino: Destino;
  titulo: string;
  partes: { texto: string; origens: string[] }[];
  termos_usados: { termo: string; motivo: string }[];
  effort_sugerido: 'low' | 'medium' | 'high' | 'xhigh' | 'max';
  /** Caminhos das imagens do projeto que acompanham o prompt, na ordem em que ele as cita. */
  imagens: string[];
  nova_pergunta?: Pergunta | null;
}

export interface RespostaItem {
  /** Pergunta: posição da opção. Premissa e ajuste: "sim" ou "nao". "livre" usa o texto. */
  valor: string;
  texto?: string;
}

/** Idioma em que o prompt sai. A tela segue a língua de lingua.ts, e as perguntas, a língua do pedido. */
export const IDIOMAS = {
  en: 'inglês',
  'pt-BR': 'português do Brasil',
  es: 'espanhol',
  fr: 'francês',
  de: 'alemão',
  it: 'italiano',
} as const;
export type Idioma = keyof typeof IDIOMAS;
export const IDIOMA_PADRAO: Idioma = 'en';
/** "outra": a pessoa escreveu em uma língua fora da lista. */
export type LinguaDoPedido = Idioma | 'outra';
export const ehIdioma = (v: unknown): v is Idioma => typeof v === 'string' && Object.hasOwn(IDIOMAS, v);

export interface Versao {
  criadaEm: string;
  /** Ausente nas versões geradas antes da escolha de idioma, todas em português. */
  idioma?: Idioma;
  /** Ausente nas versões antigas, todas escritas para agente. */
  destino?: Destino;
  titulo: string;
  /** Como foi gerado. */
  prompt: string;
  /** Com as edições feitas à mão. */
  texto: string;
  termos_usados: Geracao['termos_usados'];
  effort_sugerido: Geracao['effort_sugerido'];
  /** Como a IA listou. Ausente nas versões antigas, em que valem só as citadas no texto. */
  imagens?: string[];
  respostas: Record<string, RespostaItem>;
}

/** Pedido em andamento de um projeto. Sobrevive a erro, cancelamento e fechamento do app. */
export interface Rascunho {
  id: string;
  pedido: string;
  /** O que a pessoa marcou. Vale por cima da IA. */
  escolha?: Escolha[];
  /** Língua do pedido, que é a das perguntas, premissas e ajustes. Ausente nos pedidos antigos, todos em português. */
  lingua?: LinguaDoPedido;
  interpretacao: Interpretacao | null;
  /** Ausentes nos pedidos interpretados antes da 0.13.0. */
  entregas?: Entrega[];
  fatos?: Fato[];
  /** Pergunta da única rodada extra. */
  extra: Pergunta | null;
  respostas: Record<string, RespostaItem>;
  versoes: Versao[];
}

/** Imagem para anexar junto com o prompt. */
export interface Imagem {
  numero: number;
  caminho: string;
  /** Imagem pequena em data URL. Null quando o Windows não conseguiu gerar. */
  miniatura: string | null;
}

export interface Contexto {
  nome: string;
  resumo: string;
  analisadoEm: string;
  /** Conteúdo atual do CONTEXTO.md, com as correções da pessoa. */
  markdown: string;
  editado: boolean;
}

/** Ocupa o lugar da pasta no Just Prompt, que começa sem projeto. O asterisco não pode existir em um caminho do Windows. */
export const SEM_PROJETO = '*sem projeto*';

export interface Projeto {
  /** SEM_PROJETO no Just Prompt. */
  pasta: string;
  nome: string;
  /** Motivo do aviso quando a pasta é ampla demais para analisar sem confirmar. */
  avisoAmpla: string | null;
  contexto: Contexto | null;
  rascunho: Rascunho;
  /** O CLAUDE.md do projeto já aponta para o contexto. */
  compartilhado: boolean;
}

export interface Mudanca {
  tipo: 'pasta' | 'dependencia' | 'comando' | 'entrada' | 'configuracao' | 'citado' | 'volume';
  texto: string;
  detalhes?: string[];
}

/** Se a análise salva ainda vale. "sem_base" é de análise feita antes deste recurso. */
export type EstadoAnalise =
  | { estado: 'sem_base' }
  | {
      estado: 'em_dia' | 'alterado';
      mudancas: Mudanca[];
      /** Arquivos com conteúdo editado, que não contam como alteração. */
      editados: number;
      /** Criados, removidos ou movidos. */
      outros: number;
    };

export interface ProjetoRecente {
  pasta: string;
  nome: string;
  analisadoEm: string | null;
}

/** Pedido que saiu da tela. */
export interface Arquivado extends Rascunho {
  arquivadoEm: string;
}

/** Pasta que o app cria em cada projeto, com o contexto. */
export const PASTA_DO_CONTEXTO = '.wish-prompt';

/** Linha acrescentada ao CLAUDE.md do projeto. */
export const LINHA_COMPARTILHAR = `@${PASTA_DO_CONTEXTO}/CONTEXTO.md`;

export interface Atualizacao {
  /** Versão pronta para entrar. Null quando o app está em dia. */
  nova: string | null;
  /** Quanto falta baixar da internet. Null quando já está neste computador. */
  mb: number | null;
  /** Por que a última tentativa não entrou. */
  falha: string | null;
  /** Versão que acabou de entrar, informada uma vez. */
  entrou: string | null;
}

export type ResultadoAnalise =
  | { tipo: 'salvo'; contexto: Contexto; perguntarGitignore: boolean }
  | { tipo: 'conflito'; atual: string; novo: string };

export type TipoErro =
  | 'nao_instalado'
  | 'sem_login'
  | 'chave_api'
  | 'login'
  | 'limite'
  | 'modelo'
  | 'tempo'
  | 'rede'
  | 'cancelado'
  | 'ocupado'
  | 'resposta_invalida'
  | 'pasta'
  | 'pasta_ausente'
  | 'contexto'
  | 'pendencia'
  | 'sem_origem'
  | 'gravacao'
  | 'atualizacao'
  | 'sem_fala'
  | 'microfone'
  | 'ditado'
  | 'imagens'
  | 'outro';

export interface ErroApp {
  tipo: TipoErro;
  titulo: string;
  mensagem: string;
  /** Comando que a pessoa pode copiar e rodar no terminal. */
  comando?: string;
}

/** Línguas que o ditado do Claude entende, segundo a documentação do Claude Code. O do ChatGPT reconhece a língua sozinho. */
export const FALAS = ['en', 'pt', 'es', 'fr', 'de', 'it', 'cs', 'da', 'nl', 'el', 'hi', 'id', 'ja', 'ko', 'no', 'pl', 'ru', 'sv', 'tr', 'uk'] as const;
export type Fala = (typeof FALAS)[number];
export const ehFala = (v: unknown): v is Fala => FALAS.includes(v as Fala);

/** Acrescenta a fala ao fim do pedido, sem mexer no que já estava escrito. */
export const juntarFala = (pedido: string, fala: string) => (pedido === '' || /\s$/.test(pedido) ? pedido + fala : `${pedido} ${fala}`);

export type Resposta<T> = { ok: true; dados: T } | { ok: false; erro: ErroApp };

export interface EstadoDitado {
  fase: 'desligado' | 'iniciando' | 'pronto' | 'falhou';
  motivo: string | null;
}

export type EventoDitado =
  | { tipo: 'estado'; estado: EstadoDitado }
  /** Tudo o que foi entendido até agora nesta fala. */
  | { tipo: 'texto'; texto: string }
  /** O ditado parou sozinho. */
  | { tipo: 'parou'; motivo: string };

export type Tema = 'light' | 'dark';

/** "assinatura": limite do plano Claude. "uso": chave de API ou outro provedor, pago à parte. */
export type Cobranca = 'assinatura' | 'uso';

export interface Conta {
  /** Ausente: Claude. */
  ia?: Ia;
  cobranca: Cobranca;
  /** Nome do plano, como "pro". Null quando o Claude Code não informa. */
  plano: string | null;
}

export const descreverConta = ({ ia, cobranca, plano }: Conta) =>
  ia === 'chatgpt' ? tr('a sua conta do ChatGPT') : cobranca === 'uso' ? tr('cobrança por uso') : plano ? tr('assinatura {plano}', { plano: `${plano.charAt(0).toUpperCase()}${plano.slice(1)}` }) : tr('assinatura');

export interface Api {
  ia(): Promise<Resposta<Ia>>;
  mudarIa(ia: Ia): Promise<Resposta<null>>;
  /** Conta da IA escolhida. */
  /** Sem trocar de IA nem gastar o plano. */
  situacaoDaConta(ia: Ia): Promise<Resposta<SituacaoDaConta>>;
  verificar(): Promise<Resposta<Conta>>;
  /** Abre o login oficial no navegador e responde quando ele termina. */
  entrar(cobranca: Cobranca): Promise<Resposta<Conta>>;
  cancelarLogin(): Promise<Resposta<null>>;
  /** No Claude, vale para o Claude Code do computador inteiro. No ChatGPT, só para este app. */
  sair(): Promise<Resposta<null>>;
  /** Continua com a chave de API que já está no Claude Code. */
  aceitarUso(): Promise<Resposta<Conta>>;
  ultimoProjeto(): Promise<Resposta<Projeto | null>>;
  escolherPasta(): Promise<Resposta<string | null>>;
  abrirProjeto(caminho: string): Promise<Resposta<Projeto>>;
  analisar(pasta: string, confirmouAmpla: boolean): Promise<Resposta<ResultadoAnalise>>;
  resolverConflito(pasta: string, usarNova: boolean): Promise<Resposta<Contexto>>;
  salvarContexto(pasta: string, texto: string, original: string): Promise<Resposta<Contexto>>;
  ignorarNoGit(pasta: string): Promise<Resposta<null>>;
  escreverPedido(pasta: string, pedido: string): Promise<Resposta<null>>;
  /** Lista vazia volta para o automático. */
  escolherTipos(pasta: string, tipos: Escolha[]): Promise<Resposta<null>>;
  interpretar(pasta: string): Promise<Resposta<Rascunho>>;
  responder(pasta: string, respostas: Record<string, RespostaItem>): Promise<Resposta<null>>;
  gerar(pasta: string): Promise<Resposta<Rascunho>>;
  editarPrompt(pasta: string, texto: string): Promise<Resposta<null>>;
  /** Recomeça com o mesmo texto ou em branco. O anterior vai para o histórico. */
  mudarPedido(pasta: string, manterTexto: boolean): Promise<Resposta<Rascunho>>;
  historico(pasta: string): Promise<Resposta<Arquivado[]>>;
  reabrirPedido(pasta: string, id: string): Promise<Resposta<Rascunho>>;
  excluirPedido(pasta: string, id: string): Promise<Resposta<Arquivado[]>>;
  recentes(): Promise<Resposta<ProjetoRecente[]>>;
  esquecerProjeto(pasta: string): Promise<Resposta<ProjetoRecente[]>>;
  conferirAnalise(pasta: string): Promise<Resposta<EstadoAnalise>>;
  compartilhar(pasta: string): Promise<Resposta<null>>;
  cancelar(): Promise<Resposta<null>>;
  copiar(texto: string): Promise<Resposta<null>>;
  /** Imagens da última versão do prompt. */
  imagens(pasta: string): Promise<Resposta<Imagem[]>>;
  /** Põe cópias das imagens na área de transferência, para colar todas de uma vez. */
  copiarImagens(pasta: string, numeros: number[]): Promise<Resposta<null>>;
  /** Começa a arrastar cópias das imagens para fora do app. */
  arrastarImagens(pasta: string, numeros: number[]): Promise<Resposta<null>>;
  /** Copia as imagens para uma pasta do app e abre essa pasta. */
  abrirImagens(pasta: string, numeros: number[]): Promise<Resposta<null>>;
  mudarTema(tema: Tema): Promise<Resposta<null>>;
  /** Abre a página de doação no navegador. */
  apoiar(): Promise<Resposta<null>>;
  lingua(): Promise<Resposta<Lingua>>;
  idioma(): Promise<Resposta<Idioma>>;
  mudarIdioma(idioma: Idioma): Promise<Resposta<null>>;
  estadoVoz(): Promise<Resposta<{ aceita: boolean; fala: Fala; ditado: EstadoDitado }>>;
  /** Sem este sim, o microfone não liga e nenhum áudio sai do computador. */
  aceitarVoz(sim: boolean): Promise<Resposta<null>>;
  mudarFala(fala: Fala): Promise<Resposta<null>>;
  /** O ChatGPT recebe a oferta de chamada da tela e devolve a resposta. O Claude ouve sozinho. */
  comecarDitado(ia: Ia, oferta?: string): Promise<Resposta<string | null>>;
  pararDitado(): Promise<Resposta<string>>;
  cancelarDitado(): Promise<Resposta<null>>;
  atualizacao(): Promise<Resposta<Atualizacao>>;
  /** Traz da internet e confere a assinatura. O app continua em uso. */
  baixarAtualizacao(): Promise<Resposta<null>>;
  /** Fecha o app, troca os arquivos e abre a versão nova. */
  atualizar(): Promise<Resposta<null>>;
}

export interface Avisos {
  /** Devolve a função que para de ouvir. */
  ouvirDitado(avisar: (evento: EventoDitado) => void): () => void;
  /** Porcentagem já baixada da versão nova. */
  ouvirDownload(avisar: (porcento: number) => void): () => void;
}
