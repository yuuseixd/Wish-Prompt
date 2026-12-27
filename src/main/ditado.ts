// Ditado do Claude: um Claude Code oficial, aberto em segundo plano na conta de quem usa, ouve e transcreve.
// O app lê o campo de texto dele ao vivo e recebe o texto final por um gancho que bloqueia o envio ao modelo.
import { spawnSync } from 'node:child_process';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { setTimeout as dormir } from 'node:timers/promises';
import xterm from '@xterm/headless';
import type { IPty } from 'node-pty';
import { tr, type Texto } from '../shared/lingua';
import type { EstadoDitado, EventoDitado, Fala } from '../shared/tipos';
import { limparAmbiente, MODELO, type Executavel } from './claude';
import { TASKKILL } from './processo';
import { Falha } from './erros';

const COLUNAS = 240;
const LINHAS = 60;
const GRAVANDO = /\bREC\b|tap to send|listening/i;
const TRANSCREVENDO = /transcribing/i;
/** Avisos do Claude Code que explicam por que o ditado parou ou não começou. */
const PROBLEMA = /dictation stopped[^·]*|no speech detected[^·]*|no audio detected[^·]*|voice (mode|input|stream)[^·]*|microphone access[^·]*/i;
const TECLA = { espaco: ' ', enter: '\r', esc: '\x1b', baixo: '\x1b[B', limpar: '\x15' };

const TRADUCAO: [RegExp, Texto][] = [
  [/no new words|no speech/i, 'Não ouvi nenhuma fala.'],
  [/no audio/i, 'O microfone não enviou som. Confira o microfone padrão do Windows.'],
  [/microphone access/i, 'O Windows bloqueou o microfone para aplicativos da área de trabalho.'],
  [/lost the microphone/i, 'O microfone foi desconectado.'],
  [/connection|websocket|connect/i, 'A conexão com o serviço de voz caiu.'],
  [/10m limit/i, 'A fala chegou ao limite de 10 minutos.'],
  [/account|subscription|sign-in/i, 'O Claude Code não encontrou a sua conta do Claude.'],
];
const explicar = (aviso: string) => tr(TRADUCAO.find(([padrao]) => padrao.test(aviso))?.[1] ?? 'O ditado do Claude parou.');

export class Ditado {
  private terminal: IPty | null = null;
  /** Cumprida quando o último terminal aberto terminar de fechar. */
  private fim: Promise<void> = Promise.resolve();
  private servidor: http.Server | null = null;
  private tela = new xterm.Terminal({ cols: COLUNAS, rows: LINHAS, allowProposedApi: true });
  private abertura: Promise<void> | null = null;
  private recebidos: string[] = [];
  private acompanhar: NodeJS.Timeout | null = null;
  private gravando = false;
  private limpeza: Promise<void> = Promise.resolve();
  /** Muda a cada começar e cancelar: quem cancelou antes de o microfone ligar não pode ser ouvido depois. */
  private vez = 0;
  estado: EstadoDitado = { fase: 'desligado', motivo: null };

  constructor(private readonly localizar: () => Executavel, private readonly pasta: string, private readonly avisar: (e: EventoDitado) => void, private readonly fala: () => Fala) {
    // O Windows e o Claude Code perguntam que terminal é este. Sem resposta, a abertura demora 3 s a mais.
    this.tela.onData((resposta) => this.terminal?.write(resposta));
  }

  /** Abre o Claude Code e só fica pronto depois de provar que o gancho responde. */
  iniciar(): Promise<void> {
    if (this.abertura) return this.abertura;
    const abertura = this.abrir().catch((e: unknown) => {
      const motivo = e instanceof Falha ? e.erro.mensagem : tr('O Claude Code não abriu para o ditado.');
      // Se foi desligado enquanto abria, não é uma falha, e outro pode já estar abrindo.
      if (this.abertura === abertura) {
        this.encerrar();
        this.mudar({ fase: 'falhou', motivo });
      }
      throw e instanceof Falha ? e : new Falha('ditado', motivo);
    });
    return (this.abertura = abertura);
  }

