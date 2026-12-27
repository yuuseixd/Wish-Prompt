import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { lerConfig, PADRAO } from '../src/main/config';
import { salvarAnalise, salvarEdicao } from '../src/main/contexto';
import { avisoPastaAmpla, normalizarPasta } from '../src/main/pasta';
import { Rascunhos } from '../src/main/rascunhos';
import { Tradutor } from '../src/main/tradutor';
import { SEM_PROJETO, type Idioma } from '../src/shared/tipos';
import { diferencas } from '../src/shared/diferencas';
import { analise, erroDe, falso, pastaTemporaria } from './apoio';
import { CORRIGIDA, EDITADO, geracao, interpretacao, pedido, respostas } from './heroi-dj';

afterEach(() => vi.unstubAllEnvs());

/** Projeto com contexto pronto e pedido escrito. */
function preparar() {
  const pasta = pastaTemporaria();
  const dir = pastaTemporaria();
  const contexto = salvarAnalise(pasta, analise);
  const rascunhos = new Rascunhos(dir);
  rascunhos.escreverPedido(pasta, pedido);
  const idioma: { atual: Idioma } = { atual: 'pt-BR' };
  const dicionario = { texto: '# Dicionário\nCausa raiz' };
  return { pasta, dir, contexto, rascunhos, t: new Tradutor(() => falso, () => PADRAO, rascunhos, () => dicionario.texto, () => idioma.atual), dicionario, idioma };
}
function responderCom(saida: unknown) {
  vi.stubEnv('FALSO_CENARIO', 'ok');
  vi.stubEnv('FALSO_SAIDA', JSON.stringify(saida));
}
const chamada = (pasta: string) => JSON.parse(fs.readFileSync(path.join(pasta, 'chamada.json'), 'utf8'));
const chamou = (pasta: string) => fs.existsSync(path.join(pasta, 'chamada.json'));
const opcao = (pasta: string, nome: string) => { const { args } = chamada(pasta); return args[args.indexOf(nome) + 1]; };

