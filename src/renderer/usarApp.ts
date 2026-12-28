import { useCallback, useEffect, useRef, useState } from 'react';
import { tr } from '../shared/lingua';
import { extraPendente, itensDe, situacao } from '../shared/confirmacao';
import { descreverConta, ESCOLHAS, IA_PADRAO, IDIOMA_PADRAO, juntarFala, SEM_PROJETO } from '../shared/tipos';
import type { Arquivado, Atualizacao, Cobranca, Conta, Contexto, ErroApp, Escolha, Ia, Idioma, Projeto, ProjetoRecente, Rascunho, Resposta, RespostaItem, ResultadoAnalise } from '../shared/tipos';
import type { Conferencia } from './AvisoAnalise';
import { usarVoz } from './usarVoz';

const api = window.wishPrompt;

export interface Tarefa {
  tipo: 'analisando' | 'interpretando' | 'gerando';
  inicio: number;
}

export type Dialogo =
  | { tipo: 'ampla'; projeto: Projeto }
  | { tipo: 'conflito'; pasta: string; atual: string; novo: string }
  | { tipo: 'gitignore'; pasta: string }
  | { tipo: 'contexto'; contexto: Contexto }
  | { tipo: 'historico'; itens: Arquivado[] }
  | { tipo: 'compartilhar' }
  | { tipo: 'mudancas' }
  | { tipo: 'voz' }
  | { tipo: 'conta' }
  | { tipo: 'substituir' };

export const ERROS_DE_AMBIENTE = ['nao_instalado', 'sem_login', 'chave_api'];