  async comecar(): Promise<void> {
    const minha = ++this.vez;
    const continua = () => {
      if (minha !== this.vez) throw new Falha('cancelado');
    };
    await this.iniciar();
    if (this.gravando) throw new Falha('ocupado');
    await this.limpeza;
    await this.limpar(0);
    if (this.campo() !== '') throw new Falha('ditado', tr('O Claude Code não liberou o campo de texto para uma fala nova.'));
    continua();
    this.recebidos = [];
    this.terminal!.write(TECLA.espaco);
    const comecou = await this.ate(() => GRAVANDO.test(this.rodape()) || PROBLEMA.test(this.rodape()), 6000);
    if (!comecou || !GRAVANDO.test(this.rodape())) {
      const aviso = PROBLEMA.exec(this.rodape())?.[0];
      // Sem aviso, o microfone ainda poderia ligar atrasado: fecha tudo.
      if (!aviso) this.desligar();
      continua();
      throw new Falha('ditado', aviso ? explicar(aviso) : tr('O Claude Code não ligou o microfone.'));
    }
    this.gravando = true;
    if (minha !== this.vez) await this.calar();
    continua();
    let anterior = '';
    this.acompanhar = setInterval(() => {
      const texto = this.campo();
      if (texto !== null && texto !== anterior) this.avisar({ tipo: 'texto', texto: (anterior = texto) });
      if (this.gravando && !GRAVANDO.test(this.rodape())) {
        this.gravando = false;
        this.avisar({ tipo: 'parou', motivo: explicar(PROBLEMA.exec(this.rodape())?.[0] ?? '') });
      }
    }, 60);
  }

  /** Para de ouvir e devolve o texto final, que chega pelo gancho. */
  async parar(): Promise<string> {
    if (!this.terminal) throw new Falha('ditado');
    // Se parou sozinho agora há pouco, outro toque ligaria o microfone de novo.
    if (GRAVANDO.test(this.rodape())) this.terminal.write(TECLA.espaco);
    this.gravando = false;
    let parado = Date.now();
    let visto = '';
    for (const fim = Date.now() + 20_000; Date.now() < fim && this.terminal && !this.recebidos.length; await dormir(40)) {
      const texto = this.campo() ?? '';
      if (texto !== visto || GRAVANDO.test(this.rodape()) || TRANSCREVENDO.test(this.rodape())) {
        visto = texto;
        parado = Date.now();
      } else if (Date.now() - parado > 1000) {
        // Fala de uma ou duas palavras, ou que parou sozinha, fica no campo sem ser enviada.
        if (!texto) break;
        this.terminal.write(TECLA.enter);
        parado = Date.now();
      }
    }
    this.pararDeAcompanhar();
    const texto = (this.recebidos.at(-1) ?? visto).replace(/\s+/g, ' ').trim();
    // A tela recebe o texto já; a próxima fala é que espera esta limpeza.
    if (GRAVANDO.test(this.rodape())) this.desligar();
    this.limpeza = this.limpar();
    if (!/[\p{L}\p{N}]/u.test(texto)) throw new Falha('sem_fala');
    return texto;
  }

  async cancelar(): Promise<void> {
    this.vez++;
    this.pararDeAcompanhar();
    if (this.gravando) await this.calar();
  }

  private async calar(): Promise<void> {
    this.gravando = false;
    this.terminal?.write(TECLA.esc);
    // Na dúvida sobre o microfone, fecha o Claude Code: ele abre de novo na próxima fala.
    if (!(await this.ate(() => !GRAVANDO.test(this.rodape()) && !TRANSCREVENDO.test(this.rodape()), 3000))) this.desligar();
    else await this.limpar();
  }

  desligar(): void {
    this.encerrar();
    this.mudar({ fase: 'desligado', motivo: null });
  }

  /** Ao sair do app. O node-pty avisa o fim por outra linha de execução, e sair antes desse aviso derruba o programa. */
  async encerrarAoSair(): Promise<void> {
    this.encerrar();
    await Promise.race([this.fim, dormir(3000)]);
  }

  encerrar(): void {
    this.pararDeAcompanhar();
    this.gravando = false;
    const { terminal } = this;
    this.terminal = null;
    this.abertura = null;
    this.servidor?.close();
    this.servidor?.closeAllConnections();
    this.servidor = null;
    if (terminal) {
      spawnSync(TASKKILL, ['/PID', String(terminal.pid), '/T', '/F'], { windowsHide: true, timeout: 5000 });
      try {
        terminal.kill();
      } catch {
        // Já terminou.
      }
    }
  }

