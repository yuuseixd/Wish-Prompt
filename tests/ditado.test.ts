import path from 'node:path';
import { expect, it } from 'vitest';
import { cenario, vivo } from './apoio-ditado';

it('mostra as palavras enquanto a pessoa fala e entrega o texto final pelo gancho', async () => {
  const fala = 'cria um hook de debounce no campo de busca';
  const { ditado, eventos, textos, ler } = cenario({ fala });
  await ditado.iniciar();
  expect(ditado.estado).toEqual({ fase: 'pronto', motivo: null });
  await ditado.comecar();
  await expect.poll(() => textos().at(-1), { timeout: 5000 }).toBe(fala);
  expect(new Set(textos()).size).toBeGreaterThan(4);
  expect(textos().every((t) => fala.startsWith(t))).toBe(true);
  expect(await ditado.parar()).toBe(fala);
  expect(eventos.some((e) => e.tipo === 'parou')).toBe(false);
  // O programa simulado grava o registro depois de receber a resposta, e o app não espera por isso.
  const lidos = () => ler('ditado-envios.txt').trim().split('\n');
  await expect.poll(lidos, { timeout: 5000 }).toHaveLength(2);
  const envios = lidos();
  expect(envios[0]).toMatch(/^teste-[0-9a-f]{8} => block$/);
  expect(envios[1]).toBe(`${fala} => block`);
  // Uma segunda fala começa do zero.
  eventos.length = 0;
  await ditado.comecar();
  await expect.poll(() => textos().at(-1), { timeout: 5000 }).toBe(fala);
  expect(await ditado.parar()).toBe(fala);
});

it('abre sem histórico, sem ferramentas, sem configurações do projeto e com bloqueio se o gancho falhar', async () => {
  const { ditado, ler } = cenario({});
  await ditado.iniciar();
  const c = JSON.parse(ler('ditado-chamada.json')) as { args: string[]; ajustes: { hooks: { UserPromptSubmit: { hooks: { url: string; onFailure: string }[] }[] }; voice: object }; pid: number; semHistorico: string; cwd: string };
  expect(c.semHistorico).toBe('1');
  expect(c.args[c.args.indexOf('--tools') + 1]).toBe('');
  expect(c.args[c.args.indexOf('--setting-sources') + 1]).toBe('');
  expect(c.ajustes.voice).toEqual({ enabled: true, mode: 'tap' });
  const [gancho] = c.ajustes.hooks.UserPromptSubmit[0]!.hooks;
  expect(gancho!.onFailure).toBe('block');
  expect(path.basename(c.cwd)).toBe('sessao');
  // Outro programa do computador não consegue falar com o gancho.
  expect((await fetch(gancho!.url, { method: 'POST', body: '{"prompt":"intruso"}' })).status).toBe(403);
  ditado.encerrar();
  await expect.poll(() => vivo(c.pid)).toBe(false);
  await expect(fetch(gancho!.url)).rejects.toThrow();
});

it('ouve na língua que a pessoa escolheu', async () => {
  const { ditado, ler } = cenario({}, 'en');
  await ditado.iniciar();
  expect((JSON.parse(ler('ditado-chamada.json')) as { ajustes: { language: string } }).ajustes.language).toBe('en');
});

it('confirma a confiança só na pasta do app', async () => {
  const { ditado } = cenario({ confianca: true });
  await ditado.iniciar();
  expect(ditado.estado.fase).toBe('pronto');
});

it('fala curta, que o Claude não envia sozinho, também chega', async () => {
  const { ditado, textos } = cenario({ fala: 'corrige isso' });
  await ditado.comecar();
  await expect.poll(() => textos().at(-1), { timeout: 5000 }).toBe('corrige isso');
  expect(await ditado.parar()).toBe('corrige isso');
});

it('funciona quando o Claude Code desenha o campo com ">", como no app aberto pelo ícone', async () => {
  const { ditado, textos, ler } = cenario({ fala: 'se x > 3 mostra o erro', confianca: true, ponteiro: '>' });
  await ditado.comecar();
  await expect.poll(() => textos().at(-1), { timeout: 5000 }).toBe('se x > 3 mostra o erro');
  expect(await ditado.parar()).toBe('se x > 3 mostra o erro');
  // E o terminal é sempre o mesmo, não importa de onde o app foi aberto.
  expect((JSON.parse(ler('ditado-chamada.json')) as { term: string }).term).toBe('xterm-256color');
});
