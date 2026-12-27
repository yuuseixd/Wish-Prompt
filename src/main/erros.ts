import { tr, type Texto } from '../shared/lingua';
import type { ErroApp, Ia, TipoErro } from '../shared/tipos';

interface Textos { titulo: Texto; mensagem: Texto; comando?: string }

const TEXTOS: Record<TipoErro, Textos> = {
  nao_instalado: {
    titulo: 'Claude Code não encontrado',
    mensagem: 'O app usa o Claude Code para falar com o Claude. Instale pelo PowerShell com o comando abaixo e clique em "Verificar de novo".',
    comando: 'irm https://claude.ai/install.ps1 | iex',
  },
  sem_login: {
    titulo: 'Entre na sua conta do Claude',
    mensagem: 'Você ainda não entrou neste computador, ou o login venceu.',
  },
  chave_api: {
    titulo: 'O Claude Code está com cobrança por uso',
    mensagem: 'O login atual usa chave de API ou outro provedor, e não a assinatura do Claude. Cada análise e tradução seria cobrada à parte. Escolha como continuar.',
  },
  login: {
    titulo: 'O login não terminou',
    mensagem: 'Tente de novo. Se o navegador não abrir, rode o comando abaixo no terminal e clique em "Verificar de novo".',
    comando: 'claude auth login',
  },
  limite: { titulo: 'Limite de uso atingido', mensagem: 'Tente de novo quando o limite renovar.' },
  modelo: {
    titulo: 'O Opus 5.6 não respondeu',
    mensagem: 'O modelo está indisponível ou sobrecarregado agora. O app não troca de modelo; tente de novo em alguns minutos.',
  },
  tempo: { titulo: 'O tempo acabou', mensagem: 'Passou do tempo limite e foi encerrado. Tente de novo.' },
  rede: { titulo: 'Sem conexão com o Claude', mensagem: 'Confira a internet e tente de novo.' },
  cancelado: { titulo: 'Cancelado', mensagem: 'Nada foi alterado.' },
  ocupado: { titulo: 'Já há uma tarefa em andamento', mensagem: 'Espere terminar ou cancele antes de começar outra.' },
  resposta_invalida: { titulo: 'A resposta veio incompleta', mensagem: 'A IA não devolveu o formato esperado. Tente de novo.' },
  pasta: { titulo: 'Não foi possível abrir a pasta', mensagem: 'Confira o caminho.' },
  pasta_ausente: {
    titulo: 'A pasta do projeto não foi encontrada',
    mensagem: 'Ela foi movida, renomeada ou apagada, ou o disco está desconectado.',
  },
  contexto: { titulo: 'Não foi possível salvar o contexto', mensagem: 'Confira a pasta .wish-prompt do projeto.' },
  pendencia: { titulo: 'Ainda falta responder', mensagem: 'O prompt só pode ser gerado com tudo respondido.' },
  sem_origem: {
    titulo: 'O prompt foi recusado',
    mensagem: 'A IA escreveu um trecho que não vem do seu pedido, do contexto nem das suas respostas. Suas respostas continuam aqui; gere de novo.',
  },
  gravacao: { titulo: 'Não foi possível salvar', mensagem: 'O app não conseguiu gravar o seu pedido no disco. Copie o que escreveu antes de fechar.' },
  atualizacao: { titulo: 'Não foi possível atualizar', mensagem: 'A versão atual continua funcionando. Tente de novo.' },
  ditado: { titulo: 'O ditado do Claude falhou', mensagem: 'Clique em "Falar" para tentar de novo.' },
  sem_fala: { titulo: 'Não ouvi nenhuma fala', mensagem: 'Confira se o microfone certo está escolhido nas configurações de som do Windows e tente de novo.' },
  microfone: { titulo: 'Não foi possível usar o microfone', mensagem: 'Confira o microfone e tente de novo.' },
  imagens: { titulo: 'Não foi possível separar as imagens', mensagem: 'O app não conseguiu copiar as imagens do projeto. Os originais não mudaram. Tente de novo.' },
  outro: { titulo: 'Algo deu errado', mensagem: 'Tente de novo.' },
};

/** O que muda quando a IA é o ChatGPT. */
const NO_CHATGPT: Partial<Record<TipoErro, Textos>> = {
  nao_instalado: {
    titulo: 'Codex não encontrado',
    mensagem: 'O app usa o Codex, da OpenAI, para falar com o ChatGPT. Instale pelo PowerShell com o comando abaixo e clique em "Verificar de novo".',
    comando: 'irm https://chatgpt.com/codex/install.ps1 | iex',
  },
  sem_login: { titulo: 'Entre na sua conta do ChatGPT', mensagem: 'Você ainda não entrou no ChatGPT por este app, ou o login venceu.' },
  login: { titulo: 'O login não terminou', mensagem: 'Tente de novo. O login acontece no navegador, no site da OpenAI.' },
  modelo: {
    titulo: 'O GPT-6.3 Astra não respondeu',
    mensagem: 'O modelo está indisponível agora, ou o seu plano não inclui ele. O app não troca de modelo; tente de novo em alguns minutos.',
  },
  rede: { titulo: 'Sem conexão com o ChatGPT', mensagem: 'Confira a internet e tente de novo.' },
  ditado: { titulo: 'O ditado do ChatGPT falhou', mensagem: 'Clique em "Falar" para tentar de novo.' },
};

export class Falha extends Error {
  readonly erro: ErroApp;

  /** `mensagem` já vem traduzida. */
  constructor(tipo: TipoErro, mensagem?: string, ia: Ia = 'claude') {
    const { titulo, mensagem: comum, comando } = (ia === 'chatgpt' && NO_CHATGPT[tipo]) || TEXTOS[tipo];
    const texto = mensagem ?? tr(comum);
    super(texto);
    this.erro = { tipo, titulo: tr(titulo), mensagem: texto, ...(comando && { comando }) };
  }
}

export function paraErroApp(e: unknown): ErroApp {
  if (e instanceof Falha) return e.erro;
  const codigo = (e as NodeJS.ErrnoException | null)?.code;
  if (codigo === 'EACCES' || codigo === 'EPERM' || codigo === 'EROFS') {
    return new Falha('outro', tr('O Windows negou o acesso a um arquivo. Confira as permissões da pasta do projeto.')).erro;
  }
  return new Falha('outro', codigo ? tr('Tente de novo. Código do erro: {codigo}.', { codigo }) : undefined).erro;
}
