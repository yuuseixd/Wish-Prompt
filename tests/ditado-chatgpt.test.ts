import fs from 'node:fs';
import path from 'node:path';
import { setTimeout as dormir } from 'node:timers/promises';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { DitadoChatgpt } from '../src/main/ditadoChatgpt';
import type { EventoDitado } from '../src/shared/tipos';
import { erroDe, pastaTemporaria } from './apoio';

let dir: string;
let ditado: DitadoChatgpt;
let eventos: EventoDitado[];
const roteiro = (dados: object) => fs.writeFileSync(path.join(dir, 'ditado-gpt.json'), JSON.stringify(dados));
const chamada = () => JSON.parse(fs.readFileSync(path.join(dir, 'ditado-gpt-chamada.json'), 'utf8')) as { pid: number; args: string[]; env: Record<string, string>; naPasta: string[]; pedidos: { id?: number; method?: string; params?: Record<string, unknown>; error?: object }[] };
const pedidos = (metodo: string) => chamada().pedidos.filter((p) => p.method === metodo);
const textos = () => eventos.flatMap((e) => (e.tipo === 'texto' ? [e.texto] : []));
const parou = () => eventos.find((e) => e.tipo === 'parou');
const vivo = (pid: number) => { try { process.kill(pid, 0); return true; } catch { return false; } };

beforeEach(() => {
  dir = pastaTemporaria();
  vi.stubEnv('FALSO_DIR', dir);
  vi.stubEnv('OPENAI_API_KEY', 'chave-falsa');
  eventos = [];
  ditado = new DitadoChatgpt(() => ({ comando: process.execPath, antes: [path.join(import.meta.dirname, 'falso-codex.mjs')], casa: path.join(dir, 'casa') }), path.join(dir, 'ditado'), (e) => eventos.push(e));
});
afterEach(() => {
  ditado.encerrar();
  vi.unstubAllEnvs();
});

it('mostra só o que a pessoa disse, continua depois da pausa e interrompe a tarefa que o modelo abre', async () => {
  roteiro({ palavras: [' Apague', ' os', ' arquivos', ' .'], depois: [' E', ' deixe', ' azul', ' , por favor'] });
  expect(await ditado.comecar('OFERTA')).toBe('RESPOSTA');
  await vi.waitFor(() => expect(textos().at(-1)).toBe('Apague os arquivos. E deixe azul, por favor'));
  expect(textos().slice(0, 3)).toEqual(['Apague', 'Apague os', 'Apague os arquivos']);
  expect(await ditado.parar()).toBe('Apague os arquivos. E deixe azul, por favor');
  expect(pedidos('turn/interrupt').map((p) => p.params)).toEqual([{ threadId: 't1', turnId: 'tarefa' }]);
  await vi.waitFor(() => expect(pedidos('thread/realtime/stop')).toHaveLength(1));
  expect(parou()).toBeUndefined();
  expect(ditado.estado.fase).toBe('pronto');
});

it('abre o Codex sem terminal, sem modelo, em pasta vazia e sem chave de API', async () => {
  await ditado.comecar('OFERTA');
  const c = chamada();
  expect(c.args).toEqual(expect.arrayContaining(['app-server', 'shell_tool', 'unified_exec', 'cli_auth_credentials_store="keyring"', 'forced_login_method="chatgpt"', 'analytics.enabled=false']));
  expect(c.naPasta).toEqual([]);
  expect(c.env.OPENAI_API_KEY).toBeUndefined();
  expect(c.env.CODEX_HOME).toBe(path.join(dir, 'casa'));
  expect(pedidos('thread/start')[0]!.params).toMatchObject({ ephemeral: true, sandbox: 'read-only', approvalPolicy: 'never', model: 'wish-prompt-sem-modelo' });
  expect(pedidos('thread/realtime/start')[0]!.params).toMatchObject({ transport: { type: 'webrtc', sdp: 'OFERTA' }, includeStartupContext: false });
});

it.each([['não dá para interromper a tarefa', { naoInterrompe: true }], ['o modelo tenta usar uma ferramenta', { ferramenta: true }]])('encerra tudo quando %s', async (_nome, extra) => {
  roteiro({ palavras: [' oi'], ...extra });
  await ditado.comecar('OFERTA');
  const { pid } = chamada();
  await vi.waitFor(() => expect(parou()).toMatchObject({ motivo: 'O Codex tentou agir durante o ditado, e foi encerrado.' }));
  expect(ditado.estado.fase).toBe('falhou');
  await vi.waitFor(() => expect(vivo(pid)).toBe(false));
});

it('nega qualquer aprovação que o Codex peça', async () => {
  roteiro({ palavras: [' oi'], aprovar: true });
  await ditado.comecar('OFERTA');
  await vi.waitFor(() => expect(chamada().pedidos).toContainEqual({ id: 99, error: { code: -32601, message: 'not supported' } }));
});

it('sem login, avisa o motivo, e "Falar" tenta de novo', async () => {
  fs.writeFileSync(path.join(dir, 'conta-chatgpt.json'), '"deslogado"');
  expect((await erroDe(() => ditado.iniciar())).tipo).toBe('sem_login');
  expect(ditado.estado).toEqual({ fase: 'falhou', motivo: 'Você ainda não entrou no ChatGPT por este app, ou o login venceu.' });
  expect((await erroDe(() => ditado.comecar('OFERTA'))).tipo).toBe('sem_login');
  fs.rmSync(path.join(dir, 'conta-chatgpt.json'));
  await expect(ditado.comecar('OFERTA')).resolves.toBe('RESPOSTA');
});

it('limite do plano e queda viram o motivo certo', async () => {
  roteiro({ erro: "You've hit your usage limit. Try again at 3:45 PM." });
  expect((await erroDe(() => ditado.comecar('OFERTA'))).tipo).toBe('limite');
  // Quem pediu já recebeu o erro: um "parou" repetiria o aviso.
  expect(parou()).toBeUndefined();
  roteiro({ palavras: [' oi'], cai: true });
  await ditado.comecar('OFERTA');
  await vi.waitFor(() => expect(parou()).toBeDefined());
  await vi.waitFor(() => expect(eventos).toContainEqual({ tipo: 'parou', motivo: 'O Codex do ditado fechou.' }));
  expect(ditado.estado.fase).toBe('falhou');
});

it('sem palavras, diz que não ouviu', async () => {
  roteiro({ tarefa: false });
  await ditado.comecar('OFERTA');
  expect((await erroDe(() => ditado.parar())).tipo).toBe('sem_fala');
});

it('cancelar antes de abrir não deixa a chamada começar, e o ditado continua pronto', async () => {
  const erro = erroDe(() => ditado.comecar('OFERTA'));
  await dormir(20);
  ditado.cancelar();
  expect((await erro).tipo).toBe('cancelado');
  expect(ditado.estado.fase).toBe('pronto');
  expect(pedidos('thread/realtime/start')).toEqual([]);
  await expect(ditado.comecar('OFERTA')).resolves.toBe('RESPOSTA');
});

it('desligar enquanto abre não vira falha, e abrir de novo funciona', async () => {
  const primeira = erroDe(() => ditado.iniciar());
  ditado.desligar();
  const segunda = ditado.iniciar();
  expect((await primeira).tipo).toBe('cancelado');
  await segunda;
  expect(ditado.estado.fase).toBe('pronto');
  expect(eventos.some((e) => e.tipo === 'estado' && e.estado.fase === 'falhou')).toBe(false);
  const { pid } = chamada();
  ditado.desligar();
  await vi.waitFor(() => expect(vivo(pid)).toBe(false));
});
