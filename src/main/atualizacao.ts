// Atualiza o app instalado sem reinstalar: troca só os arquivos que mudaram.
// Usado pelo próprio app e por scripts/atualizar.ts, que roda direto no Node.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const NOME = 'Wish Prompt';
export const EXE = `${NOME}.exe`;
const ASAR = path.join('resources', 'app.asar');
const NOVOS = '.atualizacao';
const ANTERIOR = '.anterior';
/** Versão nova completa, à espera do "Atualizar agora". Roda sozinha para trocar os arquivos do app fechado. */
const PRONTA = '.nova';
const LISTA = 'patch.json';
const FALHA = 'falha.txt';
const CHAVE = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall';

export type Lista = { versao: string; arquivos: Record<string, string> };

const hash = (arquivo: string) => createHash('sha256').update(fs.readFileSync(arquivo)).digest('hex');
const listar = (dir: string): string[] =>
  fs.readdirSync(dir, { recursive: true, withFileTypes: true }).filter((i) => i.isFile()).map((i) => path.relative(dir, path.join(i.parentPath, i.name)));

/** Lê a versão do package.json guardado no app.asar. */
export function versaoDe(pasta: string): string {
  const asar = fs.readFileSync(path.join(pasta, ASAR));
  const indice = JSON.parse(asar.toString('utf8', 16, 16 + asar.readUInt32LE(12))) as { files: Record<string, { offset: string; size: number }> };
  const { offset, size } = indice.files['package.json']!;
  const inicio = 8 + asar.readUInt32LE(4) + Number(offset);
  return (JSON.parse(asar.toString('utf8', inicio, inicio + size)) as { version: string }).version;
}

export function maisNova(a: string, b: string): boolean {
  const [x, y] = [a, b].map((v) => v.split('.').map(Number)) as [number[], number[]];
  const i = x.findIndex((n, k) => n !== y[k]);
  return i >= 0 && x[i]! > y[i]!;
}

export function preparar(origem: string): Lista {
  return { versao: versaoDe(origem), arquivos: Object.fromEntries(listar(origem).map((f) => [f, hash(path.join(origem, f))])) };
}

function exigirFechado(destino: string): void {
  try {
    // O Windows não deixa escrever em um .exe que está rodando.
    fs.closeSync(fs.openSync(path.join(destino, EXE), 'r+'));
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') throw new Error(`O ${NOME} não está instalado em ${destino}. Use o instalador na primeira vez.`);
    throw new Error(`O ${NOME} está aberto. Feche o app e tente de novo. Nada foi alterado.`);
  }
}

/** Troca de lugar os arquivos dados. Se um falhar, devolve todos os anteriores. */
function trocar(destino: string, entrada: string, saida: string, arquivos: string[]): void {
  const feitos: (() => void)[] = [];
  const mover = (de: string, para: string) => {
    fs.mkdirSync(path.dirname(para), { recursive: true });
    fs.renameSync(de, para);
    feitos.push(() => fs.renameSync(para, de));
  };
  try {
    for (const f of arquivos) {
      const atual = path.join(destino, f);
      if (fs.existsSync(atual)) mover(atual, path.join(saida, f));
      if (fs.existsSync(path.join(entrada, f))) mover(path.join(entrada, f), atual);
    }
  } catch (e) {
    for (const desfazer of feitos.reverse()) desfazer();
    throw new Error(`Não foi possível trocar os arquivos (${(e as Error).message}). A versão anterior foi mantida.`);
  }
}

export function aplicar(origem: string, lista: Lista, destino: string): { de: string; para: string; trocados: string[] } {
  exigirFechado(destino);
  const de = versaoDe(destino);
  const para = lista.versao;
  if (maisNova(de, para)) throw new Error(`O app instalado (${de}) é mais novo que o patch (${para}). Nada foi alterado.`);
  const trocados = Object.keys(lista.arquivos).filter((f) => !fs.existsSync(path.join(destino, f)) || hash(path.join(destino, f)) !== lista.arquivos[f]);
  if (!trocados.length) return { de, para, trocados };

  const novos = path.join(destino, NOVOS);
  fs.rmSync(novos, { recursive: true, force: true });
  try {
    for (const f of trocados) {
      fs.mkdirSync(path.dirname(path.join(novos, f)), { recursive: true });
      fs.copyFileSync(path.join(origem, f), path.join(novos, f));
      if (hash(path.join(novos, f)) !== lista.arquivos[f]) throw new Error(`O patch está incompleto ou foi alterado em ${f}. Gere de novo com "npm run patch". Nada foi alterado.`);
    }
    const anterior = path.join(destino, ANTERIOR);
    fs.rmSync(anterior, { recursive: true, force: true });
    fs.mkdirSync(anterior);
    trocar(destino, novos, anterior, trocados);
    fs.writeFileSync(path.join(anterior, 'trocados.json'), JSON.stringify(trocados));
  } finally {
    fs.rmSync(novos, { recursive: true, force: true });
  }
  return { de, para, trocados };
}

