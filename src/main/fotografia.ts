import { execFile, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { tr } from '../shared/lingua';
import type { EstadoAnalise, Mudanca } from '../shared/tipos';
import { ehSensivel } from './sensiveis';
import { ALTERACAO } from './config';
import { ehManifesto, lerManifesto, versaoPrincipal, type Manifesto } from './manifestos';

/** Tamanho, data e hash do conteúdo. Sem hash em arquivo grande ou sensível. */
type Arquivo = [tamanho: number, data: number, hash?: string];

/** Como o projeto estava quando a análise começou. */
export interface Fotografia {
  versao: 1;
  comGit: boolean;
  arquivos: Record<string, Arquivo>;
  /** Pastas dos primeiros níveis, inclusive vazias. */
  pastas: string[];
  manifestos: Record<string, Manifesto>;
}

const LOTE = 48;
const MAX_LEITURA = 512 * 1024;

const nomeDe = (caminho: string) => caminho.slice(caminho.lastIndexOf('/') + 1);
const paiDe = (caminho: string) => caminho.slice(0, Math.max(0, caminho.lastIndexOf('/')));
const pastaIgnorada = (nome: string) => ALTERACAO.pastasIgnoradas.includes(nome.toLowerCase());
const ignorado = (caminho: string) => {
  const partes = caminho.split('/');
  const nome = partes.pop()!;
  return partes.some(pastaIgnorada) || ALTERACAO.arquivosIgnorados.some((p) => p.test(nome));
};
const ehConfiguracao = (caminho: string) => ALTERACAO.configuracaoDeBuild.some((p) => p.test(nomeDe(caminho)));

async function emLotes<T, R>(itens: T[], tarefa: (item: T) => Promise<R>): Promise<R[]> {
  const saida: R[] = [];
  for (let i = 0; i < itens.length; i += LOTE) saida.push(...(await Promise.all(itens.slice(i, i + LOTE).map(tarefa))));
  return saida;
}

// O fsmonitor é desligado porque o .git/config do projeto poderia rodar um programa por ele.
const argumentosGit = (pasta: string, args: string[]) => ['-c', 'core.fsmonitor=false', '-C', pasta, ...args];
// Fora da pasta do projeto: o Windows procura o git.exe primeiro no diretório atual.
const opcoesGit = () => ({ cwd: path.dirname(process.execPath), env: { ...process.env, GIT_OPTIONAL_LOCKS: '0' }, windowsHide: true, timeout: 20_000 });

function listarComGit(pasta: string): Promise<string[] | null> {
  return new Promise((resolve) => {
    execFile('git', argumentosGit(pasta, ['ls-files', '-co', '--exclude-standard', '-z']), { ...opcoesGit(), maxBuffer: 128 * 1024 * 1024 }, (erro, saida) =>
      resolve(erro ? null : saida.split('\0').filter(Boolean)),
    );
  });
}

function ignoradosPeloGit(pasta: string, caminhos: string[]): Promise<Set<string>> {
  return new Promise((resolve) => {
    const p = spawn('git', argumentosGit(pasta, ['check-ignore', '--stdin', '-z']), { ...opcoesGit(), stdio: ['pipe', 'pipe', 'ignore'] });
    let saida = '';
    p.stdout.setEncoding('utf8').on('data', (d: string) => { saida += d; });
    p.on('error', () => resolve(new Set()));
    p.on('close', () => resolve(new Set(saida.split('\0').filter(Boolean))));
    p.stdin.on('error', () => {});
    p.stdin.end(caminhos.join('\0'));
  });
}

async function percorrer(pasta: string): Promise<string[]> {
  const itens = await fs.readdir(pasta, { withFileTypes: true }).catch(() => []);
  const partes = await Promise.all(
    itens.map(async (i) => {
      if (i.isFile()) return [i.name];
      if (!i.isDirectory() || pastaIgnorada(i.name)) return [];
      return (await percorrer(path.join(pasta, i.name))).map((f) => `${i.name}/${f}`);
    }),
  );
  return partes.flat();
}

async function listar(pasta: string, nivel = 0): Promise<{ arquivos: string[]; comGit: boolean }> {
  const doGit = await listarComGit(pasta);
  if (!doGit?.length) return { arquivos: await percorrer(pasta), comGit: false };
  // Repositório dentro do projeto: o Git devolve só a pasta dele.
  const arquivos = await emLotes([...new Set(doGit)].filter((f) => !ignorado(f)), async (f) => {
    if (nivel >= 3 || !(await fs.lstat(path.join(pasta, f)).catch(() => null))?.isDirectory()) return [f];
    const raiz = f.replace(/\/$/, '');
    return (await listar(path.join(pasta, raiz), nivel + 1)).arquivos.map((x) => `${raiz}/${x}`);
  });
  return { arquivos: arquivos.flat(), comGit: true };
}

async function listarPastas(pasta: string, prefixo = '', nivel = 1): Promise<string[]> {
  const itens = await fs.readdir(path.join(pasta, prefixo), { withFileTypes: true }).catch(() => []);
  const daqui = itens.filter((i) => i.isDirectory() && !pastaIgnorada(i.name)).map((i) => `${prefixo}${i.name}`);
  if (nivel >= ALTERACAO.niveisDePasta) return daqui;
  return [...daqui, ...(await Promise.all(daqui.map((p) => listarPastas(pasta, `${p}/`, nivel + 1)))).flat()];
}

/** Todas as pastas que contêm os arquivos dados. */
function pastasDe(arquivos: Iterable<string>): Set<string> {
  const pastas = new Set<string>();
  for (const f of arquivos) for (let p = paiDe(f); p && !pastas.has(p); p = paiDe(p)) pastas.add(p);
  return pastas;
}

async function lerArquivo(pasta: string, caminho: string, anterior?: Arquivo): Promise<Arquivo | null> {
  const completo = path.join(pasta, caminho);
  const info = await fs.lstat(completo).catch(() => null);
  if (!info || info.isDirectory()) return null;
  const data = Math.floor(info.mtimeMs);
  if (anterior && anterior[0] === info.size && anterior[1] === data) return anterior;
  if (!info.isFile() || info.size > MAX_LEITURA || ehSensivel(nomeDe(caminho))) return [info.size, data];
  const conteudo = await fs.readFile(completo, 'latin1').catch(() => null);
  if (conteudo === null) return [info.size, data];
  // Trocar só o fim de linha não é edição.
  return [info.size, data, createHash('sha256').update(conteudo.replaceAll('\r\n', '\n'), 'latin1').digest('hex').slice(0, 16)];
}

/** Lê o projeto sem travar a tela. Com a anterior, só relê o que mudou de tamanho ou data. */
export async function fotografar(pasta: string, anterior?: Fotografia): Promise<Fotografia> {
  // Pasta inacessível é erro, e não um projeto vazio.
  await fs.readdir(pasta);
  const [{ arquivos: caminhos, comGit }, todas] = await Promise.all([listar(pasta), listarPastas(pasta)]);
  const lidos = await emLotes(caminhos.filter((c) => !ignorado(c)).sort(), async (c) => [c, await lerArquivo(pasta, c, anterior?.arquivos[c])] as const);
  const arquivos = Object.fromEntries(lidos.filter((l): l is readonly [string, Arquivo] => l[1] !== null));
  const comArquivos = pastasDe(Object.keys(arquivos));
  const semArquivos = todas.filter((p) => !comArquivos.has(p));
  const fora = comGit && semArquivos.length ? await ignoradosPeloGit(pasta, semArquivos) : new Set<string>();
  const manifestos = await emLotes(Object.keys(arquivos).filter((c) => ehManifesto(nomeDe(c))), async (c) => {
    const texto = await fs.readFile(path.join(pasta, c), 'utf8').catch(() => null);
    return [c, texto === null ? null : lerManifesto(nomeDe(c), texto)] as const;
  });
  return {
    versao: 1,
    comGit,
    arquivos,
    pastas: todas.filter((p) => !fora.has(p) && !fora.has(paiDe(p))).sort(),
    manifestos: Object.fromEntries(manifestos.filter((m): m is readonly [string, Manifesto] => m[1] !== null)),
  };
}

const igual = (a: Arquivo, b: Arquivo) => (a[2] && b[2] ? a[2] === b[2] : a[0] === b[0] && a[1] === b[1]);

/** Arquivos que sumiram e reapareceram em outro caminho com o mesmo conteúdo. */
function acharMovidos(base: Fotografia, atual: Fotografia, removidos: string[], criados: string[]): Map<string, string> {
  const chave = (a: Arquivo) => (a[0] === 0 ? null : (a[2] ?? `${a[0]}/${a[1]}`));
  const porConteudo = new Map<string, string[]>();
  for (const c of criados) {
    const k = chave(atual.arquivos[c]!);
    if (k) porConteudo.set(k, [...(porConteudo.get(k) ?? []), c]);
  }
  const movidos = new Map<string, string>();
  for (const r of removidos) {
    const candidatos = porConteudo.get(chave(base.arquivos[r]!) ?? '') ?? [];
    const i = Math.max(0, candidatos.findIndex((c) => nomeDe(c) === nomeDe(r)));
    if (candidatos[i]) movidos.set(r, candidatos.splice(i, 1)[0]!);
  }
  return movidos;
}

function compararPastas(base: string[], atual: string[], movidos: Map<string, string>): { mudancas: Mudanca[]; citaveis: Set<string> } {
  const removidas = base.filter((p) => !atual.includes(p));
  const criadas = atual.filter((p) => !base.includes(p));
  const renomeadas = new Map<string, string>();
  for (const de of removidas) {
    for (const [antes, depois] of movidos) {
      const resto = antes.startsWith(`${de}/`) ? antes.slice(de.length) : null;
      const para = resto && depois.endsWith(resto) ? depois.slice(0, -resto.length) : null;
      if (para && criadas.includes(para)) {
        renomeadas.set(de, para);
        break;
      }
    }
  }
  const destinos = new Set(renomeadas.values());
  // A pasta de cima já conta a história das de dentro.
  const topo = (lista: string[]) => lista.filter((p) => !lista.includes(paiDe(p)));
  return {
    mudancas: [
      ...topo([...renomeadas.keys()]).map((de) => ({ tipo: 'pasta' as const, texto: tr('Renomeada: {de} para {para}', { de, para: renomeadas.get(de)! }) })),
      ...topo(criadas).filter((p) => !destinos.has(p)).map((p) => ({ tipo: 'pasta' as const, texto: tr('Criada: {p}', { p }) })),
      ...topo(removidas).filter((p) => !renomeadas.has(p)).map((p) => ({ tipo: 'pasta' as const, texto: tr('Removida: {p}', { p }) })),
    ],
    citaveis: new Set(removidas),
  };
}

function compararManifesto(arquivo: string, a: Manifesto, b: Manifesto): Mudanca[] {
  const mudancas: Mudanca[] = [];
  const comparar = (tipo: Mudanca['tipo'], x: Record<string, string>, y: Record<string, string>, genero: 'a' | 'o', mudou: (de: string, para: string) => boolean) => {
    const com = (v: string) => (v && tipo === 'dependencia' ? ` ${v}` : '');
    for (const n of Object.keys(y)) if (!Object.hasOwn(x, n)) mudancas.push({ tipo, texto: tr(genero === 'a' ? 'Adicionada: {nome} ({arquivo})' : 'Adicionado: {nome} ({arquivo})', { nome: n + com(y[n]!), arquivo }) });
    for (const n of Object.keys(x)) if (!Object.hasOwn(y, n)) mudancas.push({ tipo, texto: tr(genero === 'a' ? 'Removida: {nome} ({arquivo})' : 'Removido: {nome} ({arquivo})', { nome: n + com(x[n]!), arquivo }) });
    for (const n of Object.keys(x)) if (Object.hasOwn(y, n) && mudou(x[n]!, y[n]!)) mudancas.push({ tipo, texto: tr(genero === 'a' ? 'Alterada: {nome}, de {de} para {para} ({arquivo})' : 'Alterado: {nome}, de {de} para {para} ({arquivo})', { nome: n, de: x[n] || tr('sem versão'), para: y[n] || tr('sem versão'), arquivo }) });
  };
  comparar('dependencia', a.dependencias, b.dependencias, 'a', (de, para) => versaoPrincipal(de) !== versaoPrincipal(para));
  comparar('comando', a.comandos, b.comandos, 'o', (de, para) => de !== para);
  comparar('entrada', a.entradas, b.entradas, 'o', (de, para) => de !== para);
  return mudancas;
}

/** O caminho aparece inteiro no texto, e não como pedaço de outro. */
export function citado(texto: string, caminho: string): boolean {
  for (let i = texto.indexOf(caminho); i >= 0; i = texto.indexOf(caminho, i + 1)) {
    const antes = /[\p{L}\d_/.-]$/u.test(texto.slice(Math.max(0, i - 2), i));
    const depois = /^([\p{L}\d_-]|\.[\p{L}\d]|\/[\p{L}\d_.-])/u.test(texto.slice(i + caminho.length, i + caminho.length + 2));
    if (!antes && !depois) return true;
  }
  return false;
}

/** Compara com a fotografia da última análise. Não chama o Claude. */
export async function comparar(pasta: string, base: Fotografia, markdown: string): Promise<EstadoAnalise> {
  const atual = await fotografar(pasta, base);
  // O Git respondia e parou: sem ele, os arquivos ignorados pareceriam novos.
  if (base.comGit && !atual.comGit && (await fs.stat(path.join(pasta, '.git')).catch(() => null))) throw new Error('git indisponível');

  const sumidos = Object.keys(base.arquivos).filter((f) => !atual.arquivos[f]);
  // Continua no disco: passou a ser ignorado, não foi removido.
  const noDisco = new Set((await emLotes(sumidos, async (f) => ((await fs.lstat(path.join(pasta, f)).catch(() => null)) ? f : ''))).filter(Boolean));
  const removidos = sumidos.filter((f) => !noDisco.has(f));
  const criados = Object.keys(atual.arquivos).filter((f) => !base.arquivos[f]);
  const editados = Object.keys(base.arquivos).filter((f) => atual.arquivos[f] && !igual(base.arquivos[f]!, atual.arquivos[f]!));
  const movidos = acharMovidos(base, atual, removidos, criados);
  const destinos = new Set(movidos.values());
  const soRemovidos = removidos.filter((f) => !movidos.has(f));
  const soCriados = criados.filter((f) => !destinos.has(f));

  const aindaExistem = await emLotes(base.pastas.filter((p) => !atual.pastas.includes(p)), async (p) => ((await fs.stat(path.join(pasta, p)).catch(() => null)) ? p : ''));
  const pastas = compararPastas(base.pastas.filter((p) => !aindaExistem.includes(p)), atual.pastas, movidos);
  const mudancas = [...pastas.mudancas];

  for (const [arquivo, antes] of Object.entries(base.manifestos)) {
    const agora = movidos.get(arquivo) ?? arquivo;
    if (atual.manifestos[agora]) mudancas.push(...compararManifesto(agora, antes, atual.manifestos[agora]));
    else if (soRemovidos.includes(arquivo)) mudancas.push({ tipo: 'dependencia', texto: tr('Arquivo de dependências removido: {arquivo}', { arquivo }) });
  }
  for (const arquivo of soCriados) if (atual.manifestos[arquivo]) mudancas.push({ tipo: 'dependencia', texto: tr('Arquivo de dependências criado: {arquivo}', { arquivo }) });

  const daConfiguracao = (lista: string[], verbo: string) => lista.filter(ehConfiguracao).map((f): Mudanca => ({ tipo: 'configuracao', texto: `${verbo}: ${f}` }));
  mudancas.push(...daConfiguracao(editados, tr('Alterada')), ...daConfiguracao(soCriados, tr('Criada')), ...daConfiguracao(soRemovidos, tr('Removida')));

  const texto = markdown.replaceAll('\\', '/').replace(/(^|[^\p{L}\d_/.-])\.\//gu, '$1');
  for (const f of removidos) {
    if (citado(texto, f)) mudancas.push({ tipo: 'citado', texto: movidos.has(f) ? tr('Mudou de lugar: {f} para {para}', { f, para: movidos.get(f)! }) : tr('Sumiu: {f}', { f }) });
  }
  const pastasAtuais = new Set([...pastasDe(Object.keys(atual.arquivos)), ...atual.pastas]);
  for (const p of pastasDe(removidos)) {
    // Nome sem barra pode ser uma palavra comum do texto.
    if (p.includes('/') && !pastasAtuais.has(p) && !pastas.citaveis.has(p) && citado(texto, p)) mudancas.push({ tipo: 'citado', texto: tr('Sumiu: {f}', { f: p }) });
  }

  const total = Object.keys(base.arquivos).length - noDisco.size;
  const mexidos = soCriados.length + removidos.length;
  if (mexidos / Math.max(1, total) > ALTERACAO.limiteDeArquivos) {
    mudancas.push({
      tipo: 'volume',
      texto: tr('{n} de {total} arquivos criados, removidos ou movidos', { n: mexidos, total }),
      detalhes: [...soCriados.map((f) => tr('Criado: {f}', { f })), ...soRemovidos.map((f) => tr('Removido: {f}', { f })), ...[...movidos].map(([de, para]) => tr('Movido: {de} para {para}', { de, para }))],
    });
  }
  return { estado: mudancas.length ? 'alterado' : 'em_dia', mudancas, editados: editados.length, outros: mexidos };
}

/** Roda uma escrita do próprio app e a registra na fotografia, sem esconder edições anteriores no mesmo arquivo. */
export async function registrarEscrita(pasta: string, base: Fotografia, caminho: string, escrever: () => void): Promise<Fotografia> {
  const antes = await lerArquivo(pasta, caminho);
  escrever();
  const guardado = base.arquivos[caminho];
  const emDia = antes && guardado ? igual(antes, guardado) : !antes && !guardado;
  const depois = await lerArquivo(pasta, caminho);
  return emDia && depois ? { ...base, arquivos: { ...base.arquivos, [caminho]: depois } } : base;
}
