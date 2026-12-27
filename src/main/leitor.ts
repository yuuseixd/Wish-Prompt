import { randomBytes, timingSafeEqual } from 'node:crypto';
import { once } from 'node:events';
import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { ALTERACAO } from './config';
import { ehSensivel } from './sensiveis';

/** Nem listados, nem lidos: contexto do app e dados do Git, que podem ter senha no endereço do repositório. */
const PASTAS_NEGADAS = ['.wish-prompt', '.tradutor', '.git'];
const IMAGENS: Record<string, string> = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif' };
const MAX_ARQUIVO = 2_000_000;
const MAX_IMAGEM = 5_000_000;
const MAX_RESPOSTA = 30_000;
const MAX_ITENS = 400;
const MAX_ACHADOS = 100;
const MAX_CORPO = 1_000_000;
const SEGUNDOS_DE_BUSCA = 10;

type Conteudo = { type: 'text'; text: string } | { type: 'image'; data: string; mimeType: string };
type Argumentos = Record<string, unknown>;

/** Lê, lista e procura só dentro da pasta. Não escreve nada. */
export class Arquivos {
  private readonly raiz: string;

  constructor(pasta: string) {
    this.raiz = fs.realpathSync.native(pasta);
  }

  /** Confere o caminho pedido e o caminho real, para um atalho ou nome curto do Windows não escapar. */
  private alvo(caminho: string): string {
    const pedido = path.resolve(this.raiz, caminho);
    this.conferir(pedido);
    let real: string;
    try {
      real = fs.realpathSync.native(pedido);
    } catch {
      throw new Error('Não existe.');
    }
    this.conferir(real);
    return real;
  }

  private conferir(completo: string): void {
    const relativo = path.relative(this.raiz, completo);
    if (relativo === '..' || relativo.startsWith(`..${path.sep}`) || path.isAbsolute(relativo)) throw new Error('NEGADO: fora da pasta do projeto.');
    // Dois-pontos abre fluxo alternativo do NTFS, e o Windows ignora ponto e espaço no fim do nome.
    if (relativo.includes(':')) throw new Error('NEGADO: caminho inválido.');
    if (relativo.split(path.sep).some((parte) => this.negado(parte))) throw new Error('NEGADO: arquivo protegido.');
  }

  private negado(nome: string): boolean {
    const limpo = nome.replace(/[. ]+$/, '');
    return ehSensivel(nome) || ehSensivel(limpo) || PASTAS_NEGADAS.includes(limpo.toLowerCase());
  }

  private filhos(pasta: string): fs.Dirent[] {
    return fs.readdirSync(pasta, { withFileTypes: true }).filter((f) => !this.negado(f.name));
  }

  private relativo = (completo: string) => path.relative(this.raiz, completo).replaceAll('\\', '/');

  ler({ caminho, linha = 1 }: Argumentos): Conteudo {
    const arquivo = this.alvo(texto(caminho));
    const info = fs.statSync(arquivo);
    if (!info.isFile()) throw new Error('É uma pasta. Use listar.');
    const mimeType = IMAGENS[path.extname(arquivo).toLowerCase()];
    if (info.size > (mimeType ? MAX_IMAGEM : MAX_ARQUIVO)) throw new Error('Arquivo grande demais.');
    const dados = fs.readFileSync(arquivo);
    if (mimeType) return { type: 'image', data: dados.toString('base64'), mimeType };
    if (dados.subarray(0, 8000).includes(0)) throw new Error('Arquivo binário.');
    const linhas = dados.toString('utf8').split('\n');
    const inicio = Math.max(1, Number.isInteger(linha) ? (linha as number) : 1);
    let saida = '';
    for (let n = inicio; n <= linhas.length; n++) {
      if (saida && saida.length + linhas[n - 1]!.length > MAX_RESPOSTA) return { type: 'text', text: `${saida}[continua: peça a partir da linha ${n} de ${linhas.length}]` };
      saida += `${linhas[n - 1]!.slice(0, MAX_RESPOSTA)}\n`;
    }
    return { type: 'text', text: saida };
  }

  listar({ caminho = '.', niveis = 1 }: Argumentos): Conteudo {
    const limite = Math.min(4, Math.max(1, Number(niveis) || 1));
    const itens: string[] = [];
    const entrar = (pasta: string, nivel: number) => {
      for (const f of this.filhos(pasta)) {
        if (itens.length >= MAX_ITENS) return;
        const completo = path.join(pasta, f.name);
        itens.push(this.relativo(completo) + (f.isDirectory() ? '/' : ''));
        // Atalho de pasta não conta como pasta aqui, então a busca não sai do projeto.
        if (f.isDirectory() && nivel < limite && !ALTERACAO.pastasIgnoradas.includes(f.name)) entrar(completo, nivel + 1);
      }
    };
    entrar(this.alvo(texto(caminho)), 1);
    if (itens.length >= MAX_ITENS) itens.push('[lista cortada: peça uma pasta mais específica]');
    return { type: 'text', text: itens.join('\n') || '[pasta vazia]' };
  }

