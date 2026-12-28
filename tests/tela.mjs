// Teste de tela: abre o app de verdade com o Claude Code simulado. Não consome a assinatura.
// Uso: npm run test:tela            (compila antes)
//      node tests/tela.mjs <pasta>  (também salva fotos das telas nessa pasta)
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { abrir, analise, base, chamada, confere, dormir, escolherNaLateral, escolhidoNaLateral, executarTela, instalado, larguraSobrando, pasta, simulador, simular } from './apoio-tela.mjs';
import { CORRIGIDA, EDITADO, geracao, interpretacao, pedido } from './heroi-dj.ts';

// O bloco do topo e o item da lista precisam mostrar o mesmo estado, com ícone, texto e cor.
const estado = () => {
  const topo = document.querySelector('header');
  const item = document.querySelector('nav [aria-current]');
  return {
    estado: topo.dataset.estado,
    texto: topo.querySelector('[role=status]').innerText,
    curto: item.innerText.split('\n').at(-1).trim(),
    icones: [topo, item].every((x) => x.querySelector('svg')),
    mesmaCor: getComputedStyle(topo.querySelector('svg')).color === getComputedStyle(item.querySelector('svg')).color,
    // Só o projeto alterado ganha moldura.
    moldura: getComputedStyle(topo).borderTopColor !== 'rgba(0, 0, 0, 0)',
  };
};
const voltarParaJanela = () => window.dispatchEvent(new Event('focus'));
const marcadas = () => [...document.querySelectorAll('main input[type=radio]:checked')].map((i) => `${i.name}:${i.closest('label').innerText.replace(/\s+/g, ' ')}`);
const podeGerar = () => [...document.querySelectorAll('button')].some((b) => /^Gerar (prompt|de novo)$/.test(b.innerText) && !b.disabled);
const CTRL = 2;

