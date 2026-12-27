// Ditado do ChatGPT: a tela manda o áudio direto para a OpenAI por WebRTC, e o Codex oficial abre a chamada com o login dele.
// O canal é de conversa, não de ditado. Por isso o app descarta a resposta do modelo e interrompe toda tarefa que ele tenta abrir.
import { spawn, spawnSync, type ChildProcessWithoutNullStreams } from 'node:child_process';
import fs from 'node:fs';
import { createInterface } from 'node:readline';
import { setTimeout as dormir } from 'node:timers/promises';
import { tr } from '../shared/lingua';
import type { EstadoDitado, EventoDitado } from '../shared/tipos';
import type { Executavel } from './claude';
import { ambienteCodex, classificarCodex, DESLIGADOS, LOGIN_CODEX, SEM_RASTRO, verificarCodex } from './codex';
import { Falha } from './erros';
import { TASKKILL } from './processo';

const MAX_MINUTOS = 10;
/** O texto chega até 2 s depois da fala. */
const SILENCIO = { depoisDoFim: 700, comTexto: 1800, semTexto: 3000, teto: 8000 };
/** Não existe. Se uma interrupção falhar, a tarefa é recusada em vez de rodar. */
const SEM_MODELO = 'wish-prompt-sem-modelo';
const INSTRUCAO = 'You are a silent dictation microphone. Never speak, never answer, never delegate, never call tools. Only listen.';

export const argumentosDitado = (): string[] => ['app-server', ...DESLIGADOS.flatMap((f) => ['--disable', f]), ...LOGIN_CODEX, ...SEM_RASTRO];

interface Mensagem {
  id?: number;
  method?: string;
  result?: Record<string, unknown>;
  error?: { message?: string };
  params?: { threadId?: string; role?: string; delta?: string; message?: string; sdp?: string; turn?: { id: string }; item?: { type?: string } };
}
interface Chamada {
  conversa: string;
  texto: string;
  /** Quando chegou a última palavra. */
  mudouEm: number;
  /** Quando o serviço deu a última fala por encerrada. */
  fechouEm: number;
  resposta: PromiseWithResolvers<string>;
  /** O serviço aceitou. Antes disso, uma falha é a resposta de quem pediu, e não um aviso de que parou. */
  atendida: boolean;
  relogio: NodeJS.Timeout;
}

const falha = (mensagem?: string) => new Falha('ditado', mensagem, 'chatgpt');
const arrumar = (texto: string) => texto.replace(/\s+/g, ' ').replace(/ ([,.;:!?])/g, '$1').trim();

export class DitadoChatgpt {
  private processo: ChildProcessWithoutNullStreams | null = null;
  private abertura: Promise<void> | null = null;
  private readonly espera = new Map<number, PromiseWithResolvers<Record<string, unknown>>>();
  private numero = 0;
  private chamada: Chamada | null = null;
  /** Muda a cada começar e cancelar: quem cancelou antes de a chamada abrir não pode ser ouvido depois. */
  private vez = 0;
  /** Muda a cada encerrar. */
  private sessao = 0;
  estado: EstadoDitado = { fase: 'desligado', motivo: null };

  constructor(private readonly localizar: () => Executavel, private readonly pasta: string, private readonly avisar: (e: EventoDitado) => void) {}

  /** Deixa o Codex aberto, sem ligar o microfone nem gastar o plano. */
  iniciar(): Promise<void> {
    if (this.abertura) return this.abertura;
    const abertura = this.abrir().catch((e: unknown) => {
      const erro = e instanceof Falha ? e : falha(tr('O Codex não abriu para o ditado.'));
      // Se foi desligado enquanto abria, não é uma falha.
      if (this.abertura === abertura) {
        this.encerrar();
        this.mudar({ fase: 'falhou', motivo: erro.erro.mensagem });
      }
      throw erro;
    });
    return (this.abertura = abertura);
  }

