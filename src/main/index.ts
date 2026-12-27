import { app, BrowserWindow, clipboard, dialog, ipcMain, Menu, nativeImage, nativeTheme, session, shell, type IpcMainInvokeEvent } from 'electron';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import fs from 'node:fs';
import path from 'node:path';
import { definirLingua, lingua, tr } from '../shared/lingua';
import { ehFala, ehIa, ehIdioma, ESCOLHAS, IA_PADRAO, IDIOMA_PADRAO, SEM_PROJETO, type Api, type Conta, type Escolha, type EventoDitado, type Fala, type Ia, type Idioma, type Projeto, type Resposta, type RespostaItem, type Tema } from '../shared/tipos';
import { aplicarPronta, disponivel, EXE, pastaPronta } from './atualizacao';
import { localizarClaude, verificarLogin, type Executavel } from './claude';
import { localizarCodex, verificarCodex } from './codex';
import { lerConfig } from './config';
import { gravarAtomico } from './arquivo';
import { adotarPastaNova, carregarContexto, compartilhar, conferirAnalise, ignorarNoGit, jaCompartilhado, resolverConflito, salvarEdicao } from './contexto';
import { lerDicionario, salvarDicionario } from './dicionario';
import { Ditado } from './ditado';
import { DitadoChatgpt } from './ditadoChatgpt';
import { Falha, paraErroApp } from './erros';
import { copiarImagens, imagensDoPrompt, porNaAreaDeTransferencia } from './imagens';
import { cancelarLogin, encerrarLogin, entrar, sair } from './login';
import { avisoPastaAmpla, normalizarPasta } from './pasta';
import { encerrarAoSair } from './processo';
import { Projetos } from './projetos';
import { Rascunhos } from './rascunhos';
import { Tradutor } from './tradutor';

const emUserData = (nome: string) => path.join(app.getPath('userData'), nome);
const rascunhos = new Rascunhos(emUserData('pedidos'));
const projetos = new Projetos(app.getPath('userData'));
/** Um dicionário por língua, cada um com as correções de quem usa. */
const arquivoDicionario = () => emUserData(lingua() === 'en' ? 'dicionario.en.md' : 'dicionario.md');
const dicionario = () => lerDicionario(arquivoDicionario(), lingua());
/** O teste de tela troca o Claude Code por um simulador. O app instalado ignora a variável. */
function localizar(): Executavel {
  const simulador = process.env.WISH_PROMPT_SIMULADOR;
  const { aceitaUso } = preferencias();
  if (app.isPackaged || !simulador) return { ...localizarClaude(), aceitaUso };
  const [comando, ...antes] = JSON.parse(simulador) as [string, ...string[]];
  return { comando, antes, aceitaUso };
}

/** Aqui o Codex guarda o estado dele. O login vai para o cofre do Windows. */
const CASA_DO_CODEX = emUserData('codex');
function localizarChatgpt(): Executavel {
  const simulador = process.env.WISH_PROMPT_SIMULADOR_CODEX;
  if (app.isPackaged || !simulador) return localizarCodex(CASA_DO_CODEX);
  const [comando, ...antes] = JSON.parse(simulador) as [string, ...string[]];
  return { comando, antes, casa: CASA_DO_CODEX };
}

const iaEscolhida = () => preferencias().ia ?? IA_PADRAO;
const localizarIa = () => (iaEscolhida() === 'chatgpt' ? localizarChatgpt() : localizar());

const tradutor = new Tradutor(localizarIa, () => lerConfig(emUserData('config.json')), rascunhos, () => dicionario().texto, () => preferencias().idioma ?? IDIOMA_PADRAO);
let janela: BrowserWindow | null = null;
const avisarDitado = (evento: EventoDitado) => janela?.webContents.send('ditado', evento);
const ditadoClaude = new Ditado(() => {
  if (app.isPackaged || !process.env.WISH_PROMPT_DITADO) return localizar();
  const [comando, ...antes] = JSON.parse(process.env.WISH_PROMPT_DITADO) as [string, ...string[]];
  return { comando, antes };
}, emUserData('ditado'), avisarDitado, () => falaEscolhida());
const ditadoChatgpt = new DitadoChatgpt(localizarChatgpt, emUserData('ditado-chatgpt'), avisarDitado);
/** O ditado acompanha a IA escolhida. Só um fica ligado. */
const ditado = () => (iaEscolhida() === 'chatgpt' ? ditadoChatgpt : ditadoClaude);