async function rodar() {
  let a = await abrir();
  // O tema é o real do app, então a simulação de tema do teste sai de cena.
  await a.tela(1240, null);
  const escuro = () => matchMedia('(prefers-color-scheme: dark)').matches;
  const fundo = () => getComputedStyle(document.body).backgroundColor;
  await a.ate(() => document.querySelector('form'));
  const [antesEscuro, antesFundo] = [await a.js(escuro), await a.js(fundo)];
  await a.clicar(antesEscuro ? 'Tema claro' : 'Tema escuro');
  await a.ate((v) => matchMedia('(prefers-color-scheme: dark)').matches !== v, antesEscuro);
  assert.notEqual(await a.js(fundo), antesFundo);
  await a.fechar();
  a = await abrir();
  await a.tela(1240, null);
  await a.ate(() => document.querySelector('form'));
  assert.equal(await a.js(escuro), !antesEscuro);
  await a.clicar(antesEscuro ? 'Tema escuro' : 'Tema claro');
  await a.ate((v) => matchMedia('(prefers-color-scheme: dark)').matches === v, antesEscuro);
  confere('botão de tema alterna nos dois sentidos e a escolha fica salva');
  await a.tela(1240, 'light');
  simular({ saida: analise });
  await a.escrever('form input', pasta);
  await a.clicar('Abrir projeto');
  await a.contem('Jogo de torres');
  await a.contem('Análise em dia.');

  const idioma = (valor) => a.js(escolherNaLateral, valor);
  await a.ate(escolhidoNaLateral, 'en');
  for (const largura of [720, 1240]) {
    await a.tela(largura, 'light');
    assert.ok((await a.js(larguraSobrando)) <= 0);
    await a.foto(`idioma-pedido-${largura}`);
  }
  await idioma('pt-BR');
  await a.ate(escolhidoNaLateral, 'pt-BR');
  confere('idioma do prompt: inglês por padrão, com troca ao lado do tema');

  const campo = () => document.querySelector('textarea').value;
  await a.escrever('textarea', 'já estava aqui');
  await a.clicar('Falar');
  await a.contem('O áudio vai para a Anthropic');
  assert.equal(fs.existsSync(path.join(simulador, 'ditado-chamada.json')), false);
  for (const tema of ['dark', 'light']) {
    await a.tela(1240, tema);
    await a.foto(`voz-escolha-${tema}`);
  }
  await a.clicar('Agora não');
  await a.ate(() => !document.querySelector('[role=dialog]'));
  assert.equal((await a.js(() => window.wishPrompt.comecarDitado('claude'))).erro?.tipo, 'ditado');
  assert.equal(fs.existsSync(path.join(simulador, 'ditado-chamada.json')), false);
  confere('voz: na primeira vez explica para onde vai o áudio, e "Agora não" não liga nada');

  const pedir = (o) => navigator.mediaDevices.getUserMedia(o).then((f) => { f.getTracks().forEach((x) => x.stop()); return 'liberou'; }, (e) => e.name);
  assert.deepEqual([await a.js(pedir, { video: true }), await a.js(pedir, { video: true, audio: true }), await a.js(pedir, { audio: true })], ['NotAllowedError', 'NotAllowedError', 'liberou']);
  confere('a câmera continua bloqueada');

  const ditar = (dados) => fs.writeFileSync(path.join(simulador, 'ditado.json'), JSON.stringify(dados));
  const sessao = () => JSON.parse(fs.readFileSync(path.join(simulador, 'ditado-chamada.json'), 'utf8'));
  const morreu = async (pid) => {
    for (let i = 0; i < 40; i++, await dormir(50)) try { process.kill(pid, 0); } catch { return true; }
    return false;
  };
  const falarEm = (v) => {
    const lista = document.querySelector('[role=dialog] select, [name=lingua-da-fala]');
    lista.value = v;
    lista.dispatchEvent(new Event('change', { bubbles: true }));
  };
  const caixa = () => document.querySelector('[name=lingua-da-fala]')?.value;
  assert.equal(await a.js(caixa), undefined, 'sem o sim da pessoa, só aparece o botão de falar');
  const fala = 'cria um hook de debounce no campo de busca e roda o lint antes do commit';
  ditar({ fala, confianca: true });
  await a.clicar('Falar');
  await a.ate(() => document.querySelector('[role=dialog] select')?.options.length === 20);
  await a.js(falarEm, 'pt');
  await a.ate(() => document.querySelector('[role=dialog] select').value === 'pt');
  await a.clicar('Usar o ditado do Claude');
  await a.contem('Ditado do Claude pronto');
  assert.equal(await a.js(caixa), 'pt');
  assert.equal(sessao().ajustes.language, 'pt');
  await a.foto('ditado-pronto');
  await a.clicar('Falar');
  await a.contem('Ouvindo pelo ditado do Claude');
  const vistos = new Set();
  await a.ate((v) => { (window.vistos ??= new Set()).add(document.querySelector('textarea').value); return document.querySelector('textarea').value === v; }, `já estava aqui ${fala}`);
  for (const v of await a.js(() => [...window.vistos])) vistos.add(v);
  assert.ok(vistos.size >= 4, `só ${vistos.size} textos parciais`);
  assert.ok([...vistos].every((v) => `já estava aqui ${fala}`.startsWith(v.trim())));
  assert.equal(await a.js(() => document.querySelector('textarea').readOnly), true);
  for (const [tema, largura] of [['light', 1240], ['dark', 1240], ['light', 720]]) {
    await a.tela(largura, tema);
    assert.ok((await a.js(larguraSobrando)) <= 0);
    await a.foto(`ditado-ouvindo-${tema}-${largura}`);
  }
  await a.tela(1240, 'light');
  await a.clicar('Parar');
  await a.contem('Ditado do Claude pronto');
  assert.equal(await a.js(campo), `já estava aqui ${fala}`);
  assert.ok(await a.js(() => document.activeElement.tagName === 'TEXTAREA' && document.activeElement.selectionStart === document.activeElement.value.length));
  confere('ditado do Claude: as palavras entram no campo enquanto a pessoa fala, e "Parar" fixa o texto');

  await a.clicar('Falar');
  await a.contem('Ouvindo pelo ditado do Claude');
  await dormir(300);
  await a.clicar('Cancelar');
  await a.ate((v) => document.querySelector('textarea').value === v, `já estava aqui ${fala}`);
  await a.contem('Ditado do Claude pronto');
  confere('cancelar o ditado descarta só a fala');

  const primeira = sessao().pid;
  await a.fechar();
  assert.ok(await morreu(primeira));
  ditar({ fala, semMicrofone: true });
  a = await abrir();
  await a.contem('Ditado do Claude pronto');
  assert.equal(await a.js(caixa), 'pt', 'a língua da fala continua salva');
  assert.notEqual(sessao().pid, primeira);
  confere('a escolha fica salva, o Claude Code abre junto com o app e fecha com ele');

  await a.clicar('Falar');
  await a.contem('O Windows bloqueou o microfone');
  await a.ate((v) => document.querySelector('textarea').value === v, `já estava aqui ${fala}`);
  for (const largura of [720, 1240]) {
    await a.tela(largura, 'light');
    assert.ok((await a.js(larguraSobrando)) <= 0);
    await a.foto(`ditado-falhou-${largura}`);
  }
  confere('se o ditado falhar, diz o motivo e o pedido continua como estava');

  const segunda = sessao().pid;
  ditar({ fala });
  // Com o mouse de verdade: a lista abre inteira dentro da janela, com as 20 línguas e a opção de desligar.
  const aberta = () => document.querySelector('[name=lingua-da-fala]').matches(':open');
  const ponto = (v) => { if (!v) document.querySelector('[name=lingua-da-fala]').scrollIntoView({ block: 'center' }); const r = (v ? document.querySelector(`[name=lingua-da-fala] option[value=${v}]`) : document.querySelector('[name=lingua-da-fala]')).getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2, topo: r.top, fim: r.bottom }; };
  assert.equal(await a.js(() => document.querySelectorAll('[name=lingua-da-fala] option').length), 21);
  for (const [largura, altura, tema] of [[720, 560, 'light'], [1240, 900, 'dark'], [1240, 900, 'light']]) {
    await a.tela(largura, tema, altura);
    // Abrir no mesmo instante em que a janela muda de tamanho, o que ninguém faz à mão, às vezes usa a posição antiga.
    await dormir(150);
    const c = await a.js(ponto);
    await a.mouse(c.x, c.y);
    await a.ate(aberta);
    const { topo, fim } = await a.js(ponto, 'pt');
    if (altura === 900) assert.ok(topo > c.y, `com espaço embaixo, a lista abre para baixo: ${topo}, clique em ${c.y}`);
    assert.ok(topo >= 0 && fim <= altura, `a língua atual aparece na lista: ${topo} a ${fim} em ${altura}`);
    assert.ok((await a.js(larguraSobrando)) <= 0);
    await a.foto(`lingua-da-fala-${tema}-${largura}`);
    await a.tecla('Escape', 27);
    await a.ate(() => !document.querySelector('[name=lingua-da-fala]').matches(':open'));
  }
  const meio = await a.js(ponto);
  await a.mouse(meio.x, meio.y);
  await a.ate(aberta);
  await a.js(() => document.querySelector('[name=lingua-da-fala] option[value=en]').scrollIntoView({ block: 'center' }));
  const ingles = await a.js(ponto, 'en');
  await a.mouse(ingles.x, ingles.y);
  await a.ate(() => document.querySelector('[name=lingua-da-fala]').value === 'en');
  assert.ok(await morreu(segunda));
  await a.contem('Ditado do Claude pronto');
  assert.equal(sessao().ajustes.language, 'en');
  confere('trocar a língua falada reabre o ditado nela e fica salvo');
  const terceira = sessao().pid;
  await a.js(falarEm, 'desligar');
  await a.ate(() => !document.querySelector('[name=lingua-da-fala]'));
  assert.ok(await morreu(terceira));
  assert.deepEqual(Object.keys(JSON.parse(fs.readFileSync(path.join(base, 'dados', 'preferencias.json'), 'utf8'))).sort(), ['fala', 'idioma', 'tema']);
  assert.equal((await a.js(() => window.wishPrompt.comecarDitado('claude'))).erro?.tipo, 'ditado');
  confere('desligar o ditado fecha o Claude Code, e ele só volta com outro sim');

  await a.escrever('textarea', pedido);
  simular({ saida: interpretacao });
  await a.tecla('Enter', 13, CTRL);
  await a.contem('Confirme antes de gerar o prompt');

  const centro = await a.js(() => { const lado = document.querySelector('aside').innerText; return document.querySelector('main').innerText.replace(lado, ''); });
  const lateral = await a.js(() => document.querySelector('aside').innerText);
  for (const { texto_no_prompt } of interpretacao.ajustes) assert.ok(centro.includes(texto_no_prompt) && !lateral.includes(texto_no_prompt));
  assert.ok(lateral.includes(interpretacao.avisos[0]) && !centro.includes(interpretacao.avisos[0]));
  confere('herói DJ: 2 ajustes no centro e 1 aviso na lateral');
  assert.deepEqual(await a.js(marcadas), []);
  assert.ok(centro.includes('0 de 9 respondidas'));
  // Sem escolha, a pessoa vê o tipo que a IA descobriu.
  assert.ok(centro.includes('Tipo: Código (automático)'));
  confere('nada vem marcado');
  await a.foto('1-nada-respondido');

  const tentarBurlar = async (falta) => {
    fs.rmSync(chamada, { force: true });
    assert.equal(await a.js(podeGerar), false);
    await a.tecla('Enter', 13, CTRL);
    const r = await a.js((p) => window.wishPrompt.gerar(p), pasta);
    assert.equal(r.erro?.tipo, 'pendencia');
    assert.ok(r.erro.mensagem.includes(falta), r.erro.mensagem);
    assert.equal(fs.existsSync(chamada), false);
  };
  await tentarBurlar('as perguntas 1, 2 e 3');
  confere('bloqueio no botão, no Ctrl+Enter e na chamada direta');

  await a.js(() => document.querySelector('input[name=p1]').focus());
  await a.tecla(' ', 32, 0, ' ');
  await a.tecla('ArrowRight', 39);
  await a.ate((m) => document.querySelectorAll('input[name=p1]')[m].checked, 1);
  const foco = await a.js(() => { const l = document.activeElement.closest('label'); return { contorno: getComputedStyle(l).outlineStyle, sinal: l.innerText.includes('✓') }; });
  assert.deepEqual(foco, { contorno: 'solid', sinal: true });
  await a.tecla('Tab', 9);
  assert.equal(await a.js(() => document.activeElement.name), 'p2');
  confere('teclado: espaço, setas e Tab, com foco visível e sinal na escolhida');

  await a.marcar('p2', 2);
  await a.ate(() => document.activeElement.id === 'livre-p2');
  await a.marcar('p3', 0);
  await a.marcar('s3', 1);
  await a.marcar('s4', 2);
  assert.equal(await a.ate(() => document.querySelector('#livre-s4')?.value), interpretacao.premissas[3].texto);
  await a.escrever('#livre-s4', CORRIGIDA);
  await a.marcar('a1', 1);
  await a.contem('Falta escrever o texto da pergunta 2; responder as premissas 1 e 2; responder o ajuste 2.');
  confere('Outra vazia não conta e o rodapé diz o que falta');
  await a.foto('2-parcial');

  const antes = await a.js(marcadas);
  await a.fechar();
  a = await abrir();
  await a.contem('Confirme antes de gerar o prompt');
  assert.deepEqual(await a.js(marcadas), antes);
  assert.equal(await a.js(() => document.querySelector('#livre-s4').value), CORRIGIDA);
  confere('fechar e abrir no meio das respostas não perde nada');

  await a.escrever('#livre-p2', 'Um sapo taiko');
  await a.clicar('Confirmar as restantes (2)');
  assert.deepEqual((await a.js(marcadas)).filter((m) => m.startsWith('s')).map((m) => m.slice(0, 5)), ['s1:✓ ', 's2:✓ ', 's3:✓ ', 's4:✓ ']);
  assert.ok((await a.js(marcadas)).includes('s3:✓ Não'));
  await tentarBurlar('o ajuste 2');
  await a.clicar('Incluir os restantes (1)');
  assert.ok((await a.js(marcadas)).includes('a1:✓ Não incluir'));
  await a.marcar('a2', 2);
  await a.escrever('#livre-a2', ' ');
  await tentarBurlar('escrever o texto do ajuste 2');
  await a.escrever('#livre-a2', EDITADO);
  await a.contem('9 de 9 respondidas');
  confere('confirmar e incluir as restantes mantêm recusas; ajuste vazio bloqueia');
  await a.foto('3-completo');
  for (const [largura, tema] of [[760, 'light'], [1240, 'dark']]) {
    await a.tela(largura, tema);
    assert.ok((await a.js(larguraSobrando)) <= 0, `rolagem horizontal em ${largura}`);
    await a.foto(`4-completo-${largura}-${tema}`);
  }
  await a.tela(1240, 'light');

  simular({ cenario: 'preso' });
  await a.tecla('Enter', 13, CTRL);
  await a.clicar('Cancelar');
  await a.contem('9 de 9 respondidas');
  simular({ cenario: 'rede' });
  await a.clicar('Gerar prompt');
  await a.ate(() => document.querySelector('[role=alert]'));
  await a.contem('9 de 9 respondidas');
  assert.equal(await a.js(podeGerar), true);
  confere('cancelar e erro de rede preservam as respostas');

  const extra = { id: 'z', texto: 'O sapo tem som próprio?', opcoes: ['Sim', 'Não'], recomendada: 0, motivo: 'reforça o tema.' };
  simular({ saida: { ...geracao, partes: [], nova_pergunta: extra } });
  await a.clicar('Gerar prompt');
  await a.contem('Suas respostas criaram mais uma dúvida');
  await a.contem('9 de 10 respondidas');
  assert.equal(await a.js(() => document.querySelectorAll('main fieldset').length), 1);
  await a.foto('5-pergunta-extra');
  await a.marcar('x1', 0);
  simular({ saida: geracao });
  await a.clicar('Gerar prompt');
  await a.contem('Effort sugerido');
  const prompt = await a.js(() => document.querySelector('main textarea').value);
  assert.ok(prompt.includes(EDITADO) && !prompt.includes('Benjamin') && !prompt.includes(geracao.partes[2].texto));
  assert.ok(fs.readFileSync(chamada, 'utf8').includes(CORRIGIDA));
  confere('rodada extra única; ajuste editado entra com o texto do usuário e o recusado não');
  assert.deepEqual(await a.js(() => [...document.querySelectorAll('aside details')].map((d) => [d.querySelector('summary').innerText, d.open])), [['Perguntas (4)', false], ['Premissas (4)', false], ['Ajustes propostos (2)', false]]);
  await a.js(() => document.querySelectorAll('aside details').forEach((d) => { d.open = true; }));
  const respondidos = await a.js(() => document.querySelector('aside').innerText);
  for (const t of ['Um sapo taiko', `Corrigida: ${CORRIGIDA}`, 'Não incluído', `Editado: ${EDITADO}`]) assert.ok(respondidos.includes(t), t);
  confere('depois de gerar, itens recolhidos na lateral com a resposta');
  await a.foto('6-resultado');

  await a.escrever('main textarea', 'meu texto');
  await a.clicar('Mudar respostas');
  await a.contem('10 de 10 respondidas');
  await a.marcar('p1', 0);
  await a.clicar('Voltar ao prompt');
  await a.contem('Prompt desatualizado.');
  await a.foto('7-desatualizado');
  fs.rmSync(chamada);
  await a.clicar('Gerar de novo');
  await a.contem('Gerar uma nova versão?');
  assert.equal(fs.existsSync(chamada), false);
  await a.clicar('Manter o meu texto');
  assert.equal(await a.js(() => document.querySelector('main textarea').value), 'meu texto');
  await a.clicar('Gerar de novo');
  await a.clicar('Gerar nova versão');
  await a.ate(() => document.querySelector('main textarea')?.value.includes('sapo taiko'));
  assert.ok(!(await a.texto()).includes('Prompt desatualizado.'));
  confere('mudar resposta marca como desatualizado e não apaga edição sem confirmar');

  // Os dois botões agem direto. Nada se perde: o pedido anterior fica no histórico.
  const cores = await a.js(() => ['Novo', 'Editar meu prompt'].map((n) => getComputedStyle([...document.querySelectorAll('main button')].find((b) => b.innerText === n)).color));
  assert.notEqual(cores[0], cores[1]);
  assert.equal(await a.js(() => document.querySelectorAll('main select').length), 0);
  const [novo, editar] = await a.js(() => ['Novo', 'Editar meu prompt'].map((n) => [...document.querySelectorAll('main button')].find((b) => b.innerText === n).getBoundingClientRect().toJSON()));
  assert.ok(novo.bottom < editar.top && novo.left === editar.left && novo.width === editar.width, 'Novo em cima e Editar embaixo, com a mesma largura');
  const alinhado = await a.js(() => {
    const campo = document.querySelector('main textarea');
    const faixa = document.createRange();
    faixa.selectNodeContents(document.querySelector('[data-effort]'));
    return Math.round(faixa.getBoundingClientRect().right - (campo.getBoundingClientRect().right - parseFloat(getComputedStyle(campo).paddingRight)));
  });
  assert.equal(alinhado, 0, 'o effort termina junto com o texto do prompt');
  await a.clicar('Editar meu prompt');
  assert.equal(await a.ate(() => document.querySelector('main textarea')?.value), pedido);
  const guardado = fs.readdirSync(path.join(base, 'dados', 'pedidos')).find((f) => f.endsWith('.historico.jsonl'));
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(base, 'dados', 'pedidos', guardado), 'utf8')).versoes.map((v) => v.texto === 'meu texto'), [true, false]);
  await a.ate(() => document.querySelector('[aria-label="Pedidos recentes"] button'));
  await a.foto('8-recentes');
  await a.tela(1240, 'dark');
  await a.foto('8-recentes-escuro');
  await a.tela(1240, 'light');
  await a.contem('O pedido anterior está no histórico.');
  confere('editar o pedido mantém o texto, guarda as duas versões e mostra o pedido nos recentes');

  simular({ saida: { ...interpretacao, perguntas: [], premissas: [], ajustes: [], avisos: [] }, geracao: { ...geracao, partes: [{ texto: 'Crie o herói direto.', origens: ['pedido'] }] } });
  await a.clicar('Traduzir');
  await a.ate(() => document.querySelector('main textarea')?.value === 'Crie o herói direto.');
  confere('sem nada para decidir, a geração começa sozinha');

  await idioma('en');
  await a.contem('Este prompt está em português do Brasil, e você escolheu inglês.');
  for (const [largura, tema] of [[720, 'light'], [1240, 'dark'], [1240, 'light']]) {
    await a.tela(largura, tema);
    assert.ok((await a.js(larguraSobrando)) <= 0);
    await a.foto(`idioma-trocado-${largura}-${tema}`);
  }
  simular({ saida: { ...geracao, destino: 'externo', partes: [{ texto: 'Create the hero like docs/b.png.', origens: ['pedido'] }], imagens: ['docs/Folha 1.png', 'docs/nao-existe.png'] } });
  await a.clicar('Gerar em inglês');
  await a.ate(() => document.querySelector('main textarea')?.value === 'Create the hero like docs/b.png.');
  assert.ok(!(await a.texto()).includes('Este prompt está em'));
  assert.ok(fs.readFileSync(chamada, 'utf8').includes('O texto das partes é em inglês.'));
  assert.equal((await a.js(() => window.wishPrompt.mudarIdioma('xx').catch(() => null)))?.erro?.tipo, 'outro');
  assert.equal(await a.js(() => window.wishPrompt.idioma().then((r) => r.dados)), 'en');
  confere('trocar o idioma depois de gerar oferece gerar de novo no idioma escolhido');

  // Copiar, arrastar e abrir a pasta mexem na área de trabalho de quem roda o teste, então aqui só valem as recusas.
  const quadro = () => document.querySelector('[aria-labelledby=titulo-imagens]')?.innerText ?? '';
  await a.contem('Imagens para anexar');
  assert.ok((await a.texto()).includes('Para colar em outra ferramenta') && !(await a.texto()).includes('Effort sugerido'));
  await a.ate(() => [...document.querySelectorAll('[aria-labelledby=titulo-imagens] img')].filter((i) => i.naturalWidth > 0).length === 2);
  for (const t of ['1. Folha 1.png', '3. b.png', '2 imagens. São cópias']) assert.ok((await a.js(quadro)).includes(t), t);
  assert.ok(!(await a.js(quadro)).includes('nao-existe'));
  for (const [largura, tema] of [[720, 'light'], [1240, 'dark'], [1240, 'light']]) {
    await a.tela(largura, tema);
    await a.clicar('Ver 2 imagens');
    assert.equal(await a.js(() => document.activeElement.id), 'titulo-imagens');
    assert.ok((await a.js(larguraSobrando)) <= 0);
    await a.foto(`imagens-${largura}-${tema}`);
  }
  await a.js(() => document.querySelectorAll('[aria-labelledby=titulo-imagens] input')[0].click());
  await a.contem('1 de 2 imagens.');
  await a.foto('imagens-uma-fora');
  await a.js(() => document.querySelectorAll('[aria-labelledby=titulo-imagens] input')[1].click());
  await a.contem('0 de 2 imagens.');
  assert.deepEqual(await a.js(() => [...document.querySelectorAll('button')].filter((b) => /^(Copiar imagens|Abrir pasta com as cópias)$/.test(b.innerText)).map((b) => [b.innerText, b.disabled])), [['Copiar imagens', true], ['Abrir pasta com as cópias', true]]);
  const recusa = (numeros) => a.js(async (p, n) => [(await window.wishPrompt.arrastarImagens(p, n)).erro?.tipo, (await window.wishPrompt.copiarImagens(p, n)).erro?.tipo].join(), pasta, numeros);
  assert.deepEqual([await recusa([]), await recusa([2, 99]), await recusa('1')], ['imagens,imagens', 'imagens,imagens', 'outro,outro']);
  assert.equal(fs.existsSync(path.join(base, 'dados', 'anexos')), false);
  confere('imagens do prompt: miniaturas, números, desmarcar e recusa do que não está na lista');

  await a.clicar('Histórico');
  await a.contem('Na tela agora.');
  await a.ate(() => document.querySelectorAll('[role=dialog] details').length === 2);
  await a.js(() => { document.querySelectorAll('[role=dialog] details')[1].open = true; });
  await a.contem('meu texto');
  await a.foto('9-historico');
  await a.clicar('Reabrir');
  await a.ate(() => !document.querySelector('[role=dialog]'));
  await a.contem('Mudar respostas');
  assert.ok((await a.js(() => document.querySelector('main textarea').value)).includes('sapo taiko'));
  assert.equal(await a.js(() => document.querySelectorAll('aside details').length), 3);
  await a.clicar('Histórico');
  await a.ate(() => document.querySelectorAll('[role=dialog] details').length === 2);
  await a.js(() => { document.querySelectorAll('[role=dialog] details')[1].open = true; });
  await a.clicar('Excluir');
  await a.contem('Excluir de vez? Não dá para recuperar.');
  await a.clicar('Excluir de vez');
  await a.ate(() => document.querySelectorAll('[role=dialog] details').length === 1);
  await a.clicar('Fechar');
  confere('histórico: versões, reabrir com as respostas e excluir com confirmação');

  await a.clicar('Ver contexto');
  await a.clicar('Compartilhar com outros agentes');
  await a.contem('+ @.wish-prompt/CONTEXTO.md');
  assert.equal(fs.existsSync(path.join(pasta, 'CLAUDE.md')), false);
  await a.clicar('Acrescentar a linha');
  await a.contem('Linha acrescentada ao CLAUDE.md.');
  assert.equal(fs.readFileSync(path.join(pasta, 'CLAUDE.md'), 'utf8'), '@.wish-prompt/CONTEXTO.md\n');
  confere('compartilhar mostra a linha antes de escrever no CLAUDE.md');

  const outra = path.join(base, 'Segundo projeto');
  fs.mkdirSync(outra);
  await a.clicar('Novo projeto');
  await a.contem('Qual projeto vamos usar?');
  simular({ saida: { ...analise, nome: 'Loja de peças' } });
  await a.escrever('form input', outra);
  await a.clicar('Abrir projeto');
  await a.ate(() => document.querySelector('h1')?.innerText === 'Loja de peças');
  await a.ate(() => document.querySelectorAll('nav li').length === 2);
  fs.mkdirSync(path.join(pasta, 'servidor'));
  fs.rmSync(chamada);
  await a.js(() => document.querySelectorAll('nav li')[1].querySelector('button').click());
  await a.contem('O projeto sofreu alterações na estrutura. Recomendamos uma nova análise.');
  assert.ok((await a.js(() => document.querySelector('main textarea').value)).includes('sapo taiko'));
  assert.equal(fs.existsSync(chamada), false);
  await a.foto('11-projeto-mudou');
  for (const largura of [720, 1100, 1360]) {
    await a.tela(largura, 'dark');
    assert.ok((await a.js(larguraSobrando)) <= 0, `rolagem horizontal em ${largura}`);
    await a.foto(`12-barra-${largura}`);
  }
  await a.tela(1240, 'light');
  simular({ saida: analise });
  await a.clicar('Analisar de novo');
  await a.contem('Análise em dia.');
  confere('dois projetos na lista; mudança avisada, sem analisar sozinho, e resolvida em "Analisar de novo"');

  const remover = () => getComputedStyle(document.querySelector('[aria-label="Tirar Loja de peças da lista"]')).opacity;
  assert.equal(await a.js(remover), '0');
  await a.js(() => document.querySelector('[aria-label="Tirar Loja de peças da lista"]').previousElementSibling.focus());
  assert.equal(await a.js(remover), '1');
  await a.js(() => document.querySelector('[aria-label="Tirar Loja de peças da lista"]').click());
  await a.ate(() => document.querySelectorAll('nav li').length === 1);
  assert.ok(fs.existsSync(path.join(outra, '.wish-prompt', 'contexto.json')));
  confere('tirar da lista: o × aparece ao chegar no projeto, e nada dele é apagado');

  const espera = (nome) => a.ate((n) => document.querySelector('header')?.dataset.estado === n, nome);
  const manifesto = path.join(pasta, 'package.json');
  const contextoSalvo = (arquivo) => path.join(pasta, '.wish-prompt', arquivo);
  // 40 arquivos, para uma edição pequena não passar do limite de 20%.
  fs.mkdirSync(path.join(pasta, 'src'));
  for (let i = 0; i < 40; i++) fs.writeFileSync(path.join(pasta, 'src', `${i}.lua`), `print(${i})`);
  fs.writeFileSync(manifesto, JSON.stringify({ dependencies: { react: '^18.0.0' } }));
  await a.js(voltarParaJanela);
  await espera('alterado');
  await a.clicar('Analisar de novo');
  await espera('em_dia');
  fs.rmSync(chamada);
  for (let i = 0; i < 12; i++) fs.writeFileSync(path.join(pasta, 'src', `${i}.lua`), `print("texto ${i}")`);
  fs.mkdirSync(path.join(pasta, 'node_modules', 'x'), { recursive: true });
  fs.writeFileSync(path.join(pasta, 'node_modules', 'x', 'package.json'), '{}');
  await a.js(voltarParaJanela);
  await a.contem('12 arquivos editados desde a análise.');
  assert.deepEqual(await a.js(estado), { estado: 'em_dia', texto: 'Análise em dia. 12 arquivos editados desde a análise.', curto: 'Análise em dia', icones: true, mesmaCor: true, moldura: false });
  confere('verde: edições comuns e node_modules não mudam o estado');
  const fotos = async (nome) => { for (const [largura, tema] of [[1360, 'dark'], [1360, 'light'], [720, 'light']]) { await a.tela(largura, tema); assert.ok((await a.js(larguraSobrando)) <= 0); await a.foto(`${nome}-${largura}-${tema}`); } };
  await fotos('estado-1-verde');

  fs.mkdirSync(path.join(pasta, 'cliente'));
  fs.writeFileSync(manifesto, JSON.stringify({ dependencies: { react: '^18.0.0', zod: '^4.0.0' } }));
  await a.js(voltarParaJanela);
  await espera('alterado');
  assert.deepEqual(await a.js(estado), { estado: 'alterado', texto: 'O projeto sofreu alterações na estrutura. Recomendamos uma nova análise.', curto: 'Projeto alterado', icones: true, mesmaCor: true, moldura: true });
  await fotos('estado-2-vermelho');
  await a.tela(1360, 'light');
  await a.clicar('Ver o que mudou');
  await a.ate(() => document.querySelector('[role=dialog] li'));
  assert.deepEqual(await a.js(() => [...document.querySelectorAll('[role=dialog] li')].map((l) => l.innerText)), ['Criada: cliente', 'Adicionada: zod ^4.0.0 (package.json)']);
  await a.foto('estado-2-vermelho-lista');
  await a.clicar('Fechar');
  assert.equal(fs.existsSync(chamada), false);
  confere('vermelho: pasta e dependência novas, listadas exatamente, sem chamar o Claude');

  await a.clicar('Novo');
  await a.ate(() => document.querySelector('main textarea')?.value === '');
  await a.escrever('main textarea', pedido);
  simular({ saida: { ...interpretacao, premissas: [], ajustes: [] } });
  await a.clicar('Traduzir');
  await a.contem('Confirme antes de gerar o prompt');
  assert.equal((await a.js(estado)).estado, 'alterado');
  assert.ok(await a.js(() => document.querySelector('main section').getBoundingClientRect().bottom < innerHeight));
  confere('vermelho não impede traduzir, continua visível e não empurra o pedido');

  for (const cenario of ['rede', 'preso']) {
    simular({ cenario });
    await a.clicar('Analisar de novo');
    if (cenario === 'preso') await a.clicar('Cancelar');
    await a.ate(() => document.querySelector('[aria-label="Fechar aviso"]'));
    await a.js(() => document.querySelector('[aria-label="Fechar aviso"]').click());
    assert.equal((await a.js(estado)).estado, 'alterado');
  }
  confere('análise com erro ou cancelada mantém o vermelho');

  fs.writeFileSync(contextoSalvo('CONTEXTO.md'), 'minha correção');
  simular({ saida: analise });
  await a.clicar('Analisar de novo');
  await a.contem('A nova análise difere do contexto que você corrigiu');
  await a.clicar('Manter o meu texto');
  await espera('em_dia');
  assert.equal(fs.readFileSync(contextoSalvo('CONTEXTO.md'), 'utf8'), 'minha correção');
  confere('nova análise mostra a diferença, preserva a correção e volta ao verde');

  fs.rmSync(contextoSalvo('fotografia.json'));
  await a.js(voltarParaJanela);
  await espera('sem_base');
  assert.deepEqual(await a.js(estado), { estado: 'sem_base', texto: 'Sem base de comparação. Analise de novo para ativar o aviso. Contexto com suas correções.', curto: 'Sem comparação', icones: true, mesmaCor: true, moldura: false });
  await fotos('estado-3-neutro');
  await a.tela(1240, 'light');
  await a.clicar('Analisar de novo');
  await a.clicar('Manter o meu texto');
  await espera('em_dia');
  confere('neutro: análise antiga não mostra verde e passa a comparar depois de analisar');

  const escondida = `${pasta} movida`;
  fs.renameSync(pasta, escondida);
  await a.js(voltarParaJanela);
  await a.contem('A pasta do projeto não foi encontrada');
  assert.equal((await a.js(estado)).estado, 'ausente');
  assert.ok(!(await a.texto()).includes('sofreu alterações'));
  await a.fechar();
  a = await abrir();
  await a.contem('A pasta do projeto não foi encontrada');
  fs.renameSync(escondida, pasta);
  await a.js(() => document.querySelector('nav li button').click());
  await espera('em_dia');
  assert.ok(!(await a.texto()).includes('não foi encontrada'));
  confere('pasta movida é erro próprio, inclusive ao abrir o app, e some quando ela volta');

  const faixa = () => document.querySelector('section[aria-label="Atualização do app"]')?.innerText ?? '';
  const botaoAtualizar = () => { const b = [...document.querySelectorAll('button')].find((x) => /^(Atualizar agora|Tentar de novo)$/.test(x.innerText)); return b ? !b.disabled : null; };
  assert.equal(await a.js(faixa), '');
  fs.mkdirSync(path.join(instalado, '.nova'), { recursive: true });
  fs.writeFileSync(path.join(instalado, '.nova', 'patch.json'), JSON.stringify({ versao: '99.0.0', arquivos: {} }));
  await a.js(voltarParaJanela);
  await a.contem('Versão 99.0.0 disponível.');
  assert.equal(await a.js(botaoAtualizar), true);
  for (const [tema, largura] of [['light', 1240], ['dark', 1240], ['light', 720]]) {
    await a.tela(largura, tema);
    assert.ok((await a.js(larguraSobrando)) <= 0);
    assert.ok(await a.js(() => document.documentElement.scrollHeight <= innerHeight));
    await a.foto(`atualizacao-${tema}-${largura}`);
  }
  await a.tela(1240, 'light');
  confere('versão nova: alerta aparece ao voltar para a janela, nos dois temas e em 720 px');
  fs.rmSync(contextoSalvo('fotografia.json'));
  await a.js(voltarParaJanela);
  await espera('sem_base');
  simular({ cenario: 'preso' });
  await a.clicar('Analisar de novo');
  await a.contem('Você pode atualizar quando a tarefa atual terminar.');
  assert.equal(await a.js(botaoAtualizar), false);
  assert.equal(await a.js(async () => (await window.wishPrompt.atualizar()).erro?.tipo), 'ocupado');
  await a.clicar('Cancelar');
  await a.contem('Seus pedidos ficam guardados.');
  await a.clicar('Atualizar agora');
  await a.contem('A versão 99.0.0 não entrou. O Windows não deixou abrir a versão nova.');
  assert.equal(await a.js(botaoAtualizar), true);
  confere('não atualiza com chamada em andamento; falha explica o motivo, mantém o app aberto e deixa repetir');
  await a.clicar('Depois');
  await a.ate((f) => !document.querySelector(f), 'section[aria-label="Atualização do app"]');
  await a.fechar();
  a = await abrir();
  await a.contem('Versão 99.0.0 disponível.');
  confere('"Depois" esconde o alerta até abrir o app de novo');

  assert.deepEqual(a.erros, []);
  confere('nenhum erro no console');
  await a.fechar();
}

await executarTela(rodar);
