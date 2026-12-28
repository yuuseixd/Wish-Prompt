// Procura versão nova nas Releases do GitHub e baixa o instalador.
// Só vale o que tem a assinatura da chave do autor, que não fica no GitHub: quem invadir a conta não consegue entregar outro programa.
import { createHash, sign, verify, type KeyLike } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { maisNova } from './atualizacao.ts';

export interface Fonte {
  endereco: string;
  chave: string;
}

/** Trocar a chave deixa quem já tem o app sem receber as próximas versões. */
export const OFICIAL: Fonte = {
  endereco: 'https://api.github.com/repos/yuuseixd/Wish-Prompt/releases/latest',
  chave: `-----BEGIN PUBLIC KEY-----
MCowBQYDK2VwAyEAFVDcsZwVNXYdsH6HS0pEbAJfgTYG4lxjOXMSx94NkOo=
-----END PUBLIC KEY-----
`,
};

export interface Lancamento {
  versao: string;
  tamanho: number;
  instalador: string;
  assinatura: string;
}

/** A internet falhou ou parou no meio. Vale tentar de novo. */
export class SemInternet extends Error {}
/** O arquivo não é o que o autor assinou. Já foi apagado. */
export class Adulterado extends Error {}

type Buscar = (endereco: string, opcoes: { signal: AbortSignal; headers?: Record<string, string> }) => Promise<Response>;

const TAMANHO_MAXIMO = 400 * 1024 * 1024;
export const nomeDoInstalador = (versao: string) => `Wish-Prompt-Setup-${versao}.exe`;
/** A versão entra na assinatura para um instalador antigo, já assinado, não passar por novo. */
const recado = (versao: string, sha256: string) => Buffer.from(`Wish Prompt ${versao}\n${sha256}\n`);
export const assinar = (versao: string, sha256: string, chavePrivada: KeyLike) => sign(null, recado(versao, sha256), chavePrivada).toString('base64');
export const confere = (versao: string, sha256: string, assinatura: string, chave: string) => verify(null, recado(versao, sha256), chave, Buffer.from(assinatura.trim(), 'base64'));

export async function hashDe(arquivo: string): Promise<string> {
  const hash = createHash('sha256');
  for await (const parte of fs.createReadStream(arquivo)) hash.update(parte as Buffer);
  return hash.digest('hex');
}

/** Último lançamento, se for mais novo que o app e tiver instalador e assinatura. */
export async function procurar(fonte: Fonte, atual: string, buscar: Buscar): Promise<Lancamento | null> {
  const r = await buscar(fonte.endereco, { signal: AbortSignal.timeout(15_000), headers: { accept: 'application/vnd.github+json' } });
  if (!r.ok) throw new SemInternet(`HTTP ${r.status}`);
  const { tag_name: marca, assets } = (await r.json()) as { tag_name?: unknown; assets?: { name: string; size: number; browser_download_url: string }[] };
  const versao = /^v(\d+\.\d+\.\d+)$/.exec(String(marca))?.[1];
  if (!versao || !maisNova(versao, atual) || !Array.isArray(assets)) return null;
  const achar = (nome: string) => assets.find((a) => a.name === nome);
  const [exe, sig] = [achar(nomeDoInstalador(versao)), achar(`${nomeDoInstalador(versao)}.sig`)];
  if (!exe || !sig || !(exe.size > 0 && exe.size <= TAMANHO_MAXIMO)) return null;
  return { versao, tamanho: exe.size, instalador: exe.browser_download_url, assinatura: sig.browser_download_url };
}

/** Baixa e confere. Devolve o caminho do instalador, que só recebe o nome definitivo depois de conferido. */
export async function baixar(l: Lancamento, fonte: Fonte, pasta: string, buscar: Buscar, avisar: (porcento: number) => void, paradaMs = 60_000): Promise<string> {
  const pronto = path.join(pasta, nomeDoInstalador(l.versao));
  const parcial = `${pronto}.parcial`;
  const controle = new AbortController();
  // Conta desde o último pedaço recebido: internet lenta pode demorar, internet parada não.
  let relogio = setTimeout(() => controle.abort(), paradaMs);
  const chegou = () => {
    clearTimeout(relogio);
    relogio = setTimeout(() => controle.abort(), paradaMs);
  };
  let destino: fs.promises.FileHandle | null = null;
  try {
    const abrir = async (endereco: string) => {
      const r = await buscar(endereco, { signal: controle.signal });
      if (!r.ok || !r.body) throw new SemInternet(`HTTP ${r.status}`);
      chegou();
      return r;
    };
    const assinatura = await (await abrir(l.assinatura)).text();
    if (assinatura.length > 200) throw new Adulterado('assinatura');
    fs.mkdirSync(pasta, { recursive: true });
    const corpo = (await abrir(l.instalador)).body!.getReader();
    const hash = createHash('sha256');
    destino = await fs.promises.open(parcial, 'w');
    let recebido = 0;
    let ultimo = -1;
    for (;;) {
      const { done, value } = await corpo.read();
      if (done) break;
      chegou();
      recebido += value.length;
      if (recebido > l.tamanho) throw new Adulterado('tamanho');
      hash.update(value);
      await destino.writeFile(value);
      const porcento = Math.floor((recebido / l.tamanho) * 100);
      if (porcento !== ultimo) avisar((ultimo = porcento));
    }
    await destino.close();
    destino = null;
    if (recebido < l.tamanho) throw new SemInternet('incompleto');
    if (!confere(l.versao, hash.digest('hex'), assinatura, fonte.chave)) throw new Adulterado('assinatura');
    fs.renameSync(parcial, pronto);
    return pronto;
  } catch (e) {
    controle.abort();
    await destino?.close().catch(() => undefined);
    fs.rmSync(parcial, { force: true });
    // Disco cheio ou pasta sem permissão não é culpa da internet.
    if (e instanceof Adulterado || (e as NodeJS.ErrnoException).syscall) throw e;
    throw new SemInternet((e as Error).message);
  } finally {
    clearTimeout(relogio);
  }
}

/** Apaga instaladores que já entraram e downloads interrompidos. */
export function limparBaixados(pasta: string, atual: string): void {
  if (!fs.existsSync(pasta)) return;
  for (const nome of fs.readdirSync(pasta)) {
    const versao = /^Wish-Prompt-Setup-(\d+\.\d+\.\d+)\.exe$/.exec(nome)?.[1];
    if (!versao || !maisNova(versao, atual)) fs.rmSync(path.join(pasta, nome), { force: true });
  }
}