  private async abrir(): Promise<void> {
    this.mudar({ fase: 'iniciando', motivo: null });
    const segredo = randomBytes(24).toString('hex');
    const url = await this.ouvirGancho(segredo);
    fs.mkdirSync(this.pasta, { recursive: true });
    const exe = this.localizar();
    const ajustes = {
      // Também é a língua em que o ditado ouve. Sem ela, o Claude Code só entende inglês.
      language: this.fala(),
      prefersReducedMotion: true,
      voice: { enabled: true, mode: 'tap' },
      // Se o gancho falhar, o envio é bloqueado: nada do que foi dito vira mensagem para o modelo.
      hooks: { UserPromptSubmit: [{ hooks: [{ type: 'http', url, timeout: 10, onFailure: 'block', headers: { Authorization: 'Bearer $WISH_PROMPT_GANCHO' }, allowedEnvVars: ['WISH_PROMPT_GANCHO'] }] }] },
    };
    this.tela.reset();
    // Carregado só aqui: se o módulo nativo falhar, o app continua sem o ditado.
    const { spawn } = await import('node-pty');
    const terminal = spawn(exe.comando, [...exe.antes, '--settings', JSON.stringify(ajustes), '--setting-sources', '', '--strict-mcp-config', '--tools', '', '--model', MODELO], {
      cols: COLUNAS,
      rows: LINHAS,
      cwd: this.pasta,
      // TERM fixo: aberto pelo ícone do Windows, o app não tem a variável, e o Claude Code desenha a tela com outros sinais.
      // A segunda impede o Claude Code de gravar no disco o que foi ditado.
      env: { ...limparAmbiente(process.env), TERM: 'xterm-256color', CLAUDE_CODE_SKIP_PROMPT_HISTORY: '1', WISH_PROMPT_GANCHO: segredo },
      // Sem isto, encerrar o terminal abriria uma segunda cópia do app.
      useConptyDll: true,
    });
    this.terminal = terminal;
    this.fim = new Promise((terminou) => terminal.onExit(() => terminou()));
    // Escrever em um terminal que acabou de fechar gera um erro sem dono, que derrubaria o app.
    const { _agent, on } = terminal as unknown as { _agent?: { inSocket?: NodeJS.EventEmitter }; on(nome: string, f: () => void): void };
    _agent?.inSocket?.on('error', () => undefined);
    // O node-pty só deixa de lançar o erro com dois ouvintes ou mais.
    for (let i = 0; i < 2; i++) on.call(terminal, 'error', () => undefined);
    terminal.onData((d) => this.tela.write(d));
    terminal.onExit(() => {
      if (this.terminal !== terminal) return;
      const ouvia = this.gravando;
      this.encerrar();
      this.mudar({ fase: 'falhou', motivo: tr('O Claude Code do ditado fechou.') });
      if (ouvia) this.avisar({ tipo: 'parou', motivo: tr('O Claude Code do ditado fechou.') });
    });

    const confianca = /Trust this folder/i;
    const trocou = () => this.terminal !== terminal;
    const continua = () => {
      if (trocou()) throw new Falha('cancelado');
    };
    await this.ate(() => trocou() || this.campo() !== null || confianca.test(this.texto()), 20_000);
    continua();
    if (confianca.test(this.texto())) await this.confiar();
    const abriu = await this.ate(() => trocou() || this.campo() !== null, 10_000);
    continua();
    if (!abriu) {
      throw new Falha('ditado', tr('O Claude Code pediu algo ao abrir. Abra-o uma vez no terminal, responda e tente de novo.'));
    }
    const provado = await this.provarGancho();
    continua();
    if (!provado) throw new Falha('ditado', tr('O gancho que entrega o texto ao app não respondeu.'));
    this.mudar({ fase: 'pronto', motivo: null });
  }

  /** A pasta é do app e a pessoa autorizou ao escolher o ditado do Claude. */
  private async confiar(): Promise<void> {
    const escolhida = () => this.linhas().some((l) => /[❯>]\s*Yes, I trust/i.test(l));
    // A pergunta aparece antes de o Claude Code aceitar teclas, e o que chega cedo se perde: repete até ver o efeito.
    for (const fim = Date.now() + 10_000; Date.now() < fim && this.terminal; ) {
      this.terminal.write(escolhida() ? TECLA.enter : TECLA.baixo);
      const antes = escolhida();
      if (await this.ate(() => (antes ? !/Trust this folder/i.test(this.texto()) : escolhida()), 600)) {
        if (antes) return;
        await dormir(150);
      }
    }
    throw new Falha('ditado', tr('O Claude Code pediu para confiar na pasta do ditado, e o app não conseguiu responder.'));
  }