/** Só o app instalado se atualiza. O teste de tela aponta para uma pasta falsa. */
const PASTA_DO_APP = app.isPackaged ? path.dirname(process.execPath) : (process.env.WISH_PROMPT_PASTA_DO_APP ?? '');
const APLICAR = '--aplicar-atualizacao';
const ENTROU = '--atualizado';
let entrou = process.argv.includes(ENTROU) ? app.getVersion() : null;

function iniciar(exe: string, pasta: string, args: string[]) {
  return spawn(exe, args, { cwd: pasta, detached: true, stdio: 'ignore', shell: false });
}

/** Este processo é a versão nova, aberta pela antiga só para trocar os arquivos. Não abre janela. */
function trocarVersao(): void {
  // Sem isto, o Electron trata o app.asar como pasta e não deixa copiar.
  process.noAsar = true;
  const destino = path.dirname(path.dirname(process.execPath));
  const certo = aplicarPronta(destino);
  const args = process.argv.slice(process.argv.indexOf('--') + 1);
  iniciar(path.join(destino, EXE), destino, certo ? [...args, ENTROU] : args).unref();
}

/** Apaga a versão pronta que já entrou. */
async function limparPronta(): Promise<void> {
  const pronta = pastaPronta(PASTA_DO_APP);
  if (!PASTA_DO_APP || !fs.existsSync(pronta) || disponivel(PASTA_DO_APP, app.getVersion())) return;
  process.noAsar = true;
  try {
    // Quem trocou os arquivos ainda pode estar fechando.
    await fs.promises.rm(pronta, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  } catch {
    // Tenta de novo na próxima abertura.
  } finally {
    process.noAsar = false;
  }
}

interface Preferencias {
  tema?: Tema;
  /** Aceitou mandar o áudio para a IA escolhida. */
  voz?: 'ia';
  /** Língua em que o ditado do Claude ouve. */
  fala?: Fala;
  idioma?: Idioma;
  ia?: Ia;
  /** Aceitou a cobrança por uso. Volta a falso quando entra com a assinatura. */
  aceitaUso?: boolean;
}

/** Até a pessoa escolher, o tema segue o Windows e nenhum áudio sai do computador. */
function preferencias(): Preferencias {
  try {
    const { tema, voz, fala, idioma, ia, aceitaUso } = JSON.parse(fs.readFileSync(emUserData('preferencias.json'), 'utf8')) as Record<string, unknown>;
    return { ...((tema === 'light' || tema === 'dark') && { tema }), ...((voz === 'ia' || voz === 'claude') && { voz: 'ia' as const }), ...(ehFala(fala) && { fala }), ...(ehIdioma(idioma) && { idioma }), ...(ehIa(ia) && { ia }), ...(aceitaUso === true && { aceitaUso }) };
  } catch {
    return {};
  }
}
const mudarPreferencias = (novas: Preferencias) => gravarAtomico(emUserData('preferencias.json'), JSON.stringify({ ...preferencias(), ...novas }));

/** Até a pessoa escolher, vale a língua do Windows, se o ditado a entender. */
function falaEscolhida(): Fala {
  const doWindows = app.getPreferredSystemLanguages()[0]?.split('-')[0]?.toLowerCase();
  const padrao = doWindows === 'nb' || doWindows === 'nn' ? 'no' : doWindows;
  return preferencias().fala ?? (ehFala(padrao) ? padrao : 'en');
}

/** Em segundo plano. A tela acompanha pelos eventos. */
const ligarDitado = () => {
  if (preferencias().voz === 'ia') void ditado().iniciar().catch(() => undefined);
};

async function contaAtual(): Promise<Conta> {
  if (iaEscolhida() === 'chatgpt') return verificarCodex(localizarChatgpt());
  const conta = await verificarLogin(localizar());
  if (conta.cobranca === 'assinatura' && preferencias().aceitaUso) mudarPreferencias({ aceitaUso: false });
  return conta;
}

function abrirProjeto(caminho: string): Projeto {
  if (caminho === SEM_PROJETO) {
    const livre = { pasta: SEM_PROJETO, nome: 'Just Prompt', avisoAmpla: null, contexto: null, rascunho: rascunhos.ler(SEM_PROJETO), compartilhado: false };
    projetos.registrar(livre);
    return livre;
  }
  const pasta = normalizarPasta(caminho);
  const contexto = carregarContexto(pasta);
  const projeto = {
    pasta,
    nome: contexto?.nome ?? (path.basename(pasta) || pasta),
    avisoAmpla: avisoPastaAmpla(pasta),
    contexto,
    rascunho: rascunhos.ler(pasta),
    compartilhado: jaCompartilhado(pasta),
  };
  projetos.registrar(projeto);
  return projeto;
}

/** Ao abrir pela tela, a pasta do contexto com o nome antigo passa ao novo. */
async function abrirAtualizado(caminho: string): Promise<Projeto> {
  if (caminho !== SEM_PROJETO) await adotarPastaNova(normalizarPasta(caminho));
  return abrirProjeto(caminho);
}

const texto = (v: unknown): string => {
  if (typeof v !== 'string') throw new TypeError('argumento inválido');
  return v;
};
const booleano = (v: unknown): boolean => {
  if (typeof v !== 'boolean') throw new TypeError('argumento inválido');
  return v;
};

const tiposValidos = (v: unknown): Escolha[] => {
  if (!Array.isArray(v) || v.some((e) => !ESCOLHAS.includes(e))) throw new TypeError('argumento inválido');
  return ESCOLHAS.filter((e) => v.includes(e));
};

const respostas = (v: unknown): Record<string, RespostaItem> => {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new TypeError('argumento inválido');
  return Object.fromEntries(
    Object.entries(v as Record<string, { valor?: unknown; texto?: unknown } | null>).map(([id, r]) => [
      id,
      r?.texto === undefined ? { valor: texto(r?.valor) } : { valor: texto(r.valor), texto: texto(r.texto) },
    ]),
  );
};

/** Pasta de um projeto que o app já conhece. Se sumiu, é um erro próprio. */
function pastaAberta(v: unknown): string {
  const pasta = texto(v);
  if (!fs.existsSync(pasta)) throw new Falha('pasta_ausente', tr('Ela foi movida, renomeada ou apagada, ou o disco está desconectado: {pasta}. O seu pedido e o histórico continuam guardados.', { pasta }));
  return normalizarPasta(pasta);
}

/** Onde ficam o pedido e o histórico: a pasta de um projeto ou o Just Prompt. */
const lugar = (v: unknown) => (v === SEM_PROJETO ? SEM_PROJETO : pastaAberta(v));

/** Cópias das imagens que acompanham o prompt. Some a cada abertura do app. */
const ANEXOS = emUserData('anexos');

async function miniatura(arquivo: string) {
  try {
    return await nativeImage.createThumbnailFromPath(arquivo, { width: 256, height: 256 });
  } catch {
    // Vazia quando o Electron também não lê o formato.
    const imagem = nativeImage.createFromPath(arquivo);
    return imagem.isEmpty() ? imagem : imagem.resize({ width: 256 });
  }
}

/** A tela só diz os números: os caminhos saem do rascunho e são conferidos de novo. */
function separarImagens(caminho: unknown, numeros: unknown) {
  if (!Array.isArray(numeros)) throw new TypeError('argumento inválido');
  const pasta = pastaAberta(caminho);
  const escolhidas = imagensDoPrompt(pasta, rascunhos.ler(pasta)).filter((i) => numeros.includes(i.numero));
  return { escolhidas, copias: copiarImagens(ANEXOS, escolhidas) };
}

/** Fixo aqui: a tela pede para abrir, mas não escolhe o endereço. */
const DOACAO = 'https://buymeacoffee.com/yuuseixd';

type Dados<K extends keyof Api> = Awaited<ReturnType<Api[K]>> extends Resposta<infer T> ? T : never;
type Tratadores = { [K in keyof Api]: (...args: unknown[]) => Dados<K> | Promise<Dados<K>> };

// Cada argumento é conferido aqui: a tela não é fonte confiável.
const tratadores: Tratadores = {
  ia: () => iaEscolhida(),
  mudarIa(ia) {
    if (!ehIa(ia)) throw new TypeError('argumento inválido');
    tradutor.exigirLivre();
    // Um login aberto é da IA anterior.
    cancelarLogin();
    if (ia === iaEscolhida()) return null;
    ditado().desligar();
    mudarPreferencias({ ia });
    ligarDitado();
    return null;
  },
  verificar: () => contaAtual(),
  async situacaoDaConta(ia) {
    if (!ehIa(ia)) throw new TypeError('argumento inválido');
    try {
      await (ia === 'chatgpt' ? verificarCodex(localizarChatgpt()) : verificarLogin(localizar()));
      return 'conectada';
    } catch (e) {
      return e instanceof Falha && e.erro.tipo === 'nao_instalado' ? 'sem_programa' : 'fora';
    }
  },
  async entrar(cobranca) {
    if (cobranca !== 'assinatura' && cobranca !== 'uso') throw new TypeError('argumento inválido');
    tradutor.exigirLivre();
    if (iaEscolhida() === 'chatgpt') await entrar(localizarChatgpt(), 'assinatura');
    else {
      await entrar(localizar(), cobranca);
      mudarPreferencias({ aceitaUso: cobranca === 'uso' });
    }
    const conta = await contaAtual();
    // O programa do ditado ainda está com a conta anterior.
    ditado().desligar();
    ligarDitado();
    return conta;
  },
  cancelarLogin() {
    cancelarLogin();
    return null;
  },
  async sair() {
    tradutor.exigirLivre();
    ditado().desligar();
    if (iaEscolhida() === 'chatgpt') {
      await sair(localizarChatgpt());
      return null;
    }
    await sair(localizar());
    mudarPreferencias({ aceitaUso: false });
    return null;
  },
  aceitarUso() {
    mudarPreferencias({ aceitaUso: true });
    return contaAtual();
  },
  async ultimoProjeto() {
    const ultimo = projetos.listar()[0];
    return ultimo ? abrirAtualizado(lugar(ultimo.pasta)) : null;
  },
  async escolherPasta() {
    const { filePaths } = await dialog.showOpenDialog(janela!, { title: tr('Escolher a pasta do projeto'), properties: ['openDirectory'] });
    return filePaths[0] ?? null;
  },
  abrirProjeto: (caminho) => abrirAtualizado(projetos.listar().some((p) => p.pasta === caminho) ? lugar(caminho) : texto(caminho)),
  recentes: () => projetos.listar(),
  esquecerProjeto(pasta) {
    // Sem conferir se a pasta existe: é assim que se tira da lista um projeto apagado.
    projetos.esquecer(texto(pasta));
    return projetos.listar();
  },
  conferirAnalise: (pasta) => conferirAnalise(pastaAberta(pasta)),
  async analisar(caminho, confirmou) {
    const pasta = pastaAberta(caminho);
    const resultado = await tradutor.analisar(pasta, booleano(confirmou));
    if (resultado.tipo === 'salvo') abrirProjeto(pasta);
    return resultado;
  },
  resolverConflito(caminho, usarNova) {
    const pasta = pastaAberta(caminho);
    const contexto = resolverConflito(pasta, booleano(usarNova));
    abrirProjeto(pasta);
    return contexto;
  },
  salvarContexto: (pasta, novo, original) => salvarEdicao(pastaAberta(pasta), texto(novo), texto(original)),
  async compartilhar(pasta) {
    await compartilhar(pastaAberta(pasta));
    return null;
  },
  async ignorarNoGit(pasta) {
    await ignorarNoGit(pastaAberta(pasta));
    return null;
  },
  // Durante uma chamada, pedido e respostas ficam congelados.
  escreverPedido(pasta, pedido) {
    tradutor.exigirLivre();
    rascunhos.escreverPedido(lugar(pasta), texto(pedido));
    return null;
  },
  escolherTipos(pasta, tipos) {
    tradutor.exigirLivre();
    rascunhos.escolherTipos(lugar(pasta), tiposValidos(tipos));
    return null;
  },
  interpretar: (pasta) => tradutor.interpretar(lugar(pasta)),
  responder(pasta, novas) {
    tradutor.exigirLivre();
    rascunhos.responder(lugar(pasta), respostas(novas));
    return null;
  },
  gerar: (pasta) => tradutor.gerar(lugar(pasta)),
  editarPrompt(pasta, novo) {
    tradutor.exigirLivre();
    rascunhos.editarPrompt(lugar(pasta), texto(novo));
    return null;
  },
  mudarPedido(pasta, manterTexto) {
    tradutor.exigirLivre();
    return rascunhos.mudarPedido(lugar(pasta), booleano(manterTexto));
  },
  historico: (pasta) => rascunhos.historico(lugar(pasta)),
  reabrirPedido(pasta, id) {
    tradutor.exigirLivre();
    return rascunhos.reabrir(lugar(pasta), texto(id));
  },
  excluirPedido(caminho, id) {
    const pasta = lugar(caminho);
    rascunhos.excluir(pasta, texto(id));
    return rascunhos.historico(pasta);
  },
  lerDicionario: () => dicionario(),
  salvarDicionario(novo) {
    salvarDicionario(arquivoDicionario(), texto(novo));
    return null;
  },
  cancelar() {
    tradutor.cancelar();
    return null;
  },
  copiar(conteudo) {
    clipboard.writeText(texto(conteudo));
    return null;
  },
  async imagens(caminho) {
    const pasta = lugar(caminho);
    return Promise.all(imagensDoPrompt(pasta, rascunhos.ler(pasta)).map(async ({ numero, caminho: relativo, arquivo }) => {
      const pequena = await miniatura(arquivo);
      return { numero, caminho: relativo, miniatura: pequena.isEmpty() ? null : pequena.toDataURL() };
    }));
  },
  async copiarImagens(pasta, numeros) {
    await porNaAreaDeTransferencia(separarImagens(pasta, numeros).copias);
    return null;
  },
  async arrastarImagens(pasta, numeros) {
    const { escolhidas, copias } = separarImagens(pasta, numeros);
    const icone = await miniatura(escolhidas[0]!.arquivo);
    janela?.webContents.startDrag({ file: copias[0]!, files: copias, icon: icone.isEmpty() ? icone : icone.resize({ width: 96 }) });
    return null;
  },
  async abrirImagens(pasta, numeros) {
    separarImagens(pasta, numeros);
    if (await shell.openPath(ANEXOS)) throw new Falha('imagens', tr('O Windows não abriu a pasta das cópias: {pasta}', { pasta: ANEXOS }));
    return null;
  },
  async apoiar() {
    // O teste de tela anota o endereço em vez de abrir o navegador.
    const anotar = process.env.WISH_PROMPT_NAVEGADOR;
    if (app.isPackaged || !anotar) await shell.openExternal(DOACAO);
    else fs.writeFileSync(anotar, DOACAO);
    return null;
  },
  mudarTema(tema) {
    if (tema !== 'light' && tema !== 'dark') throw new TypeError('argumento inválido');
    // Muda também a barra da janela e o prefers-color-scheme que a tela usa.
    nativeTheme.themeSource = tema;
    janela?.setBackgroundColor(corDeFundo());
    mudarPreferencias({ tema });
    return null;
  },
  lingua: () => lingua(),
  idioma: () => preferencias().idioma ?? IDIOMA_PADRAO,
  mudarIdioma(idioma) {
    if (!ehIdioma(idioma)) throw new TypeError('argumento inválido');
    tradutor.exigirLivre();
    mudarPreferencias({ idioma });
    return null;
  },
  estadoVoz: () => ({ aceita: preferencias().voz === 'ia', fala: falaEscolhida(), ditado: ditado().estado }),
  aceitarVoz(sim) {
    mudarPreferencias({ voz: booleano(sim) ? 'ia' : undefined });
    if (!sim) ditado().desligar();
    ligarDitado();
    return null;
  },
  mudarFala(fala) {
    if (!ehFala(fala)) throw new TypeError('argumento inválido');
    if (fala === falaEscolhida()) return null;
    mudarPreferencias({ fala });
    // O Claude Code só lê a língua ao abrir.
    ditadoClaude.desligar();
    ligarDitado();
    return null;
  },
  async comecarDitado(ia, oferta) {
    // Sem a escolha de quem usa, o microfone não liga e o áudio não sai daqui.
    if (preferencias().voz !== 'ia' || ia !== iaEscolhida()) throw new Falha('ditado', tr('O ditado está desligado.'));
    if (ia === 'chatgpt') return ditadoChatgpt.comecar(texto(oferta));
    await ditadoClaude.comecar();
    return null;
  },
  pararDitado: () => ditado().parar(),
  async cancelarDitado() {
    await ditado().cancelar();
    return null;
  },
  atualizacao() {
    const pronta = PASTA_DO_APP ? disponivel(PASTA_DO_APP, app.getVersion()) : null;
    // O motivo foi gravado em português por outro processo, que não conhece a língua escolhida.
    const falha = pronta?.falha && lingua() !== 'pt-BR' ? tr('A troca dos arquivos não terminou. A versão atual continua funcionando.') : (pronta?.falha ?? null);
    const resposta = { nova: pronta?.versao ?? null, falha, entrou };
    entrou = null;
    return resposta;
  },
  async atualizar() {
    tradutor.exigirLivre();
    if (!PASTA_DO_APP || !disponivel(PASTA_DO_APP, app.getVersion())) throw new Falha('atualizacao', tr('A versão nova não está mais disponível.'));
    const args = process.argv.slice(1).filter((a) => a !== ENTROU);
    try {
      const novo = iniciar(path.join(pastaPronta(PASTA_DO_APP), EXE), PASTA_DO_APP, [APLICAR, '--', ...args]);
      await once(novo, 'spawn');
      novo.unref();
    } catch {
      throw new Falha('atualizacao', tr('O Windows não deixou abrir a versão nova. A versão atual continua funcionando.'));
    }
    // Deixa a resposta chegar à tela antes de fechar.
    setTimeout(() => app.quit(), 300);
    return null;
  },
};

function registrarCanais(): void {
  for (const [nome, tratar] of Object.entries(tratadores)) {
    ipcMain.handle(nome, async (evento: IpcMainInvokeEvent, ...args: unknown[]): Promise<Resposta<unknown>> => {
      if (!janela || evento.senderFrame !== janela.webContents.mainFrame) throw new Error('origem não autorizada');
      try {
        return { ok: true, dados: await tratar(...args) };
      } catch (e) {
        return { ok: false, erro: paraErroApp(e) };
      }
    });
  }
}

/** Cor da janela antes de a tela carregar: as mesmas de temas.ts. */
const corDeFundo = () => (nativeTheme.shouldUseDarkColors ? '#11171d' : '#e9eef2');

function criarJanela(): void {
  janela = new BrowserWindow({
    title: `Wish Prompt ${app.getVersion()}`,
    width: 1360,
    height: 860,
    minWidth: 720,
    minHeight: 560,
    show: false,
    backgroundColor: corDeFundo(),
    webPreferences: {
      preload: path.join(import.meta.dirname, '../preload/index.cjs'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      webSecurity: true,
    },
  });
  // Mantém a versão no título: é como conferir se uma atualização entrou.
  janela.on('page-title-updated', (e) => e.preventDefault());
  janela.once('ready-to-show', () => {
    janela?.show();
    void limparPronta();
  });
  janela.on('closed', () => { janela = null; });
  janela.webContents.on('render-process-gone', () => void ditado().cancelar());
  janela.webContents.on('will-navigate', (e) => e.preventDefault());
  janela.webContents.on('will-redirect', (e) => e.preventDefault());
  janela.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));

  const desenvolvimento = process.env.ELECTRON_RENDERER_URL;
  if (!app.isPackaged && desenvolvimento) void janela.loadURL(desenvolvimento);
  else void janela.loadFile(path.join(import.meta.dirname, '../renderer/index.html'));
}

