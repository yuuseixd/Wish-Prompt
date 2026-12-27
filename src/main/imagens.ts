import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import { tr } from '../shared/lingua';
import { itensDe, textoDe, valorDe } from '../shared/confirmacao';
import { SEM_PROJETO, type Rascunho } from '../shared/tipos';
import { Falha } from './erros';

const FORMATO = /\.(png|jpe?g|webp)$/i;
const CITADA = /[^\s"'`<>()[\]{}|*,;]+\.(?:png|jpe?g|webp)(?!\.?\w)/gi;
const MAX_BYTES = 30 * 1024 * 1024;

/** Imagem do projeto que acompanha o prompt. O número é o da ordem em que o prompt a cita. */
export interface ImagemDoPrompt {
  numero: number;
  /** Relativo à pasta do projeto, com barras normais. */
  caminho: string;
  arquivo: string;
}

/** Caminho relativo de algo que existe dentro do projeto, ou null. */
export function caminhoNoProjeto(pasta: string, caminho: string): string | null {
  if (pasta === SEM_PROJETO) return null;
  const relativo = path.relative(pasta, path.resolve(pasta, caminho));
  if (!relativo || relativo.startsWith('..') || path.isAbsolute(relativo) || !fs.existsSync(path.join(pasta, relativo))) return null;
  return relativo;
}

function pareceImagem(arquivo: string): boolean {
  const { size } = fs.statSync(arquivo);
  if (!size || size > MAX_BYTES) return false;
  const inicio = Buffer.alloc(12);
  const f = fs.openSync(arquivo, 'r');
  try {
    fs.readSync(f, inicio, 0, 12, 0);
  } finally {
    fs.closeSync(f);
  }
  const hex = inicio.toString('hex');
  return hex.startsWith('89504e47') || hex.startsWith('ffd8ff') || (inicio.toString('latin1', 0, 4) === 'RIFF' && inicio.toString('latin1', 8, 12) === 'WEBP');
}

/** O caminho vem da IA ou do texto do prompt, então tudo é conferido no disco a cada uso. */
function conferir(pasta: string, caminho: string): Omit<ImagemDoPrompt, 'numero'> | null {
  try {
    const relativo = FORMATO.test(caminho) ? caminhoNoProjeto(pasta, caminho) : null;
    if (!relativo) return null;
    // Um atalho dentro do projeto pode apontar para fora dele.
    const arquivo = fs.realpathSync.native(path.join(pasta, relativo));
    const real = path.relative(fs.realpathSync.native(pasta), arquivo);
    if (real.startsWith('..') || path.isAbsolute(real) || !FORMATO.test(arquivo) || !pareceImagem(arquivo)) return null;
    return { caminho: relativo.replaceAll('\\', '/'), arquivo };
  } catch {
    return null;
  }
}

/** Imagens da última versão: as que a IA listou e as que o texto do prompt cita, sem repetição. */
export function imagensDoPrompt(pasta: string, r: Rascunho): ImagemDoPrompt[] {
  const versao = r.versoes.at(-1);
  if (!versao || pasta === SEM_PROJETO) return [];
  const prompt = versao.prompt.replaceAll('\\', '/');
  const respondido = { ...r, respostas: versao.respostas };
  const recusados = itensDe(respondido).filter((i) => valorDe(respondido, i) === '').map((i) => textoDe(respondido, i).toLowerCase());
  const nome = (c: string) => path.basename(c).toLowerCase();
  // Imagem de um item recusado só acompanha se o próprio prompt a citar.
  const listadas = (versao.imagens ?? []).map((c) => (!prompt.includes(c.replaceAll('\\', '/')) && recusados.some((t) => t.includes(nome(c))) ? '' : c));
  // Os arquivos relevantes cobrem nomes com espaço, que a busca no texto não reconhece.
  const citadas = [...(r.interpretacao?.arquivos_relevantes ?? []).map((c) => c.replaceAll('\\', '/')).filter((c) => prompt.includes(c)), ...(prompt.match(CITADA) ?? [])]
    .sort((a, b) => prompt.indexOf(a) - prompt.indexOf(b));

  const achadas: ImagemDoPrompt[] = [];
  const incluir = (caminho: string, numero: number) => {
    const imagem = conferir(pasta, caminho);
    if (!imagem || achadas.some((a) => a.arquivo.toLowerCase() === imagem.arquivo.toLowerCase())) return false;
    achadas.push({ numero, ...imagem });
    return true;
  };
  // O prompt pode dizer "anexo 2": o número segue a lista da IA mesmo se uma imagem dela não existir.
  listadas.forEach((c, i) => incluir(c, i + 1));
  let proximo = listadas.length + 1;
  for (const c of citadas) if (incluir(c, proximo)) proximo++;
  return achadas;
}

/** Copia as escolhidas para a pasta do app, com o número na frente. Os originais não são tocados. */
export function copiarImagens(destino: string, imagens: ImagemDoPrompt[]): string[] {
  if (!imagens.length) throw new Falha('imagens', tr('Marque pelo menos uma imagem que ainda exista no projeto.'));
  try {
    fs.mkdirSync(destino, { recursive: true });
    const nomes = imagens.map((i) => `${i.numero}-${path.basename(i.caminho)}`);
    // Sobra de uma escolha anterior iria junto com as novas.
    for (const antigo of fs.readdirSync(destino)) if (!nomes.includes(antigo)) fs.rmSync(path.join(destino, antigo), { recursive: true, force: true });
    return imagens.map((imagem, n) => {
      const copia = path.join(destino, nomes[n]!);
      fs.copyFileSync(imagem.arquivo, copia);
      return copia;
    });
  } catch {
    throw new Falha('imagens');
  }
}

/**
 * Põe os arquivos na área de transferência, como o Ctrl+C do Explorer. O Electron só copia texto e uma imagem.
 * Os caminhos vão por variável de ambiente, separados por um caractere que o Windows proíbe em nomes: nada do projeto entra no comando.
 */
export async function porNaAreaDeTransferencia(arquivos: string[]): Promise<void> {
  const raiz = process.env.SystemRoot ?? 'C:\\Windows';
  try {
    await promisify(execFile)(
      path.join(raiz, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'),
      ['-NoProfile', '-NonInteractive', '-Command', "$ErrorActionPreference = 'Stop'; Set-Clipboard -LiteralPath $env:WISH_PROMPT_IMAGENS.Split('|')"],
      { env: { SystemRoot: raiz, WISH_PROMPT_IMAGENS: arquivos.join('|') }, shell: false, timeout: 15_000, windowsHide: true },
    );
  } catch {
    throw new Falha('imagens', tr('O Windows não deixou copiar as imagens. Tente de novo, arraste as miniaturas ou abra a pasta com as cópias.'));
  }
}