  /** Recebe a oferta de chamada feita pela tela e devolve a resposta da OpenAI. */
  async comecar(oferta: string): Promise<string> {
    const minha = ++this.vez;
    await this.iniciar();
    if (minha !== this.vez) throw new Falha('cancelado');
    if (this.chamada) throw new Falha('ocupado');
    const { thread } = (await this.pedir('thread/start', { cwd: this.pasta, ephemeral: true, model: SEM_MODELO, approvalPolicy: 'never', sandbox: 'read-only' })) as { thread: { id: string } };
    if (minha !== this.vez) throw new Falha('cancelado');
    const resposta = Promise.withResolvers<string>();
    resposta.promise.catch(() => undefined);
    const relogio = setTimeout(() => this.avisar({ tipo: 'parou', motivo: tr('A fala chegou ao limite de 10 minutos.') }), MAX_MINUTOS * 60_000);
    const chamada: Chamada = { conversa: thread.id, texto: '', mudouEm: 0, fechouEm: 0, resposta, atendida: false, relogio };
    this.chamada = chamada;
    try {
      await this.pedir('thread/realtime/start', {
        threadId: thread.id, version: 'v3', transport: { type: 'webrtc', sdp: oferta }, outputModality: 'audio', prompt: INSTRUCAO,
        includeStartupContext: false, clientManagedHandoffs: true,
      });
      return await Promise.race([resposta.promise, dormir(15_000, undefined, { ref: false }).then(() => Promise.reject(new Falha('rede', undefined, 'chatgpt')))]);
    } catch (e) {
      if (this.chamada === chamada) this.desligarChamada();
      throw minha !== this.vez ? new Falha('cancelado') : e;
    }
  }

  /** Chamado depois que a tela cortou o microfone. Espera as últimas palavras e devolve o texto. */
  async parar(): Promise<string> {
    const { chamada } = this;
    if (!chamada) throw falha();
    const inicio = Date.now();
    while (this.chamada === chamada) {
      const agora = Date.now();
      const quieto = agora - Math.max(inicio, chamada.mudouEm);
      const fechou = chamada.fechouEm > Math.max(inicio, chamada.mudouEm);
      if ((fechou && quieto > SILENCIO.depoisDoFim) || quieto > (chamada.texto ? SILENCIO.comTexto : SILENCIO.semTexto) || agora - inicio > SILENCIO.teto) break;
      await dormir(40);
    }
    if (this.chamada === chamada) this.desligarChamada();
    const texto = arrumar(chamada.texto);
    if (!/[\p{L}\p{N}]/u.test(texto)) throw new Falha('sem_fala');
    return texto;
  }

  cancelar(): void {
    this.vez++;
    this.desligarChamada();
  }

  desligar(): void {
    this.encerrar();
    this.mudar({ fase: 'desligado', motivo: null });
  }

  /** Síncrono: também é usado ao fechar o app. */
  encerrar(): void {
    this.vez++;
    this.sessao++;
    const { processo, chamada } = this;
    this.processo = null;
    this.abertura = null;
    this.chamada = null;
    if (chamada) {
      clearTimeout(chamada.relogio);
      chamada.resposta.reject(falha());
    }
    for (const p of this.espera.values()) p.reject(falha());
    this.espera.clear();
    if (processo?.pid && processo.exitCode === null) spawnSync(TASKKILL, ['/PID', String(processo.pid), '/T', '/F'], { windowsHide: true, timeout: 5000 });
  }

  private async abrir(): Promise<void> {
    this.mudar({ fase: 'iniciando', motivo: null });
    const { sessao } = this;
    const exe = this.localizar();
    await verificarCodex(exe);
    if (sessao !== this.sessao) throw new Falha('cancelado');
    // Uma pasta vazia: o Codex do ditado não tem o que ler.
    fs.mkdirSync(this.pasta, { recursive: true });
    const processo = spawn(exe.comando, [...exe.antes, ...argumentosDitado()], { cwd: this.pasta, env: ambienteCodex(process.env, exe.casa!), shell: false, windowsHide: true });
    this.processo = processo;
    const caiu = () => {
      if (this.processo !== processo) return;
      const ouvia = !!this.chamada?.atendida;
      this.encerrar();
      const motivo = tr('O Codex do ditado fechou.');
      this.mudar({ fase: 'falhou', motivo });
      if (ouvia) this.avisar({ tipo: 'parou', motivo });
    };
    processo.on('error', caiu);
    processo.on('exit', caiu);
    processo.stdin.on('error', () => undefined);
    // Nada da saída de erro é guardado: pode conter trechos da fala.
    processo.stderr.resume();
    createInterface({ input: processo.stdout }).on('line', (linha) => {
      try {
        this.receber(JSON.parse(linha) as Mensagem);
      } catch {
        // Linha que não é do protocolo.
      }
    });
    await this.pedir('initialize', { clientInfo: { name: 'wish_prompt', title: 'Wish Prompt', version: '1' }, capabilities: { experimentalApi: true } });
    this.enviar({ method: 'initialized' });
    this.mudar({ fase: 'pronto', motivo: null });
  }

