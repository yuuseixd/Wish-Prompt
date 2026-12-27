import { expect, it } from 'vitest';
import { erroDe } from './apoio';
import { cenario, ligado } from './apoio-ditado';

it('gancho que não responde impede o ditado de ficar pronto, e "Falar" tenta abrir de novo', async () => {
  const { ditado, mudar } = cenario({ semGancho: true });
  const erro = await erroDe(() => ditado.iniciar());
  expect(erro).toMatchObject({ tipo: 'ditado', mensagem: 'O gancho que entrega o texto ao app não respondeu.' });
  expect(ditado.estado.fase).toBe('falhou');
  mudar({ fala: 'agora vai' });
  await ditado.comecar();
  expect(ligado(ditado)).toBe(true);
}, 30_000);

it('quando o ditado para sozinho, avisa o motivo e não perde o que já foi dito', async () => {
  const { ditado, eventos } = cenario({ fala: 'faz o deploy da branch', paraSozinho: true });
  await ditado.comecar();
  await expect.poll(() => eventos.find((e) => e.tipo === 'parou'), { timeout: 5000 }).toEqual({ tipo: 'parou', motivo: 'A conexão com o serviço de voz caiu.' });
  expect(await ditado.parar()).toBe('faz o deploy da branch');
});

it('microfone bloqueado e silêncio têm erro próprio', async () => {
  const a = cenario({ semMicrofone: true });
  expect((await erroDe(() => a.ditado.comecar())).mensagem).toContain('O Windows bloqueou o microfone');
  a.mudar({});
  const b = cenario({ fala: '' });
  await b.ditado.comecar();
  expect((await erroDe(() => b.ditado.parar())).tipo).toBe('sem_fala');
});

it('cancelar desliga o microfone, descarta a fala e deixa pronto para a próxima', async () => {
  const { ditado, textos, ler } = cenario({ fala: 'isto não deve chegar em lugar nenhum' });
  await ditado.comecar();
  await expect.poll(() => textos().length, { timeout: 5000 }).toBeGreaterThan(2);
  await ditado.cancelar();
  expect(ditado.estado.fase).toBe('pronto');
  expect(ler('ditado-envios.txt')).not.toContain('isto');
  await ditado.comecar();
});

it('cancelar antes de o microfone ligar impede que ele ligue depois', async () => {
  const { ditado, textos, eventos } = cenario({ fala: 'ninguém pode ouvir isto' });
  const comeco = erroDe(() => ditado.comecar());
  await ditado.cancelar();
  expect((await comeco).tipo).toBe('cancelado');
  await ditado.iniciar();
  for (const espera of [0, 15, 40]) {
    const depois = ditado.comecar().catch(() => undefined);
    await new Promise((r) => setTimeout(r, espera));
    await ditado.cancelar();
    await depois;
    eventos.length = 0;
    await new Promise((r) => setTimeout(r, 250));
    expect(textos()).toEqual([]);
    expect(ligado(ditado)).toBe(false);
  }
  expect(eventos.some((e) => e.tipo === 'parou')).toBe(false);
  await ditado.comecar();
  expect(ligado(ditado)).toBe(true);
});

it('desligar enquanto abre não vira falha e não derruba a abertura seguinte', async () => {
  const { ditado, eventos } = cenario({ fala: 'oi' });
  const primeira = erroDe(() => ditado.iniciar());
  await new Promise((r) => setTimeout(r, 300));
  ditado.desligar();
  const segunda = ditado.iniciar();
  expect((await primeira).tipo).toBe('cancelado');
  await segunda;
  expect(ditado.estado.fase).toBe('pronto');
  expect(eventos.some((e) => e.tipo === 'estado' && e.estado.fase === 'falhou')).toBe(false);
});