  /** Manda um código aleatório: o gancho só vale se devolver exatamente o mesmo. */
  private async provarGancho(): Promise<boolean> {
    const { terminal } = this;
    for (let vez = 0; vez < 3 && this.terminal === terminal; vez++) {
      const codigo = `teste-${randomBytes(4).toString('hex')}`;
      await this.limpar(0);
      this.terminal?.write(codigo);
      if (!(await this.ate(() => this.campo() === codigo, 2000))) continue;
      this.terminal?.write(TECLA.enter);
      const respondeu = await this.ate(() => this.recebidos.includes(codigo), 5000);
      if (respondeu) await this.limpar();
      return respondeu;
    }
    return false;
  }

  private ouvirGancho(segredo: string): Promise<string> {
    const esperado = Buffer.from(`Bearer ${segredo}`);
    const servidor = http.createServer((pedido, resposta) => {
      const recebido = Buffer.from(pedido.headers.authorization ?? '');
      if (pedido.method !== 'POST' || recebido.length !== esperado.length || !timingSafeEqual(recebido, esperado)) return void resposta.writeHead(403).end();
      let corpo = '';
      pedido.setEncoding('utf8').on('data', (parte: string) => {
        corpo += parte;
        if (corpo.length > 1_000_000) pedido.destroy();
      });
      pedido.on('end', () => {
        try {
          const { prompt } = JSON.parse(corpo) as { prompt?: unknown };
          if (typeof prompt === 'string') this.recebidos.push(prompt);
        } catch {
          // A resposta abaixo bloqueia o envio de qualquer jeito.
        }
        resposta.writeHead(200, { 'Content-Type': 'application/json' });
        resposta.end(JSON.stringify({ decision: 'block', reason: 'Entregue ao Wish Prompt.', hookSpecificOutput: { hookEventName: 'UserPromptSubmit', suppressOriginalPrompt: true } }));
      });
    });
    this.servidor = servidor;
    return new Promise((resolve, reject) => {
      servidor.once('error', reject);
      servidor.listen(0, '127.0.0.1', () => resolve(`http://127.0.0.1:${(servidor.address() as AddressInfo).port}/gancho`));
    });
  }

  private linhas(): string[] {
    const { active } = this.tela.buffer;
    return Array.from({ length: LINHAS }, (_, i) => active.getLine(active.baseY + i)?.translateToString(true) ?? '');
  }

  private texto = () => this.linhas().join('\n');

  /** O campo fica entre as duas últimas linhas de traços. */
  private partes(): { campo: string[]; rodape: string[] } | null {
    const linhas = this.linhas();
    const traco = (l: string) => /^─{20,}/.test(l);
    const fim = linhas.findLastIndex(traco);
    const inicio = linhas.slice(0, Math.max(0, fim)).findLastIndex(traco);
    return inicio < 0 || !/^\s*[❯>]/.test(linhas[inicio + 1] ?? '') ? null : { campo: linhas.slice(inicio + 1, fim), rodape: linhas.slice(fim + 1) };
  }

  /** Null enquanto o campo não está na tela. */
  private campo(): string | null {
    const partes = this.partes();
    if (!partes) return null;
    // O cursor pode virar uma barra com o volume do microfone, e o campo vazio traz um exemplo.
    const texto = partes.campo.join(' ').replace(/^\s*[❯>]/, '').replace(/[▁-█▉-▏]/g, '').replace(/\s+/g, ' ').trim();
    return /^Try "/.test(texto) ? '' : texto;
  }

  private rodape = () => this.partes()?.rodape.join(' · ') ?? '';

  /** O texto que o gancho bloqueia volta ao campo um instante depois: só vale vazio se continuar vazio. */
  private async limpar(estavel = 700): Promise<void> {
    let vazio = Date.now();
    for (const fim = Date.now() + 5000; this.terminal && Date.now() < fim; ) {
      if (this.campo()) {
        // Cada toque apaga uma linha da tela.
        this.terminal.write(TECLA.limpar.repeat(this.partes()?.campo.length ?? 1));
        await this.ate(() => !this.campo(), 150);
        vazio = Date.now();
      } else if (Date.now() - vazio >= estavel) return;
      else await dormir(20);
    }
  }

  private pararDeAcompanhar(): void {
    if (this.acompanhar) clearInterval(this.acompanhar);
    this.acompanhar = null;
  }

  private async ate(condicao: () => boolean, ms: number): Promise<boolean> {
    for (const fim = Date.now() + ms; Date.now() < fim; await dormir(20)) if (condicao()) return true;
    return condicao();
  }

  private mudar(estado: EstadoDitado): void {
    this.estado = estado;
    this.avisar({ tipo: 'estado', estado });
  }
}