  private receber({ id, method, result, error, params = {} }: Mensagem): void {
    if (!method) {
      const espera = this.espera.get(id ?? -1);
      this.espera.delete(id ?? -1);
      return error ? espera?.reject(classificarCodex(error.message ?? '')) : espera?.resolve(result ?? {});
    }
    // O Codex pede algo ao app, como aprovar um comando. Aqui nada é aprovado.
    if (id !== undefined) return this.enviar({ id, error: { code: -32601, message: 'not supported' } });
    if (method === 'turn/started') return this.interromper(params.threadId ?? '', params.turn?.id ?? '');
    if (method === 'item/started' && !['userMessage', 'agentMessage', 'reasoning'].includes(params.item?.type ?? '')) return this.barrar();
    const { chamada } = this;
    if (!chamada || params.threadId !== chamada.conversa) return;
    if (method === 'thread/realtime/sdp') {
      chamada.atendida = true;
      chamada.resposta.resolve(params.sdp ?? '');
    } else if (method === 'thread/realtime/transcript/delta' && params.role === 'user') {
      chamada.texto += params.delta ?? '';
      chamada.mudouEm = Date.now();
      this.avisar({ tipo: 'texto', texto: arrumar(chamada.texto) });
    } else if (method === 'thread/realtime/transcript/done' && params.role === 'user') chamada.fechouEm = Date.now();
    else if (method === 'thread/realtime/error' || method === 'thread/realtime/closed') {
      const erro = classificarCodex(params.message ?? 'disconnected');
      if (chamada.atendida) this.avisar({ tipo: 'parou', motivo: erro.erro.mensagem });
      else chamada.resposta.reject(erro);
    }
  }

  /** O modelo trata a pausa como fim do pedido e abre uma tarefa. Ela nunca pode rodar. */
  private interromper(threadId: string, turnId: string): void {
    this.pedir('turn/interrupt', { threadId, turnId }).catch(() => this.barrar());
  }

  private barrar(): void {
    if (!this.processo) return;
    const ouvia = !!this.chamada?.atendida;
    this.encerrar();
    const motivo = tr('O Codex tentou agir durante o ditado, e foi encerrado.');
    this.mudar({ fase: 'falhou', motivo });
    if (ouvia) this.avisar({ tipo: 'parou', motivo });
  }

  private desligarChamada(): void {
    const { chamada } = this;
    if (!chamada) return;
    this.chamada = null;
    clearTimeout(chamada.relogio);
    chamada.resposta.reject(new Falha('cancelado'));
    this.pedir('thread/realtime/stop', { threadId: chamada.conversa }).catch(() => undefined);
  }

  private pedir(method: string, params: object): Promise<Record<string, unknown>> {
    const espera = Promise.withResolvers<Record<string, unknown>>();
    const id = ++this.numero;
    this.espera.set(id, espera);
    this.enviar({ id, method, params });
    const relogio = setTimeout(() => {
      this.espera.delete(id);
      espera.reject(falha(tr('O Codex não respondeu ao ditado.')));
    }, 15_000);
    return espera.promise.finally(() => clearTimeout(relogio));
  }

  private enviar(mensagem: object): void {
    this.processo?.stdin.write(`${JSON.stringify(mensagem)}\n`);
  }

  private mudar(estado: EstadoDitado): void {
    this.estado = estado;
    this.avisar({ tipo: 'estado', estado });
  }
}
