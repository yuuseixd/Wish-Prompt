import { createHash, generateKeyPairSync } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { expect, it } from 'vitest';
import { Adulterado, assinar, baixar, confere, limparBaixados, OFICIAL, procurar, SemInternet, type Fonte } from '../src/main/novaVersao';
import { pastaTemporaria } from './apoio';

const { privateKey, publicKey } = generateKeyPairSync('ed25519');
const fonte: Fonte = { endereco: 'https://teste/latest', chave: publicKey.export({ type: 'spki', format: 'pem' }) as string };
const EXE = Buffer.alloc(300_000, 'instalador');
const sha = (b: Buffer) => createHash('sha256').update(b).digest('hex');

/** GitHub falso: a Release diz `versao`, e cada parte pode vir trocada. */
function github({ versao = '2.0.0', exe = EXE, tamanho = exe.length, assinatura = assinar(versao, sha(EXE), privateKey), semAssinatura = false, pedacos = 4, trava = false }: { versao?: string; exe?: Buffer; tamanho?: number; assinatura?: string; semAssinatura?: boolean; pedacos?: number; trava?: boolean } = {}) {
  const nome = `Wish-Prompt-Setup-${versao}.exe`;
  const pedidos: string[] = [];
  const buscar = async (endereco: string, { signal }: { signal: AbortSignal }) => {
    pedidos.push(endereco);
    if (endereco.endsWith('latest')) return Response.json({ tag_name: `v${versao}`, assets: [{ name: nome, size: tamanho, browser_download_url: 'https://teste/exe' }, ...(semAssinatura ? [] : [{ name: `${nome}.sig`, size: 89, browser_download_url: 'https://teste/sig' }])] });
    if (endereco.endsWith('sig')) return new Response(`${assinatura}\n`);
    const parte = Math.ceil(exe.length / pedacos);
    let i = 0;
    return new Response(new ReadableStream({
      pull(c) {
        if (trava && i === 1) return new Promise((_, falhou) => signal.addEventListener('abort', () => falhou(new Error('abortado'))));
        if (i * parte >= exe.length) return c.close();
        c.enqueue(exe.subarray(i * parte, ++i * parte));
      },
    }));
  };
  return { buscar, pedidos };
}
async function tentar(opcoes: Parameters<typeof github>[0], paradaMs?: number) {
  const { buscar } = github(opcoes);
  const pasta = path.join(pastaTemporaria('baixados'), 'atualizacao');
  const porcentos: number[] = [];
  const l = (await procurar(fonte, '1.0.0', buscar))!;
  const resultado = await baixar(l, fonte, pasta, buscar, (p) => porcentos.push(p), paradaMs).catch((e: unknown) => e);
  return { resultado, porcentos, sobrou: fs.existsSync(pasta) ? fs.readdirSync(pasta) : [] };
}

it('acha só versão mais nova, com instalador e assinatura', async () => {
  expect(await procurar(fonte, '1.9.9', github().buscar)).toMatchObject({ versao: '2.0.0', tamanho: EXE.length });
  expect(await procurar(fonte, '2.0.0', github().buscar)).toBeNull();
  expect(await procurar(fonte, '2.1.0', github().buscar)).toBeNull();
  expect(await procurar(fonte, '1.0.0', github({ semAssinatura: true }).buscar)).toBeNull();
  expect(await procurar(fonte, '1.0.0', github({ tamanho: 10 ** 9 }).buscar)).toBeNull();
  expect(await procurar(fonte, '1.0.0', async () => Response.json({ tag_name: 'v2.0.0/../../x', assets: [] }))).toBeNull();
  await expect(procurar(fonte, '1.0.0', async () => new Response('limite', { status: 403 }))).rejects.toThrow(SemInternet);
});

it('baixa, mostra o andamento e guarda o instalador conferido', async () => {
  const { resultado, porcentos, sobrou } = await tentar({});
  expect(fs.readFileSync(resultado as string).equals(EXE)).toBe(true);
  expect(porcentos).toEqual([25, 50, 75, 100]);
  expect(sobrou).toEqual(['Wish-Prompt-Setup-2.0.0.exe']);
});

it('recusa e apaga o que o autor não assinou', async () => {
  const trocado = Buffer.from(EXE);
  trocado[1000]! ^= 1;
  const outra = generateKeyPairSync('ed25519').privateKey;
  for (const opcoes of [
    { exe: trocado },
    { assinatura: assinar('2.0.0', sha(EXE), outra) },
    // Instalador antigo e assinado de verdade, anunciado como novo.
    { assinatura: assinar('1.0.0', sha(EXE), privateKey) },
    { assinatura: '' },
    { assinatura: 'x'.repeat(5000) },
    { tamanho: EXE.length - 1 },
  ]) {
    const { resultado, sobrou } = await tentar(opcoes);
    expect(resultado).toBeInstanceOf(Adulterado);
    expect(sobrou).toEqual([]);
  }
});

it('internet que cai ou para no meio pede nova tentativa e não deixa resto', async () => {
  for (const [opcoes, parada] of [[{ tamanho: EXE.length + 1 }, undefined], [{ trava: true }, 200]] as const) {
    const { resultado, sobrou } = await tentar(opcoes, parada);
    expect(resultado).toBeInstanceOf(SemInternet);
    expect(sobrou).toEqual([]);
  }
});

it('limpa o que já entrou e guarda o que ainda falta', () => {
  const pasta = pastaTemporaria('limpar');
  for (const v of ['1.0.0.exe', '2.0.0.exe', '3.0.0.exe', '3.0.0.exe.parcial']) fs.writeFileSync(path.join(pasta, `Wish-Prompt-Setup-${v}`), '');
  limparBaixados(pasta, '2.0.0');
  expect(fs.readdirSync(pasta)).toEqual(['Wish-Prompt-Setup-3.0.0.exe']);
  limparBaixados(path.join(pasta, 'nao-existe'), '2.0.0');
});

it('a chave do app é válida e não aceita assinatura de outra', () => {
  expect(confere('2.0.0', sha(EXE), assinar('2.0.0', sha(EXE), privateKey), OFICIAL.chave)).toBe(false);
});
