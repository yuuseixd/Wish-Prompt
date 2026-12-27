import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';
import { aplicar, aplicarPronta, disponivel, maisNova, pastaPronta, preparar, publicar, versaoDe, voltar } from '../src/main/atualizacao';
import { pastaTemporaria } from './apoio';

afterEach(() => vi.restoreAllMocks());

const EXE = 'Wish Prompt.exe';
function escrever(pasta: string, arquivos: Record<string, string | Buffer>) {
  for (const [nome, conteudo] of Object.entries(arquivos)) {
    fs.mkdirSync(path.dirname(path.join(pasta, nome)), { recursive: true });
    fs.writeFileSync(path.join(pasta, nome), conteudo);
  }
}
/** Mesmo formato do app.asar: índice com tamanho no começo e arquivos em seguida. */
function asar(version: string): Buffer {
  const pacote = JSON.stringify({ version });
  const indice = Buffer.from(JSON.stringify({ files: { 'package.json': { size: pacote.length, offset: '0' } } }));
  const cabeca = Buffer.alloc(16);
  [4, indice.length + 8, indice.length + 4, indice.length].forEach((n, i) => cabeca.writeUInt32LE(n, i * 4));
  return Buffer.concat([cabeca, indice, Buffer.from(pacote)]);
}
function cenario(de = '0.1.0', para = '0.2.1') {
  const [origem, destino] = [pastaTemporaria('nova'), pastaTemporaria('instalado')];
  escrever(destino, { [EXE]: 'exe velho', 'resources/app.asar': asar(de), 'igual.dll': 'dll', 'Uninstall.exe': 'desinstalador' });
  escrever(origem, { [EXE]: 'exe novo', 'resources/app.asar': asar(para), 'igual.dll': 'dll', 'locales/novo.pak': 'n' });
  return { origem, destino, lista: preparar(origem) };
}
const foto = (pasta: string) =>
  Object.fromEntries(fs.readdirSync(pasta, { recursive: true, withFileTypes: true }).filter((i) => i.isFile()).map((i) => path.join(i.parentPath, i.name)).map((f) => [path.relative(pasta, f), fs.readFileSync(f, 'latin1')]));

it('troca só o que mudou e mantém o resto da instalação', () => {
  const { origem, destino, lista } = cenario();
  const { trocados, ...versoes } = aplicar(origem, lista, destino);
  expect(versoes).toEqual({ de: '0.1.0', para: '0.2.1' });
  expect(trocados.sort()).toEqual([EXE, path.join('locales', 'novo.pak'), path.join('resources', 'app.asar')].sort());
  expect(versaoDe(destino)).toBe('0.2.1');
  expect(fs.readFileSync(path.join(destino, 'Uninstall.exe'), 'utf8')).toBe('desinstalador');
  expect(fs.existsSync(path.join(destino, '.atualizacao'))).toBe(false);
  expect(aplicar(origem, lista, destino).trocados).toEqual([]);
});

it('volta para a versão anterior exatamente como era', () => {
  const { origem, destino, lista } = cenario();
  const antes = foto(destino);
  aplicar(origem, lista, destino);
  expect(voltar(destino)).toEqual({ de: '0.2.1', para: '0.1.0' });
  expect(foto(destino)).toEqual(antes);
  expect(() => voltar(destino)).toThrow('Não há versão anterior');
});

it('se uma troca falhar no meio, nada muda', () => {
  const { origem, destino, lista } = cenario();
  const antes = foto(destino);
  const original = fs.renameSync;
  let vezes = 0;
  vi.spyOn(fs, 'renameSync').mockImplementation((de, para) => {
    if (++vezes === 4) throw new Error('disco cheio');
    original(de, para);
  });
  expect(() => aplicar(origem, lista, destino)).toThrow('A versão anterior foi mantida');
  vi.restoreAllMocks();
  fs.rmSync(path.join(destino, '.anterior'), { recursive: true, force: true });
  expect(foto(destino)).toEqual(antes);
});

it('recusa patch incompleto, versão mais antiga e app não instalado', () => {
  const { origem, destino, lista } = cenario();
  const antes = foto(destino);
  fs.writeFileSync(path.join(origem, EXE), 'cortado');
  expect(() => aplicar(origem, lista, destino)).toThrow('incompleto ou foi alterado');
  expect(() => aplicar(origem, { ...lista, versao: '0.0.9' }, destino)).toThrow('mais novo que o patch');
  expect(foto(destino)).toEqual(antes);
  expect(() => aplicar(origem, lista, pastaTemporaria('vazia'))).toThrow('não está instalado');
});

it('com o app aberto, pede para fechar e não altera nada', async () => {
  const { origem, destino, lista } = cenario();
  fs.copyFileSync(process.execPath, path.join(destino, EXE));
  const app = spawn(path.join(destino, EXE), ['-e', 'console.log(1); setInterval(() => {}, 1000)']);
  await new Promise((r) => app.stdout.once('data', r));
  try {
    expect(() => aplicar(origem, lista, destino)).toThrow('está aberto');
    expect(versaoDe(destino)).toBe('0.1.0');
  } finally {
    const saiu = new Promise((r) => app.once('exit', r));
    app.kill();
    await saiu;
  }
});

it('publica a versão, o app a encontra e aplica; a mesma versão não vira alerta', () => {
  const { origem, destino, lista } = cenario();
  expect(disponivel(destino, '0.1.0')).toBeNull();
  publicar(origem, lista, destino);
  expect(versaoDe(destino)).toBe('0.1.0');
  expect(disponivel(destino, '0.1.0')).toEqual({ versao: '0.2.1', falha: null });
  expect(aplicarPronta(destino, 0)).toBe(true);
  expect(versaoDe(destino)).toBe('0.2.1');
  expect(disponivel(destino, '0.2.1')).toBeNull();
  expect(() => publicar(origem, lista, destino)).toThrow('já está na versão 0.2.1');
});

it('atualização que falha mantém a versão atual, guarda o motivo e pode ser repetida', () => {
  const { origem, destino, lista } = cenario();
  publicar(origem, lista, destino);
  const novo = path.join(pastaPronta(destino), EXE);
  fs.writeFileSync(novo, 'cortado');
  expect(aplicarPronta(destino, 0)).toBe(false);
  expect(versaoDe(destino)).toBe('0.1.0');
  expect(disponivel(destino, '0.1.0')?.falha).toContain('incompleto ou foi alterado');
  fs.writeFileSync(novo, 'exe novo');
  expect(aplicarPronta(destino, 0)).toBe(true);
  expect(versaoDe(destino)).toBe('0.2.1');
});

it('espera o app antigo terminar de fechar', async () => {
  const { origem, destino, lista } = cenario();
  publicar(origem, lista, destino);
  fs.copyFileSync(process.execPath, path.join(destino, EXE));
  const app = spawn(path.join(destino, EXE), ['-e', 'console.log(1); setTimeout(() => {}, 1000)']);
  await new Promise((r) => app.stdout.once('data', r));
  expect(aplicarPronta(destino, 10_000)).toBe(true);
  expect(versaoDe(destino)).toBe('0.2.1');
});

it.each([['0.2.0', '0.1.9', true], ['0.10.0', '0.9.0', true], ['0.2.0', '0.2.0', false], ['0.1.0', '0.2.0', false]])('%s é mais nova que %s: %s', (a, b, esperado) => {
  expect(maisNova(a, b)).toBe(esperado);
});