describe('fatos do projeto', () => {
  const fatos = [
    { texto: 'A renda sai da função pagarRodada.', arquivo: 'src/renda.lua:12' },
    { texto: 'Veio de fora.', arquivo: '../fora.lua' },
    { texto: 'Não existe.', arquivo: 'src/nada.lua' },
    { texto: 'O limite é 4 jogadores.', arquivo: 'src/renda.lua' },
  ];
  const comFatos = async (extra = {}) => {
    const p = preparar();
    fs.mkdirSync(path.join(p.pasta, 'src'));
    fs.writeFileSync(path.join(p.pasta, 'src/renda.lua'), '');
    responderCom({ ...interpretacao, fatos, ...extra });
    const r = await p.t.interpretar(p.pasta);
    p.rascunhos.responder(p.pasta, respostas);
    return { ...p, r };
  };

  it('o que a primeira etapa viu chega à segunda, com o arquivo, e serve de origem', async () => {
    const { pasta, t, r } = await comFatos();
    expect(r.fatos).toEqual([{ id: 'f1', texto: fatos[0]!.texto, arquivo: 'src/renda.lua' }, { id: 'f2', texto: fatos[3]!.texto, arquivo: 'src/renda.lua' }]);
    const parte = { texto: 'A renda sai de pagarRodada, em src/renda.lua.', origens: ['f1'] };
    responderCom({ ...geracao, partes: [...geracao.partes, parte] });
    expect((await t.gerar(pasta)).versoes[0]!.prompt).toContain(parte.texto);
    expect(chamada(pasta).entrada).toContain('<fatos_do_projeto>\n[f1] A renda sai da função pagarRodada. (src/renda.lua)\n[f2] O limite é 4 jogadores. (src/renda.lua)\n</fatos_do_projeto>');
    expect(chamada(pasta).entrada).not.toMatch(/Veio de fora|Não existe/);
  });

  it('fato descartado não vale como origem', async () => {
    const { pasta, t } = await comFatos();
    responderCom({ ...geracao, partes: [{ texto: 'x', origens: ['f3'] }] });
    expect((await erroDe(() => t.gerar(pasta))).tipo).toBe('sem_origem');
  });

  it('fica fora da interpretação, para uma versão anterior do app ainda abrir o rascunho, e volta do histórico', async () => {
    const { pasta, dir, rascunhos, r } = await comFatos();
    expect(r.interpretacao).not.toHaveProperty('fatos');
    rascunhos.mudarPedido(pasta, false);
    const reaberto = new Rascunhos(dir);
    expect(reaberto.reabrir(pasta, r.id)).toMatchObject({ fatos: r.fatos, entregas: ['codigo'] });
  });

  it.each([['codigo', 4], ['imagem', 3], ['video', 4], ['documento', 4], ['outro', 3]] as const)('filtro de %s leva os %i primeiros fatos e a regra do tipo', async (tipo, quantos) => {
    const muitos = Array.from({ length: 6 }, (_, n) => ({ texto: `Fato ${n + 1}.`, arquivo: 'src/renda.lua' }));
    const { pasta, t, r } = await comFatos({ fatos: muitos, tipos_de_entrega: [tipo] });
    expect(r.entregas).toEqual([tipo]);
    expect(r.fatos!.map((f) => f.texto)).toEqual(muitos.slice(0, quantos).map((f) => f.texto));
    responderCom(geracao);
    await t.gerar(pasta);
    const { textoInstrucoes } = chamada(pasta);
    expect(textoInstrucoes).toContain('TIPO DE ENTREGA\n');
    expect(textoInstrucoes).not.toContain('{{');
    expect(textoInstrucoes.includes('não explique regra do projeto')).toBe(['imagem', 'video'].includes(tipo));
    expect(textoInstrucoes).toContain('Se as respostas mudaram o que vai ser entregue');
  });

  it('a pessoa marca imagem e vídeo: vale por cima da IA nas duas etapas e volta ao automático no pedido novo', async () => {
    const { pasta, rascunhos, t } = preparar();
    fs.writeFileSync(path.join(pasta, 'a.md'), '');
    rascunhos.escolherTipos(pasta, ['imagem', 'video']);
    responderCom({ ...interpretacao, tipos_de_entrega: ['codigo'], fatos: Array.from({ length: 6 }, (_, n) => ({ texto: `F${n}`, arquivo: 'a.md' })) });
    const r = await t.interpretar(pasta);
    expect(chamada(pasta).entrada).toContain('<tipos_escolhidos>\nimagem, video\n</tipos_escolhidos>');
    expect(r).toMatchObject({ entregas: ['imagem', 'video'] });
    expect(r.fatos).toHaveLength(6);
    expect((await erroDe(() => rascunhos.escolherTipos(pasta, ['codigo']))).tipo).toBe('outro');
    rascunhos.responder(pasta, respostas);
    responderCom(geracao);
    await t.gerar(pasta);
    const { textoInstrucoes } = chamada(pasta);
    expect(textoInstrucoes).toMatch(/- imagem: [\s\S]+- vídeo: [\s\S]+Separe no prompt[\s\S]+A pessoa escolheu o tipo/);
    expect(textoInstrucoes).not.toMatch(/- código:|Se as respostas mudaram o que vai/);
    expect(rascunhos.mudarPedido(pasta, true)).toMatchObject({ escolha: ['imagem', 'video'], entregas: undefined, fatos: undefined });
    expect(rascunhos.mudarPedido(pasta, false).escolha).toBeUndefined();
    expect(rascunhos.reabrir(pasta, r.id)).toMatchObject({ escolha: ['imagem', 'video'], entregas: ['imagem', 'video'] });
  });

  it('no automático, a IA pode dizer mais de um tipo, sem repetição, e nada marcado não vai na entrada', async () => {
    const { pasta, r } = await comFatos({ tipos_de_entrega: ['video', 'codigo', 'video'] });
    expect(r.entregas).toEqual(['video', 'codigo']);
    expect(chamada(pasta).entrada).not.toContain('tipos_escolhidos');
  });

  it('pedido antigo, sem fatos, continua gerando', async () => {
    const { pasta, rascunhos, t } = await comFatos();
    rascunhos.gravar(pasta, { fatos: undefined, entregas: undefined });
    responderCom(geracao);
    expect((await t.gerar(pasta)).versoes).toHaveLength(1);
    expect(chamada(pasta).entrada).not.toContain('fatos_do_projeto');
    expect(chamada(pasta).textoInstrucoes).not.toMatch(/TIPO DE ENTREGA|\{\{/);
  });
});

describe('fluxo', () => {
  it('interpreta, espera as respostas e só então gera', async () => {
    const { pasta, rascunhos, t } = preparar();
    responderCom(interpretacao);
    await expect(t.interpretar(pasta)).resolves.toMatchObject({ interpretacao, respostas: {}, versoes: [] });
    expect(chamada(pasta).entrada).toContain(`<pedido_original>\n${pedido}\n</pedido_original>`);
    expect(opcao(pasta, '--tools')).toBe('Read,Glob,Grep');
    expect(opcao(pasta, '--json-schema')).not.toContain('partes');
    fs.rmSync(path.join(pasta, 'chamada.json'));

    responderCom(geracao);
    rascunhos.responder(pasta, { ...respostas, a2: { valor: 'livre', texto: ' ' } });
    expect(await erroDe(() => t.gerar(pasta))).toMatchObject({ tipo: 'pendencia', mensagem: expect.stringContaining('ajuste 2') });
    expect(chamou(pasta)).toBe(false);

    rascunhos.responder(pasta, respostas);
    const { versoes } = await t.gerar(pasta);
    expect(versoes).toHaveLength(1);
    expect(versoes[0]).toMatchObject({ titulo: geracao.titulo, respostas });
    expect(versoes[0]!.prompt).toContain(EDITADO);
    expect(versoes[0]!.prompt).not.toContain('Benjamin');
    expect(chamada(pasta).entrada).toContain(CORRIGIDA);
    expect(opcao(pasta, '--tools')).toBe('Read');
    expect(chamada(pasta).textoInstrucoes).toMatch(/engenheiro de prompts[\s\S]+# Dicionário[\s\S]+Causa raiz/);
  });

  it('gera no idioma escolhido, com os ajustes aprovados traduzidos e o resto em português', async () => {
    const { pasta, rascunhos, t, idioma } = preparar();
    rascunhos.gravar(pasta, { interpretacao, respostas });
    idioma.atual = 'en';
    const partes = [{ texto: 'Create a hero that earns money.', origens: ['pedido'] }, { texto: 'Test the income in co-op with four players.', origens: ['a2'] }];
    responderCom({ ...geracao, partes });
    const { versoes } = await t.gerar(pasta);
    expect(versoes[0]).toMatchObject({ idioma: 'en', titulo: geracao.titulo, prompt: partes.map((p) => p.texto).join('\n\n') });
    const { textoInstrucoes, entrada } = chamada(pasta);
    expect(textoInstrucoes).toContain('O texto das partes é em inglês.');
    expect(textoInstrucoes).toContain('Traduza o texto aprovado para inglês');
    expect(textoInstrucoes).not.toContain('{{');
    expect(entrada).toContain(EDITADO);

    // Ajuste aprovado que não veio traduzido não some em silêncio.
    responderCom({ ...geracao, partes: partes.slice(0, 1) });
    expect(await erroDe(() => t.gerar(pasta))).toMatchObject({ tipo: 'sem_origem', mensagem: expect.stringContaining('deixou de fora um ajuste') });
    expect(rascunhos.ler(pasta).versoes).toHaveLength(1);

    idioma.atual = 'pt-BR';
    responderCom(geracao);
    expect((await t.gerar(pasta)).versoes[1]).toMatchObject({ idioma: 'pt-BR', prompt: expect.stringContaining(EDITADO) });
    expect(chamada(pasta).textoInstrucoes).toContain('O app coloca o texto aprovado.');
  });

  it('não gera sem interpretação', async () => {
    const { pasta, t } = preparar();
    expect((await erroDe(() => t.gerar(pasta))).tipo).toBe('pendencia');
    expect(chamou(pasta)).toBe(false);
  });

  it('gera direto quando não há nada para decidir', async () => {
    const { pasta, t } = preparar();
    responderCom({ ...interpretacao, perguntas: [], premissas: [], ajustes: [] });
    await t.interpretar(pasta);
    responderCom({ ...geracao, partes: [{ texto: 'Crie o herói.', origens: ['pedido'] }] });
    expect((await t.gerar(pasta)).versoes[0]!.prompt).toBe('Crie o herói.');
  });

  it('permite uma única rodada extra', async () => {
    const { pasta, rascunhos, t } = preparar();
    rascunhos.gravar(pasta, { interpretacao, respostas });
    const nova_pergunta = { id: 'z', texto: 'O sapo tem som próprio?', opcoes: ['Sim', 'Não'], recomendada: 0, motivo: 'm' };
    responderCom({ ...geracao, partes: [], nova_pergunta });
    expect((await t.gerar(pasta)).extra?.id).toBe('x1');
    expect((await erroDe(() => t.gerar(pasta))).tipo).toBe('pendencia');

    rascunhos.responder(pasta, { x1: { valor: '0' } });
    expect((await erroDe(() => t.gerar(pasta))).tipo).toBe('resposta_invalida');
    expect(opcao(pasta, '--json-schema')).not.toContain('nova_pergunta');
    responderCom(geracao);
    expect((await t.gerar(pasta)).versoes).toHaveLength(1);
    expect(chamada(pasta).entrada).toContain('[x1] O sapo tem som próprio?\nResposta: Sim');
  });

  it('gerar de novo mantém a versão anterior com a edição feita à mão', async () => {
    const { pasta, rascunhos, t } = preparar();
    rascunhos.gravar(pasta, { interpretacao, respostas });
    responderCom(geracao);
    await t.gerar(pasta);
    rascunhos.editarPrompt(pasta, 'meu texto');
    rascunhos.responder(pasta, { a2: { valor: 'nao' } });
    responderCom({ ...geracao, partes: geracao.partes.slice(0, 2) });
    const { versoes } = await t.gerar(pasta);
    expect(versoes.map((v) => v.texto)).toEqual(['meu texto', expect.not.stringContaining(EDITADO)]);
  });

  it.each(['rede', 'limiteEvento', 'semSaida'])('erro %s preserva as respostas, inclusive no disco', async (cenario) => {
    const { pasta, dir, rascunhos, t } = preparar();
    rascunhos.gravar(pasta, { interpretacao, respostas });
    vi.stubEnv('FALSO_CENARIO', cenario);
    await erroDe(() => t.gerar(pasta));
    expect(new Rascunhos(dir).ler(pasta)).toMatchObject({ pedido, respostas, versoes: [] });
  });

  it('parte sem origem não vira prompt', async () => {
    const { pasta, rascunhos, t } = preparar();
    rascunhos.gravar(pasta, { interpretacao, respostas });
    responderCom({ ...geracao, partes: [...geracao.partes, { texto: 'Escreva testes.', origens: ['s3'] }] });
    expect((await erroDe(() => t.gerar(pasta))).tipo).toBe('sem_origem');
    expect(rascunhos.ler(pasta).versoes).toEqual([]);
  });

  it('usa a correção da pessoa no contexto', async () => {
    const { pasta, contexto, t } = preparar();
    if (contexto.tipo === 'salvo') salvarEdicao(pasta, 'a loja só vende no atacado', contexto.contexto.markdown);
    responderCom(interpretacao);
    await t.interpretar(pasta);
    expect(chamada(pasta).entrada).toContain('<contexto_do_projeto>\na loja só vende no atacado\n</contexto_do_projeto>');
  });

  it('bloqueia envio duplicado e cancela sem perder respostas', async () => {
    const { pasta, rascunhos, t } = preparar();
    rascunhos.gravar(pasta, { interpretacao, respostas });
    vi.stubEnv('FALSO_CENARIO', 'preso');
    const primeiro = erroDe(() => t.gerar(pasta));
    expect((await erroDe(() => t.gerar(pasta))).tipo).toBe('ocupado');
    expect((await erroDe(() => t.exigirLivre())).tipo).toBe('ocupado');
    t.cancelar();
    expect((await primeiro).tipo).toBe('cancelado');
    expect(rascunhos.ler(pasta).respostas).toEqual(respostas);
    responderCom(geracao);
    expect((await t.gerar(pasta)).versoes).toHaveLength(1);
  });

  it('pede contexto antes de traduzir e confirmação antes de analisar pasta ampla', async () => {
    const { t, rascunhos } = preparar();
    const semContexto = pastaTemporaria();
    rascunhos.escreverPedido(semContexto, 'oi');
    expect((await erroDe(() => t.interpretar(semContexto))).tipo).toBe('contexto');
    expect((await erroDe(() => t.analisar(os.homedir(), false))).tipo).toBe('pasta');
  });

  it('usa o dicionário editado já na tradução seguinte', async () => {
    const { pasta, t, dicionario } = preparar();
    responderCom(interpretacao);
    dicionario.texto = '# Dicionário próprio';
    await t.interpretar(pasta);
    expect(chamada(pasta).textoInstrucoes).toContain('# Dicionário próprio');
  });

  it('analisa com esforço alto', async () => {
    const { pasta, t } = preparar();
    responderCom(analise);
    await expect(t.analisar(pasta, false)).resolves.toMatchObject({ tipo: 'salvo' });
    expect(opcao(pasta, '--effort')).toBe('high');
  });
});

describe('Just Prompt, sem projeto', () => {
  const comecar = async () => {
    const p = preparar();
    const dir = pastaTemporaria();
    vi.stubEnv('FALSO_DIR', dir);
    p.rascunhos.escreverPedido(SEM_PROJETO, pedido);
    responderCom({ ...interpretacao, arquivos_relevantes: ['package.json'], fatos: [{ texto: 'inventado', arquivo: 'package.json' }] });
    return { ...p, dir, r: await p.t.interpretar(SEM_PROJETO) };
  };

  it('as duas etapas rodam sem contexto, sem ferramentas e em uma pasta vazia, e nada da pasta do app vira fato', async () => {
    const { dir, t, r, rascunhos } = await comecar();
    expect(r.fatos).toEqual([]);
    expect(r.interpretacao!.arquivos_relevantes).toEqual([]);
    expect(chamada(dir).entrada).not.toContain('contexto_do_projeto');
    expect(chamada(dir).entrada).toContain(`<pedido_original>\n${pedido}`);
    expect(chamada(dir).textoInstrucoes).toMatch(/SEM PROJETO[\s\S]+Devolva fatos e arquivos_relevantes vazios/);
    expect(opcao(dir, '--tools')).toBe('');
    rascunhos.responder(SEM_PROJETO, respostas);
    responderCom(geracao);
    expect((await t.gerar(SEM_PROJETO)).versoes).toHaveLength(1);
    expect(opcao(dir, '--tools')).toBe('');
    expect(chamada(dir).textoInstrucoes).toMatch(/SEM PROJETO[\s\S]+"contexto" não vale como origem/);
    expect(chamada(dir).entrada).not.toMatch(/contexto_do_projeto|fatos_do_projeto|arquivos_relevantes/);
  });

  it('trecho que diz vir de um projeto é recusado', async () => {
    const { t, rascunhos } = await comecar();
    rascunhos.responder(SEM_PROJETO, respostas);
    responderCom({ ...geracao, partes: [{ texto: 'Use o banco atual.', origens: ['contexto'] }] });
    expect((await erroDe(() => t.gerar(SEM_PROJETO))).tipo).toBe('sem_origem');
  });

  it('guarda rascunho e histórico próprios, e projeto comum continua sem a regra nova', async () => {
    const { pasta, dir, t, rascunhos } = await comecar();
    rascunhos.mudarPedido(SEM_PROJETO, false);
    expect(rascunhos.historico(SEM_PROJETO).map((h) => h.pedido)).toEqual([pedido]);
    expect(rascunhos.historico(pasta)).toEqual([]);
    responderCom(interpretacao);
    await t.interpretar(pasta);
    expect(chamada(dir).textoInstrucoes).not.toContain('SEM PROJETO');
    expect(opcao(dir, '--tools')).toBe('Read,Glob,Grep');
  });
});

describe('pasta', () => {
  it('aceita aspas, espaços, acentos e barra final', () => {
    const pasta = pastaTemporaria();
    for (const forma of [pasta, `  "${pasta}"  `, `${pasta}\\`, pasta.replaceAll('\\', '/'), pasta.toUpperCase()]) {
      expect(normalizarPasta(forma)).toBe(pasta);
    }
  });

  it('recusa vazio, relativo, inexistente e arquivo', async () => {
    const pasta = pastaTemporaria();
    fs.writeFileSync(path.join(pasta, 'a.txt'), '');
    for (const forma of ['', '""', 'src', 'C:', path.join(pasta, 'nada'), path.join(pasta, 'a.txt')]) {
      expect((await erroDe(() => normalizarPasta(forma))).tipo).toBe('pasta');
    }
  });

  it('avisa em pastas amplas e aceita projetos comuns', () => {
    const casa = 'C:\\Users\\ana';
    const env = { SystemRoot: 'C:\\Windows', ProgramFiles: 'C:\\Program Files' };
    for (const p of ['C:\\', 'D:\\', 'C:\\Users', casa, 'c:\\users\\ANA', `${casa}\\Desktop`, `${casa}\\Downloads`, 'C:\\Windows\\System32']) {
      expect(avisoPastaAmpla(p, casa, env), p).toBeTruthy();
    }
    for (const p of [`${casa}\\Desktop\\loja`, 'D:\\loja', 'C:\\Users\\anabela-app\\x']) expect(avisoPastaAmpla(p, casa, env), p).toBeNull();
  });
});

it('config aceita só valores válidos', () => {
  const arquivo = path.join(pastaTemporaria(), 'config.json');
  expect(lerConfig(arquivo)).toEqual(PADRAO);
  fs.writeFileSync(arquivo, JSON.stringify({ effortTraducao: 'low', minutosTraducao: 10, effortAnalise: 'x', minutosAnalise: -1 }));
  expect(lerConfig(arquivo)).toEqual({ ...PADRAO, effortTraducao: 'low', minutosTraducao: 10 });
});

it('diferenças mostram linhas removidas e novas', () => {
  expect(diferencas('a\nb\nc', 'a\nx\nc')).toEqual([
    { tipo: 'igual', texto: 'a' }, { tipo: 'sai', texto: 'b' }, { tipo: 'entra', texto: 'x' }, { tipo: 'igual', texto: 'c' },
  ]);
});