  procurar({ texto: procurado, caminho = '.' }: Argumentos): Conteudo {
    const alvo = texto(procurado).toLowerCase();
    if (!alvo.trim()) throw new Error('Diga o que procurar.');
    const fim = Date.now() + SEGUNDOS_DE_BUSCA * 1000;
    const achados: string[] = [];
    let cortada = false;
    const entrar = (pasta: string) => {
      for (const f of this.filhos(pasta)) {
        if (achados.length >= MAX_ACHADOS || Date.now() > fim) {
          cortada = true;
          return;
        }
        const completo = path.join(pasta, f.name);
        if (f.isDirectory()) {
          if (!ALTERACAO.pastasIgnoradas.includes(f.name)) entrar(completo);
          continue;
        }
        if (!f.isFile()) continue;
        if (f.name.toLowerCase().includes(alvo)) achados.push(this.relativo(completo));
        try {
          if (fs.statSync(completo).size > MAX_ARQUIVO) continue;
          const dados = fs.readFileSync(completo);
          if (dados.subarray(0, 8000).includes(0)) continue;
          dados.toString('utf8').split('\n').forEach((l, n) => {
            if (achados.length < MAX_ACHADOS && l.toLowerCase().includes(alvo)) achados.push(`${this.relativo(completo)}:${n + 1}: ${l.trim().slice(0, 200)}`);
          });
        } catch {
          // Arquivo aberto por outro programa ou sem permissão.
        }
      }
    };
    entrar(this.alvo(texto(caminho)));
    if (cortada) achados.push('[busca cortada: use um texto ou uma pasta mais específica]');
    return { type: 'text', text: achados.join('\n') || '[nada encontrado]' };
  }
}

function texto(v: unknown): string {
  if (typeof v !== 'string' || v.includes('\0')) throw new Error('Argumento inválido.');
  return v;
}

const campo = (type: string, description: string) => ({ type, description });
const FERRAMENTAS = {
  ler: { description: 'Lê um arquivo do projeto. Caminho relativo à pasta do projeto.', properties: { caminho: campo('string', 'Ex.: src/main.ts'), linha: campo('integer', 'Primeira linha, a partir de 1') }, required: ['caminho'] },
  listar: { description: 'Lista arquivos e pastas do projeto.', properties: { caminho: campo('string', 'Pasta. Vazio: a raiz do projeto'), niveis: campo('integer', 'De 1 a 4 níveis de pasta') }, required: [] },
  procurar: { description: 'Procura um texto nos nomes e no conteúdo dos arquivos do projeto, sem diferenciar maiúsculas.', properties: { texto: campo('string', 'Texto exato'), caminho: campo('string', 'Pasta onde procurar') }, required: ['texto'] },
} as const;
export type Ferramenta = keyof typeof FERRAMENTAS;

interface Mensagem { id?: string | number; method?: string; params?: { protocolVersion?: string; name?: string; arguments?: Argumentos } }

function responder(arquivos: Arquivos, liberadas: Ferramenta[], m: Mensagem): object {
  switch (m.method) {
    case 'initialize':
      return { result: { protocolVersion: m.params?.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: 'leitor', version: '1' } } };
    case 'ping':
      return { result: {} };
    case 'tools/list':
      return {
        result: {
          tools: liberadas.map((name) => ({
            name, description: FERRAMENTAS[name].description,
            inputSchema: { type: 'object', properties: FERRAMENTAS[name].properties, required: FERRAMENTAS[name].required, additionalProperties: false },
            annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
          })),
        },
      };
    case 'tools/call': {
      const nome = liberadas.find((f) => f === m.params?.name);
      if (!nome) return { error: { code: -32602, message: 'ferramenta desconhecida' } };
      try {
        return { result: { content: [arquivos[nome](m.params?.arguments ?? {})] } };
      } catch (e) {
        // Erro do Windows traria o caminho completo, com o nome do usuário.
        const codigo = (e as NodeJS.ErrnoException).code;
        return { result: { isError: true, content: [{ type: 'text', text: codigo ? `Não foi possível abrir (${codigo}).` : (e as Error).message }] } };
      }
    }
    default:
      return { error: { code: -32601, message: 'método desconhecido' } };
  }
}

export interface Leitor {
  url: string;
  chave: string;
  fechar(): void;
}

/** Servidor MCP só deste computador, com chave sorteada, que vive durante uma chamada ao Codex. */
export async function abrirLeitor(pasta: string, liberadas: Ferramenta[]): Promise<Leitor> {
  const arquivos = new Arquivos(pasta);
  const chave = randomBytes(32).toString('hex');
  const esperada = Buffer.from(`Bearer ${chave}`);
  const servidor = http.createServer((pedido, resposta) => {
    const fim = (status: number, corpo?: object) => {
      resposta.writeHead(status, corpo && { 'content-type': 'application/json' });
      resposta.end(corpo && JSON.stringify(corpo));
    };
    const recebida = Buffer.from(pedido.headers.authorization ?? '');
    // Página da web manda Origin; o Codex não.
    if (pedido.headers.origin || recebida.length !== esperada.length || !timingSafeEqual(recebida, esperada)) return fim(401);
    if (pedido.method !== 'POST') return fim(405);
    const partes: Buffer[] = [];
    let tamanho = 0;
    pedido.on('data', (parte: Buffer) => {
      tamanho += parte.length;
      if (tamanho > MAX_CORPO) pedido.destroy();
      else partes.push(parte);
    });
    pedido.on('end', () => {
      let m: Mensagem;
      try {
        m = JSON.parse(Buffer.concat(partes).toString('utf8')) as Mensagem;
      } catch {
        return fim(400);
      }
      if (!m || typeof m !== 'object' || m.id === undefined) return fim(202);
      fim(200, { jsonrpc: '2.0', id: m.id, ...responder(arquivos, liberadas, m) });
    });
  });
  servidor.listen(0, '127.0.0.1');
  await once(servidor, 'listening');
  return {
    url: `http://127.0.0.1:${(servidor.address() as AddressInfo).port}/mcp`,
    chave,
    fechar() {
      servidor.close();
      servidor.closeAllConnections();
    },
  };
}
