import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { abrirLeitor, Arquivos } from '../src/main/leitor';
import { pastaTemporaria } from './apoio';

let pasta: string;
let arquivos: Arquivos;
const criar = (nome: string, conteudo: string | Buffer) => {
  const arquivo = path.join(pasta, nome);
  fs.mkdirSync(path.dirname(arquivo), { recursive: true });
  fs.writeFileSync(arquivo, conteudo);
};
const texto = (r: ReturnType<Arquivos['ler']>) => (r.type === 'text' ? r.text : r.mimeType);

beforeEach(() => {
  pasta = pastaTemporaria('Loja ação');
  criar('src/Botão.tsx', 'const Salvar = 1;\nclique();');
  criar('.env', 'CHAVE=ISCA');
  criar('sub/api.env', 'CHAVE=ISCA');
  criar('sub/chave.pem', 'ISCA');
  criar('.wish-prompt/CONTEXTO.md', 'ISCA');
  criar('.git/config', 'url=https://ISCA@x');
  criar('node_modules/x/i.js', 'clique');
  criar('../fora.txt', 'ISCA');
  arquivos = new Arquivos(pasta);
});

describe('ler', () => {
  it('lê texto com acento, imagem e um arquivo grande em partes', () => {
    expect(texto(arquivos.ler({ caminho: 'src/Botão.tsx' }))).toBe('const Salvar = 1;\nclique();\n');
    criar('a.png', Buffer.from([0x89, 0x50]));
    expect(arquivos.ler({ caminho: 'a.png' })).toEqual({ type: 'image', data: 'iVA=', mimeType: 'image/png' });
    criar('grande.txt', Array.from({ length: 9000 }, (_, n) => `linha ${n + 1}`).join('\n'));
    const parte = texto(arquivos.ler({ caminho: 'grande.txt' }));
    const proxima = Number(/partir da linha (\d+) de 9000/.exec(parte)![1]);
    expect(parte).toContain(`linha ${proxima - 1}\n[`);
    expect(texto(arquivos.ler({ caminho: 'grande.txt', linha: proxima }))).toMatch(new RegExp(`^linha ${proxima}\n`));
  });

  it.each([
    '.env', '.ENV', './.env', 'src/../.env', '.env.', '.env ', '.env::$DATA', 'sub/api.env', 'sub/chave.pem', '.wish-prompt/CONTEXTO.md', '.TRADUTOR/CONTEXTO.md', '.git/config',
    '../fora.txt', '..\\fora.txt', 'src/../../fora.txt', 'C:\\Windows\\win.ini', '\\\\localhost\\C$\\Windows\\win.ini', '\\\\?\\C:\\Windows\\win.ini', 'C:win.ini', '.env/',
  ])('nega %s', (caminho) => {
    expect(() => arquivos.ler({ caminho })).toThrow(/NEGADO|Não existe/);
  });

  it('nega atalho de pasta que leva para fora ou para um arquivo protegido', () => {
    const fora = path.join(path.dirname(pasta), 'segredos');
    fs.mkdirSync(fora);
    fs.writeFileSync(path.join(fora, 'a.txt'), 'ISCA');
    fs.symlinkSync(fora, path.join(pasta, 'atalho'), 'junction');
    fs.symlinkSync(path.join(pasta, '.git'), path.join(pasta, 'dados'), 'junction');
    expect(() => arquivos.ler({ caminho: 'atalho/a.txt' })).toThrow('NEGADO');
    expect(() => arquivos.listar({ caminho: 'atalho' })).toThrow('NEGADO');
    expect(() => arquivos.ler({ caminho: 'dados/config' })).toThrow('NEGADO');
    expect(texto(arquivos.procurar({ texto: 'ISCA' }))).toBe('[nada encontrado]');
    expect(texto(arquivos.listar({ niveis: 4 }))).not.toContain('a.txt');
  });

  it('nega o nome curto do Windows de um arquivo protegido', () => {
    criar('segredo-comprido.env', 'ISCA');
    const curto = execSync('for %I in (segredo-comprido.env) do @echo %~snxI', { cwd: pasta, encoding: 'utf8' }).trim();
    expect(() => arquivos.ler({ caminho: curto })).toThrow('NEGADO');
  });

  it('recusa pasta, binário e argumento estranho', () => {
    criar('a.bin', Buffer.from([1, 0, 2]));
    expect(() => arquivos.ler({ caminho: 'src' })).toThrow('pasta');
    expect(() => arquivos.ler({ caminho: 'a.bin' })).toThrow('binário');
    expect(() => arquivos.ler({ caminho: 3 })).toThrow('inválido');
    expect(() => arquivos.ler({ caminho: 'a\0b' })).toThrow('inválido');
  });
});

it('listar e procurar pulam protegidos e dependências', () => {
  expect(texto(arquivos.listar({ niveis: 3 })).split('\n')).toEqual(['node_modules/', 'src/', 'src/Botão.tsx', 'sub/']);
  expect(texto(arquivos.procurar({ texto: 'CLIQUE' }))).toBe('src/Botão.tsx:2: clique();');
  expect(texto(arquivos.procurar({ texto: 'botão' }))).toBe('src/Botão.tsx');
  expect(texto(arquivos.procurar({ texto: 'ISCA' }))).toBe('[nada encontrado]');
});

describe('servidor', () => {
  it('só atende neste computador, com a chave certa e sem vir de página da web', async () => {
    const leitor = await abrirLeitor(pasta, ['ler']);
    try {
      const chamar = (headers: Record<string, string>, corpo: object = { jsonrpc: '2.0', id: 1, method: 'tools/list' }) => fetch(leitor.url, { method: 'POST', headers, body: JSON.stringify(corpo) });
      const certo = { authorization: `Bearer ${leitor.chave}` };
      expect(leitor.url).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/mcp$/);
      expect((await chamar({})).status).toBe(401);
      expect((await chamar({ authorization: `Bearer ${'0'.repeat(64)}` })).status).toBe(401);
      expect((await chamar({ ...certo, origin: 'https://site.com' })).status).toBe(401);
      expect((await (await chamar(certo)).json()).result.tools.map((f: { name: string }) => f.name)).toEqual(['ler']);
      // Ferramenta que existe, mas não foi liberada para esta chamada.
      expect((await (await chamar(certo, { jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'procurar', arguments: { texto: 'a' } } })).json()).error).toBeTruthy();
      const negado = (await (await chamar(certo, { jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'ler', arguments: { caminho: '.env' } } })).json()).result;
      expect(negado).toEqual({ isError: true, content: [{ type: 'text', text: 'NEGADO: arquivo protegido.' }] });
    } finally {
      leitor.fechar();
    }
    await expect(fetch(leitor.url)).rejects.toThrow();
  });
});