if (process.argv.includes(APLICAR)) {
  trocarVersao();
  app.exit();
} else if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (janela?.isMinimized()) janela.restore();
    janela?.focus();
  });
  app.on('window-all-closed', () => app.quit());
  app.on('will-quit', () => {
    ditadoClaude.encerrar();
    ditadoChatgpt.encerrar();
    encerrarLogin();
    encerrarAoSair();
  });
  void app.whenReady().then(() => {
    Menu.setApplicationMenu(null);
    // A única permissão é o microfone, e só para a tela do app. Câmera e o resto continuam negados.
    session.defaultSession.setPermissionRequestHandler((wc, permissao, responder, pedido) => {
      const tipos = 'mediaTypes' in pedido ? pedido.mediaTypes : undefined;
      responder(permissao === 'media' && wc === janela?.webContents && pedido.isMainFrame && tipos?.length === 1 && tipos[0] === 'audio');
    });
    session.defaultSession.setPermissionCheckHandler((wc, permissao, _origem, pedido) => permissao === 'media' && wc === janela?.webContents && pedido.isMainFrame && pedido.mediaType === 'audio');
    const { tema } = preferencias();
    // A tela é só em inglês. O português fica para os testes, que conferem os textos-chave do código.
    if (!app.isPackaged && process.env.WISH_PROMPT_LINGUA === 'pt-BR') definirLingua('pt-BR');
    if (tema) nativeTheme.themeSource = tema;
    // Uma cópia aberta em outro programa fica para a próxima vez.
    void fs.promises.rm(ANEXOS, { recursive: true, force: true }).catch(() => undefined);
    registrarCanais();
    criarJanela();
    ligarDitado();
  });
}