export function voltar(destino: string): { de: string; para: string } {
  const anterior = path.join(destino, ANTERIOR);
  if (!fs.existsSync(path.join(anterior, 'trocados.json'))) throw new Error('Não há versão anterior guardada.');
  exigirFechado(destino);
  const de = versaoDe(destino);
  const saida = path.join(destino, NOVOS);
  fs.rmSync(saida, { recursive: true, force: true });
  trocar(destino, anterior, saida, JSON.parse(fs.readFileSync(path.join(anterior, 'trocados.json'), 'utf8')) as string[]);
  fs.rmSync(saida, { recursive: true, force: true });
  fs.rmSync(anterior, { recursive: true, force: true });
  return { de, para: versaoDe(destino) };
}

/** A lista de aplicativos do Windows mostra a versão gravada pelo instalador. */
export function registrarVersao(destino: string, versao: string): void {
  try {
    const saida = execFileSync('reg', ['query', CHAVE, '/s', '/f', destino, '/d'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true });
    const chave = saida.split(/\r?\n/).find((l) => l.startsWith('HKEY_CURRENT_USER'))?.trim();
    if (!chave) return;
    for (const [nome, valor] of [['DisplayVersion', versao], ['DisplayName', `${NOME} ${versao}`]] as const) execFileSync('reg', ['add', chave, '/v', nome, '/d', valor, '/f'], { stdio: 'ignore', windowsHide: true });
    // O Windows guarda os ícones em cache. Sem isto, o atalho pode continuar com o desenho antigo.
    execFileSync(path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'ie4uinit.exe'), ['-show'], { stdio: 'ignore', windowsHide: true, timeout: 10_000 });
  } catch {
    console.log('Aviso: a lista de aplicativos do Windows pode continuar mostrando a versão ou o ícone antigo.');
  }
}

export const pastaPronta = (destino: string) => path.join(destino, PRONTA);

/** Deixa a versão nova pronta dentro da pasta do app, que passa a mostrar o alerta. */
export function publicar(origem: string, lista: Lista, destino: string): void {
  if (!fs.existsSync(path.join(destino, EXE))) throw new Error(`O ${NOME} não está instalado em ${destino}. Use o instalador na primeira vez.`);
  const instalada = versaoDe(destino);
  if (!maisNova(lista.versao, instalada)) throw new Error(`O app instalado já está na versão ${instalada}. Aumente a versão no package.json antes de gerar o patch.`);
  // Só recebe o nome definitivo depois de completa.
  const parcial = path.join(destino, `${PRONTA}-parcial`);
  fs.rmSync(parcial, { recursive: true, force: true });
  fs.cpSync(origem, parcial, { recursive: true });
  fs.writeFileSync(path.join(parcial, LISTA), JSON.stringify(lista));
  fs.rmSync(pastaPronta(destino), { recursive: true, force: true });
  fs.renameSync(parcial, pastaPronta(destino));
}

function listaPronta(destino: string): Lista | null {
  try {
    return JSON.parse(fs.readFileSync(path.join(pastaPronta(destino), LISTA), 'utf8')) as Lista;
  } catch {
    return null;
  }
}

/** Versão pronta mais nova que a atual, com o motivo se a última tentativa falhou. */
export function disponivel(destino: string, atual: string): { versao: string; falha: string | null } | null {
  const lista = listaPronta(destino);
  if (!lista || !maisNova(lista.versao, atual)) return null;
  const falha = path.join(pastaPronta(destino), FALHA);
  return { versao: lista.versao, falha: fs.existsSync(falha) ? fs.readFileSync(falha, 'utf8') : null };
}

/** Roda na versão nova, enquanto o app antigo fecha. Devolve se a troca deu certo. */
export function aplicarPronta(destino: string, esperaMs = 30_000): boolean {
  const pronta = pastaPronta(destino);
  fs.rmSync(path.join(pronta, FALHA), { force: true });
  try {
    const lista = listaPronta(destino);
    if (!lista) throw new Error('Os arquivos da atualização não foram encontrados.');
    for (const fim = Date.now() + esperaMs; ; Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 200)) {
      try {
        exigirFechado(destino);
        break;
      } catch (e) {
        if (Date.now() >= fim) throw e;
      }
    }
    aplicar(pronta, lista, destino);
    registrarVersao(destino, lista.versao);
    return true;
  } catch (e) {
    fs.writeFileSync(path.join(pronta, FALHA), (e as Error).message);
    return false;
  }
}