export function usarApp() {
  const [pronto, setPronto] = useState(false);
  const [projeto, setProjeto] = useState<Projeto | null>(null);
  const [recentes, setRecentes] = useState<ProjetoRecente[]>([]);
  /** Null até a primeira conferência terminar. */
  const [conferencia, setConferencia] = useState<Conferencia | null>(null);
  const conferindo = useRef(0);
  const [trocando, setTrocando] = useState(false);
  const [revisando, setRevisando] = useState(false);
  const [tarefa, setTarefa] = useState<Tarefa | null>(null);
  const [erro, setErro] = useState<ErroApp | null>(null);
  const [aviso, setAviso] = useState('');
  const [ia, setIa] = useState<Ia>(IA_PADRAO);
  /** Undefined até a primeira resposta sobre a conta. Null quando não dá para usar. */
  const [conta, setConta] = useState<Conta | null>();
  /** Por que não dá para usar. Continua valendo depois que a pessoa fecha o aviso. */
  const [bloqueio, setBloqueio] = useState<ErroApp | null>(null);
  const [entrando, setEntrando] = useState(false);
  const [dialogo, setDialogo] = useState<Dialogo | null>(null);
  const [atualizacao, setAtualizacao] = useState<Atualizacao>({ nova: null, mb: null, falha: null, entrou: null });
  const [adiada, setAdiada] = useState(false);
  const [atualizando, setAtualizando] = useState(false);
  /** Porcentagem do download em andamento. */
  const [baixado, setBaixado] = useState<number | null>(null);

  const [idioma, setIdioma] = useState<Idioma>(IDIOMA_PADRAO);

  const rascunho = projeto?.rascunho ?? null;
  const pasta = projeto?.pasta ?? '';
  /** Just Prompt: sem projeto, então não há o que analisar nem conferir. */
  const livre = pasta === SEM_PROJETO;
  const conhecido = livre || !!projeto?.contexto;
  const mudarRascunho = (mudar: (r: Rascunho) => Rascunho) => setProjeto((p) => p && { ...p, rascunho: mudar(p.rascunho) });
  /** A tela muda na hora; o processo principal grava e devolve erro se não conseguir. */
  const gravar = (chamada: Promise<Resposta<null>>) => void chamada.then((r) => { if (!r.ok) setErro(r.erro); });

  const conectar = (nova: Conta, avisar: boolean) => {
    setConta(nova);
    setBloqueio(null);
    setErro((atual) => (atual && [...ERROS_DE_AMBIENTE, 'login'].includes(atual.tipo) ? null : atual));
    if (avisar) setAviso(tr('Conectado com {conta}.', { conta: descreverConta(nova) }));
  };

  const vezDaConta = useRef(0);
  const verificar = useCallback(async (avisar: boolean): Promise<void> => {
    const vez = ++vezDaConta.current;
    const r = await api.verificar();
    // A pessoa trocou de IA enquanto a resposta vinha.
    if (vez !== vezDaConta.current) return;
    if (r.ok) return conectar(r.dados, avisar);
    setConta(null);
    setErro(r.erro);
  }, []);

  // O login também pode vencer no meio do uso, e o erro chega por qualquer chamada.
  useEffect(() => {
    if (!erro || !ERROS_DE_AMBIENTE.includes(erro.tipo)) return;
    setConta(null);
    setBloqueio(erro);
  }, [erro]);

  useEffect(() => {
    void verificar(false);
    void api.ia().then((r) => { if (r.ok) setIa(r.dados); });
    void api.idioma().then((r) => { if (r.ok) setIdioma(r.dados); });
    void api.ultimoProjeto().then((r) => {
      if (r.ok) setProjeto(r.dados);
      else setErro(r.erro);
      setPronto(true);
    });
  }, [verificar]);

  useEffect(() => {
    const procurar = () => void api.atualizacao().then((r) => {
      if (!r.ok) return;
      setAtualizacao(r.dados);
      if (r.dados.entrou) setAviso(tr('Atualizado para a versão {versao}.', { versao: r.dados.entrou }));
    });
    procurar();
    window.addEventListener('focus', procurar);
    // Para quem deixa o app aberto o dia todo.
    const relogio = setInterval(procurar, 10 * 60_000);
    const pararDeOuvir = api.ouvirDownload(setBaixado);
    return () => {
      window.removeEventListener('focus', procurar);
      clearInterval(relogio);
      pararDeOuvir();
    };
  }, []);

  const analisadoEm = projeto?.contexto?.analisadoEm;
  /** Só lê arquivos, sem chamar o Claude. A análise nova é sempre decisão da pessoa. */
  const conferir = useCallback(async () => {
    const vez = ++conferindo.current;
    if (!pasta || !analisadoEm) return;
    const r = await api.conferirAnalise(pasta);
    // Outra conferência, outro projeto ou uma análise nova vale mais que esta resposta.
    if (vez !== conferindo.current) return;
    if (r.ok) {
      setConferencia(r.dados);
      setErro((atual) => (atual?.tipo === 'pasta_ausente' ? null : atual));
    } else if (r.erro.tipo === 'pasta_ausente') {
      setConferencia({ estado: 'ausente' });
      setErro(r.erro);
    } else setConferencia({ estado: 'falha' });
  }, [pasta, analisadoEm]);

  useEffect(() => setConferencia(null), [pasta]);
  useEffect(() => {
    void api.recentes().then((r) => { if (r.ok) setRecentes(r.dados); });
    void conferir();
    const aoVoltar = () => void conferir();
    window.addEventListener('focus', aoVoltar);
    return () => window.removeEventListener('focus', aoVoltar);
  }, [conferir]);

  const guardarContexto = (contexto: Contexto) => setProjeto((p) => p && { ...p, nome: contexto.nome, contexto });

  const aplicarAnalise = (alvo: string, r: ResultadoAnalise) => {
    if (r.tipo === 'conflito') return setDialogo({ tipo: 'conflito', pasta: alvo, atual: r.atual, novo: r.novo });
    guardarContexto(r.contexto);
    if (r.perguntarGitignore) setDialogo({ tipo: 'gitignore', pasta: alvo });
  };

  const analisar = async (alvo: Projeto, confirmouAmpla = false) => {
    if (alvo.avisoAmpla && !confirmouAmpla) return setDialogo({ tipo: 'ampla', projeto: alvo });
    setDialogo(null);
    setErro(null);
    setTarefa({ tipo: 'analisando', inicio: Date.now() });
    const r = await api.analisar(alvo.pasta, confirmouAmpla);
    setTarefa(null);
    if (r.ok) aplicarAnalise(alvo.pasta, r.dados);
    else setErro(r.erro);
  };

  const abrir = async (caminho: string) => {
    setErro(null);
    const r = await api.abrirProjeto(caminho);
    if (!r.ok) return setErro(r.erro);
    setProjeto(r.dados);
    setRevisando(false);
    setTrocando(false);
    if (!r.dados.contexto && r.dados.pasta !== SEM_PROJETO) await analisar(r.dados);
  };

  const escolherPasta = async () => {
    const r = await api.escolherPasta();
    if (!r.ok) setErro(r.erro);
    else if (r.dados) await abrir(r.dados);
  };

  const executar = async (tipo: Tarefa['tipo'], chamada: () => Promise<Resposta<Rascunho>>): Promise<Rascunho | null> => {
    setDialogo(null);
    setErro(null);
    setTarefa({ tipo, inicio: Date.now() });
    const r = await chamada();
    setTarefa(null);
    if (r.ok) {
      mudarRascunho(() => r.dados);
      return r.dados;
    }
    setErro(r.erro);
    if (r.erro.tipo === 'gravacao') {
      // O resultado existe na memória do app, mesmo sem ter ido para o disco.
      const atual = await api.abrirProjeto(pasta);
      if (atual.ok) mudarRascunho(() => atual.dados.rascunho);
    }
    return null;
  };

  const gerarAgora = async () => {
    const novo = await executar('gerando', () => api.gerar(pasta));
    if (!novo) return;
    const falta = extraPendente(novo);
    setRevisando(falta && novo.versoes.length > 0);
    setAviso(falta ? tr('Falta uma última resposta.') : tr('Prompt gerado.'));
  };

  const podeGerar = !tarefa && conhecido && !!rascunho?.interpretacao && situacao(rascunho).falta === null;
  const gerar = () => {
    if (!podeGerar) return;
    const ultima = rascunho?.versoes.at(-1);
    if (ultima && ultima.texto !== ultima.prompt) setDialogo({ tipo: 'substituir' });
    else void gerarAgora();
  };

  const escreverPedido = (pedido: string) => {
    mudarRascunho((r) => ({ ...r, pedido }));
    gravar(api.escreverPedido(pasta, pedido));
  };
  /** Quantas falas já entraram: avisa o campo para levar o cursor ao fim. */
  const [falas, setFalas] = useState(0);
  const fala = usarVoz({
    ia,
    chave: [ia, pasta, rascunho?.id, !!rascunho?.interpretacao, trocando, !!tarefa].join('|'),
    aoTexto: (texto) => {
      escreverPedido(juntarFala(rascunho?.pedido ?? '', texto));
      setFalas((n) => n + 1);
    },
    aoErro: setErro,
    aoAviso: setAviso,
    perguntar: () => setDialogo({ tipo: 'voz' }),
  });

  /** O valor de agora, para quem começou antes de ele mudar. */
  const ocupado = useRef(false);
  ocupado.current = !!tarefa || !!fala.voz;
  const podeTraduzir = !fala.voz && !tarefa && conhecido && !!rascunho && !rascunho.interpretacao && rascunho.pedido.trim() !== '';
  const traduzir = async () => {
    if (!podeTraduzir) return;
    // Não espera nem impede: traduzir com o projeto alterado é permitido.
    void conferir();
    const novo = await executar('interpretando', () => api.interpretar(pasta));
    // Nada para decidir: gera direto.
    if (novo && !itensDe(novo).length) await gerarAgora();
  };

  return {
    ...fala, ia, livre, conhecido, conta, bloqueio, entrando, falas, idioma, atualizacao, adiada, atualizando, baixado, pronto, projeto, recentes, conferencia, rascunho, trocando, revisando, tarefa, erro, aviso, dialogo, podeTraduzir,
    setAviso, setDialogo,
    fecharErro: () => setErro(null),
    /** Vale até fechar o app. */
    adiarAtualizacao: () => setAdiada(true),
    async atualizar() {
      setAtualizando(true);
      let r: Resposta<null> = { ok: true, dados: null };
      if (atualizacao.mb) {
        setBaixado(0);
        r = await api.baixarAtualizacao();
        setBaixado(null);
        if (r.ok) setAtualizacao((a) => ({ ...a, mb: null, falha: null }));
      }
      // Uma tarefa começou durante o download: fica pronto para o próximo clique, sem fechar o app no meio.
      if (r.ok && ocupado.current) return setAtualizando(false);
      if (r.ok) r = await api.atualizar();
      if (r.ok) return; // o app está fechando
      setAtualizando(false);
      setAtualizacao((a) => ({ ...a, falha: r.erro.mensagem }));
    },
    async mudarIdioma(novo: Idioma) {
      const r = await api.mudarIdioma(novo);
      if (r.ok) setIdioma(novo);
      else setErro(r.erro);
    },
    async mudarIa(nova: Ia) {
      const r = await api.mudarIa(nova);
      if (!r.ok) return setErro(r.erro);
      setIa(nova);
      setConta(undefined);
      setBloqueio(null);
      // O que estava na tela pode ser da outra IA. Só ficam os avisos sobre os arquivos do projeto.
      setErro((atual) => (atual && ['gravacao', 'pasta_ausente'].includes(atual.tipo) ? atual : null));
      setAviso('');
      await verificar(false);
    },
    verificar: () => verificar(true),
    async entrar(cobranca: Cobranca) {
      setErro(null);
      setEntrando(true);
      const r = await api.entrar(cobranca);
      setEntrando(false);
      if (r.ok) {
        conectar(r.dados, true);
        setDialogo((d) => (d?.tipo === 'conta' ? null : d));
      } else if (r.erro.tipo !== 'cancelado') setErro(r.erro);
    },
    cancelarLogin: () => void api.cancelarLogin(),
    async aceitarUso() {
      const r = await api.aceitarUso();
      if (!r.ok) return setErro(r.erro);
      conectar(r.dados, true);
      setDialogo((d) => (d?.tipo === 'conta' ? null : d));
    },
    async sair() {
      setDialogo(null);
      const r = await api.sair();
      if (r.ok) await verificar(false);
      else setErro(r.erro);
    },
    async apoiar() {
      const r = await api.apoiar();
      if (!r.ok) setErro(r.erro);
    },
    trocarProjeto: () => { setErro(null); setTrocando(true); },
    voltar: () => { setErro(null); setTrocando(false); },
    abrir,
    escolherPasta,
    analisar,
    traduzir: () => void traduzir(),
    gerar,
    gerarAgora: () => void gerarAgora(),
    cancelar: () => void api.cancelar(),
    escreverPedido,
    /** Marca ou desmarca um tipo. Null volta para o automático. */
    escolherTipo(tipo: Escolha | null) {
      const antes = rascunho?.escolha ?? [];
      const escolha = tipo === null ? [] : ESCOLHAS.filter((e) => (e === tipo) !== antes.includes(e));
      mudarRascunho((r) => ({ ...r, escolha }));
      gravar(api.escolherTipos(pasta, escolha));
    },
    responder(respostas: Record<string, RespostaItem>) {
      mudarRascunho((r) => ({ ...r, respostas: { ...r.respostas, ...respostas } }));
      gravar(api.responder(pasta, respostas));
    },
    editar(texto: string) {
      mudarRascunho((r) => ({ ...r, versoes: r.versoes.map((v, i) => (i === r.versoes.length - 1 ? { ...v, texto } : v)) }));
      gravar(api.editarPrompt(pasta, texto));
    },
    /** O que estava na tela vai para o histórico, então não pede confirmação. */
    async mudarPedido(manterTexto: boolean) {
      const r = await api.mudarPedido(pasta, manterTexto);
      if (!r.ok) return setErro(r.erro);
      setErro(null);
      setRevisando(false);
      mudarRascunho(() => r.dados);
      setAviso(tr('O pedido anterior está no histórico.'));
    },
    mudarRespostas: () => { setErro(null); setRevisando(true); },
    voltarAoPrompt: () => { setErro(null); setRevisando(false); },
    async esquecer(alvo: string) {
      const r = await api.esquecerProjeto(alvo);
      if (r.ok) setRecentes(r.dados);
      else setErro(r.erro);
    },
    async abrirHistorico() {
      const r = await api.historico(pasta);
      if (r.ok) setDialogo({ tipo: 'historico', itens: r.dados });
      else setErro(r.erro);
    },
    async reabrirPedido(id: string) {
      setDialogo(null);
      setErro(null);
      const r = await api.reabrirPedido(pasta, id);
      if (!r.ok) setErro(r.erro);
      // Relê mesmo com erro: a falha pode ter vindo depois da troca.
      const atual = await api.abrirProjeto(pasta);
      if (!atual.ok) return;
      setRevisando(false);
      mudarRascunho(() => atual.dados.rascunho);
    },
    async excluirPedido(id: string) {
      const r = await api.excluirPedido(pasta, id);
      if (r.ok) return setDialogo({ tipo: 'historico', itens: r.dados });
      setDialogo(null);
      setErro(r.erro);
    },
    async compartilhar() {
      setDialogo(null);
      const r = await api.compartilhar(pasta);
      if (!r.ok) return setErro(r.erro);
      setProjeto((p) => p && { ...p, compartilhado: true });
      setAviso(tr('Linha acrescentada ao CLAUDE.md.'));
    },
    /** Lista vazia também quando a pasta sumiu: esse erro já tem aviso próprio. */
    imagens: useCallback(async () => {
      const r = await api.imagens(pasta);
      return r.ok ? r.dados : [];
    }, [pasta]),
    async copiarImagens(numeros: number[]) {
      const r = await api.copiarImagens(pasta, numeros);
      if (!r.ok) return setErro(r.erro);
      setAviso(tr(numeros.length === 1 ? '1 imagem copiada. Cole com Ctrl+V na conversa.' : '{n} imagens copiadas. Cole com Ctrl+V na conversa.', { n: numeros.length }));
    },
    async arrastarImagens(numeros: number[]) {
      const r = await api.arrastarImagens(pasta, numeros);
      if (!r.ok) setErro(r.erro);
    },
    async abrirImagens(numeros: number[]) {
      const r = await api.abrirImagens(pasta, numeros);
      if (!r.ok) setErro(r.erro);
    },
    copiar: async (texto: string) => (await api.copiar(texto)).ok,
    async resolverConflito(alvo: string, usarNova: boolean) {
      setDialogo(null);
      const r = await api.resolverConflito(alvo, usarNova);
      if (r.ok) guardarContexto(r.dados);
      else setErro(r.erro);
    },
    /** Devolve a mensagem de erro para o diálogo, que continua aberto com o texto digitado. */
    async salvarContexto(texto: string, original: string): Promise<string | null> {
      const r = await api.salvarContexto(pasta, texto, original);
      if (!r.ok) return r.erro.mensagem;
      guardarContexto(r.dados);
      setDialogo(null);
      setAviso(tr('Correções salvas. As próximas traduções já usam o seu texto.'));
      return null;
    },
    async ignorarNoGit(alvo: string) {
      setDialogo(null);
      const r = await api.ignorarNoGit(alvo);
      if (r.ok) setAviso(tr('.wish-prompt/ incluída no .gitignore.'));
      else setErro(r.erro);
    },
    async abrirContexto() {
      // Relê do disco: o CONTEXTO.md pode ter sido corrigido em outro editor.
      const r = await api.abrirProjeto(pasta);
      if (!r.ok) return setErro(r.erro);
      setProjeto(r.dados);
      if (r.dados.contexto) setDialogo({ tipo: 'contexto', contexto: r.dados.contexto });
    },
  };
}

export type AppUI = ReturnType<typeof usarApp>;
