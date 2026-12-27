// Teste de tela do ChatGPT, com o Codex simulado. Não abre o navegador nem mexe em conta real.
// Uso: igual ao tela.mjs. Pode rodar ao mesmo tempo que os outros.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { abrir, analise, chamada, confere, dormir, escolherNaLateral, escolhidoNaLateral, executarTela, larguraSobrando, pasta, preferencias, simulador, simular } from './apoio-tela.mjs';

const contaClaude = (quem) => fs.writeFileSync(path.join(simulador, 'conta.json'), JSON.stringify(quem));
const contaChatgpt = (quem) => fs.writeFileSync(path.join(simulador, 'conta-chatgpt.json'), JSON.stringify(quem));
const navegador = (resposta) => fs.writeFileSync(path.join(simulador, 'navegador'), resposta);
const doCodex = path.join(simulador, 'chamada-codex.json');
const interpretacao = {
  entendimento: 'você quer que um clique salve uma vez só.',
  perguntas: [{ id: 'q', texto: 'Onde acontece?', opcoes: ['Na tela de perfil', 'Em todo formulário'], recomendada: 1, motivo: 'o botão é compartilhado.' }],
  premissas: [], ajustes: [{ id: 'q', texto_no_prompt: 'Explique a causa antes de corrigir.', motivo: 'o defeito é intermitente.', recomendado: true, risco: null }], avisos: [], arquivos_relevantes: [],
};
const geracao = { destino: 'agente', titulo: 'Salvar uma vez', partes: [{ texto: 'Fix the button that saves twice.', origens: ['pedido'] }, { texto: 'Explain the cause first.', origens: ['a1'] }], termos_usados: [], effort_sugerido: 'medium', imagens: [] };

const morreu = async (pid) => {
  for (const fim = Date.now() + 8000; Date.now() < fim; await dormir(50)) try { process.kill(pid, 0); } catch { return true; }
  return false;
};

/** A página faz os dois lados da chamada: o app oferece, e aqui se responde. Só entra o microfone falso do Chromium. */
async function ditado(a, fotos) {
  const oferta = path.join(simulador, 'oferta.sdp');
  const anotado = () => JSON.parse(fs.readFileSync(path.join(simulador, 'ditado-gpt-chamada.json'), 'utf8'));
  fs.writeFileSync(path.join(simulador, 'ditado-gpt.json'), JSON.stringify({ naTela: true, palavras: [' Apague', ' os', ' antigos', ' .'], depois: [' E', ' deixe', ' azul'] }));
  await a.js(() => {
    const abrir = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    navigator.mediaDevices.getUserMedia = async (p) => (window.fluxoDoTeste = await abrir(p));
  });
  const microfone = () => a.js(() => window.fluxoDoTeste.getTracks().map((t) => t.readyState).join());
  const atender = async () => {
    for (const fim = Date.now() + 10_000; !fs.existsSync(oferta) && Date.now() < fim; ) await dormir(30);
    const resposta = await a.js(async (sdp) => {
      const pc = (window.outroLado = new RTCPeerConnection());
      window.ouvido = 0;
      pc.ontrack = ({ streams: [fluxo] }) => {
        const contexto = new AudioContext();
        const medidor = contexto.createAnalyser();
        const som = new Audio();
        som.muted = true;
        som.srcObject = fluxo;
        contexto.createMediaStreamSource(fluxo).connect(medidor);
        const onda = new Float32Array(medidor.fftSize);
        setInterval(() => { medidor.getFloatTimeDomainData(onda); window.ouvido = Math.max(window.ouvido, ...onda); }, 50);
      };
      await pc.setRemoteDescription({ type: 'offer', sdp });
      await pc.setLocalDescription(await pc.createAnswer());
      await new Promise((r) => { if (pc.iceGatheringState === 'complete') r(); else { pc.onicegatheringstatechange = () => pc.iceGatheringState === 'complete' && r(); setTimeout(r, 1000); } });
      return pc.localDescription.sdp;
    }, fs.readFileSync(oferta, 'utf8'));
    fs.rmSync(oferta);
    fs.writeFileSync(path.join(simulador, 'resposta.sdp'), resposta);
  };
  await a.escrever('textarea', 'antes');
  await a.clicar('Falar');
  await a.contem('O áudio vai para a OpenAI');
  assert.ok(!(await a.texto()).includes('Anthropic'));
  await fotos('gpt-voz-escolha');
  await a.clicar('Usar o ditado do ChatGPT');
  await a.contem('Ditado do ChatGPT pronto');
  assert.ok(!(await a.texto()).includes('Ditado do Claude'));
  assert.equal(fs.existsSync(path.join(simulador, 'ditado-chamada.json')), false, 'o ditado do Claude não pode abrir');
  assert.deepEqual(await a.js(() => [...document.querySelectorAll('[name=lingua-da-fala] option')].map((o) => o.text)), ['Automática', 'Desligar o ditado']);
  await fotos('gpt-voz-pronta');
  await a.clicar('Falar');
  await atender();
  await a.contem('Ouvindo pelo ditado do ChatGPT');
  await a.ate((v) => document.querySelector('textarea').value === v, 'antes Apague os antigos. E deixe azul');
  assert.equal(await microfone(), 'live');
  await a.ate(() => window.ouvido > 0.01);
  await a.foto('gpt-ouvindo');
  await a.clicar('Parar');
  await dormir(100);
  assert.equal(await microfone(), 'ended', 'o microfone desliga no clique, antes de o texto fechar');
  await a.contem('Falar');
  await a.ate((v) => { const c = document.querySelector('textarea'); return !c.readOnly && c.value === v; }, 'antes Apague os antigos. E deixe azul');
  assert.equal(await a.js(() => document.querySelectorAll('audio').length), 0);
  fs.rmSync(path.join(simulador, 'resposta.sdp'));
  confere('ditado do ChatGPT: palavras ao vivo, segue depois da pausa, descarta a resposta do modelo e solta o microfone');

  await a.clicar('Falar');
  await a.contem('Ligando o microfone');
  await a.clicar('Cancelar');
  await a.contem('Ditado do ChatGPT pronto');
  await a.ate(() => window.fluxoDoTeste.getTracks().every((t) => t.readyState === 'ended'));
  fs.rmSync(oferta, { force: true });
  confere('cancelar enquanto liga solta o microfone');

  if (!process.env.TESTE_CODEX) {
    // O serviço recusa ao abrir: a tela diz o motivo e solta o microfone.
    fs.writeFileSync(path.join(simulador, 'ditado-gpt.json'), JSON.stringify({ erro: 'You have reached your limit' }));
    await a.clicar('Falar');
    await a.contem('O Codex respondeu: You have reached your limit');
    await a.ate(() => window.fluxoDoTeste.getTracks().every((t) => t.readyState === 'ended'));
    await fotos('gpt-voz-recusada');
  }
  if (process.env.TESTE_CODEX) {
    const pedidos = fs.readFileSync(path.join(simulador, 'servidor.txt'), 'utf8');
    assert.ok(pedidos.includes('POST /v1/live') && !pedidos.includes('/responses'), pedidos);
    return confere('Codex real: a tarefa que o modelo pede é interrompida antes de sair qualquer pedido');
  }
  const { pid } = anotado();
  fs.writeFileSync(path.join(simulador, 'ditado.json'), JSON.stringify({ fala: 'oi' }));
  await a.js(escolherNaLateral, 'claude', 'ia');
  await a.comIa('claude');
  await a.contem('Ditado do Claude pronto');
  assert.ok(await morreu(pid));
  await a.js(escolherNaLateral, 'chatgpt', 'ia');
  await a.comIa('chatgpt');
  await a.contem('Ditado do ChatGPT pronto');
  assert.ok(await morreu(JSON.parse(fs.readFileSync(path.join(simulador, 'ditado-chamada.json'), 'utf8')).pid));
  confere('o ditado troca junto com a IA, e só um fica aberto');
}

/** Lateral: troca de IA, conta de cada uma e a lista de idiomas, que flutua sem mexer no resto. */
async function seletores(a, fotos) {
  await a.contem('Conectada');
  const campo = 'nav button[aria-expanded]';
  const medir = () => a.js((c) => {
    const r = (e) => e.getBoundingClientRect().toJSON();
    const n = document.querySelector('nav');
    const lista = document.querySelector('[popover]');
    return { campo: r(document.querySelector(c)), lista: r(lista), rola: lista.scrollHeight > lista.clientHeight, altura: n.scrollHeight, topo: n.scrollTop, resto: [...n.querySelectorAll('button')].filter((b) => !lista.contains(b)).map((b) => r(b).top) };
  }, campo);
  await fotos('lateral');
  for (const [largura, altura] of [[1240, 900], [720, 560], [1240, 560]]) {
    await a.tela(largura, 'light', altura);
    const antes = await medir();
    await a.js((c) => { const b = document.querySelector(c); b.focus(); b.click(); }, campo);
    await a.ate((c) => document.querySelector(c).ariaExpanded === 'true', campo);
    const depois = await medir();
    assert.deepEqual([depois.altura, depois.topo, depois.resto], [antes.altura, antes.topo, antes.resto], 'abrir a lista não empurra nem rola a lateral');
    assert.ok(depois.lista.top >= depois.campo.bottom && depois.lista.bottom <= altura, `a lista abre inteira para baixo: ${JSON.stringify([depois.campo, depois.lista, altura])}`);
    assert.equal(depois.lista.width, depois.campo.width);
    assert.equal(depois.rola, false);
    await a.foto(`idioma-aberto-${largura}x${altura}`);
    await a.mouse(largura - 60, altura - 40);
    await a.ate((c) => document.querySelector(c).ariaExpanded === 'false', campo);
  }
  const fim = await a.js(() => { const n = document.querySelector('nav'); n.scrollTo(0, n.scrollHeight); return innerHeight - [...n.querySelectorAll('button')].at(-1).getBoundingClientRect().bottom; });
  assert.ok(fim >= 0, 'em janela baixa, o fim da lateral continua ao alcance');
  await a.tela(1240, 'dark');
  await a.js((c) => { const b = document.querySelector(c); b.focus(); b.click(); }, campo);
  await a.ate(() => document.querySelector('nav input[name=idioma]').checkVisibility());
  await a.foto('idioma-aberto-escuro');
  // A escolhida se distingue sem depender só da cor do texto.
  assert.ok(await a.js(() => { const bola = (v) => getComputedStyle(document.querySelector(`nav input[value=${v}] + span`)).boxShadow; return bola('chatgpt') !== bola('claude'); }));
  await a.tela(1240, 'light');
  await a.js(() => document.querySelector('nav input[name=idioma]:checked').focus());
  await a.tecla('ArrowDown', 40);
  await a.ate(escolhidoNaLateral, 'pt-BR');
  assert.equal(await a.js((c) => document.querySelector(c).ariaExpanded, campo), 'true', 'com as setas, a lista continua aberta');
  await a.tecla('ArrowUp', 38);
  await a.ate(escolhidoNaLateral, 'en');
  await a.tecla('Escape', 27);
  await a.ate(() => document.activeElement === document.querySelector('nav button[aria-expanded=false]'));
  await a.js((c) => { const b = document.querySelector(c); b.focus(); b.click(); }, campo);
  await a.ate((c) => document.querySelector(c).ariaExpanded === 'true', campo);
  const clique = await a.js(() => { const c = document.querySelector('nav input[value=fr]').getBoundingClientRect(); return { x: c.x + 30, y: c.y + 20 }; });
  await a.mouse(clique.x, clique.y);
  await a.ate(escolhidoNaLateral, 'fr');
  await a.ate(() => document.querySelector('nav button[aria-expanded=false]'));
  await a.js(escolherNaLateral, 'en');
  await a.clicar('Conta do Claude');
  await a.contem('Conectado com assinatura Max.');
  await a.clicar('Fechar');
  await a.comIa('claude');
  await a.js(escolherNaLateral, 'chatgpt', 'ia');
  await a.comIa('chatgpt');
  await a.ate(() => document.querySelector('nav').innerText.split('Conectada').length === 3);
  await a.clicar('Conta do ChatGPT');
  await a.clicar('Sair da conta');
  await a.clicar('Sair da conta');
  await a.contem('Não conectada');
  contaChatgpt('ok');
  await a.clicar('Verificar de novo');
  await a.contem('Conectada');
  confere('lateral: a lista de idiomas flutua para baixo sem mexer no resto, com teclado e mouse, e cada IA mostra a conta');
}

async function rodar() {
  fs.writeFileSync(path.join(pasta, 'leia.txt'), 'conteúdo');
  simular({ saida: analise });
  contaClaude('deslogado');
  contaChatgpt('deslogado');
  let a = await abrir();
  const fotos = async (nome) => {
    for (const [tema, largura] of [['light', 1240], ['dark', 1240], ['light', 720]]) {
      await a.tela(largura, tema);
      assert.ok((await a.js(larguraSobrando)) <= 0, `${nome} passa da largura em ${largura}`);
      await a.foto(`${nome}-${tema}-${largura}`);
    }
    await a.tela(1240, 'light');
  };
  await a.contem('Entre com a sua conta do Claude');
  await a.clicar('Usar o ChatGPT');
  await a.contem('Entre com a sua conta do ChatGPT');
  assert.ok(!(await a.texto()).includes('Anthropic'));
  assert.equal(fs.existsSync(path.join(simulador, 'login-chatgpt.json')), false);
  await fotos('gpt-entrada');
  confere('quem não tem Claude escolhe o ChatGPT na primeira tela, e nenhum login começa sozinho');

  await a.clicar('Entrar com ChatGPT');
  await a.contem('Termine o login no navegador');
  assert.ok(!(await a.texto()).includes('Usar o Claude'));
  await fotos('gpt-esperando');
  await a.clicar('Cancelar login');
  await a.contem('Entrar com ChatGPT');
  await a.clicar('Entrar com ChatGPT');
  navegador('recusou');
  await a.contem('O login acontece no navegador, no site da OpenAI.');
  assert.ok(!(await a.texto()).includes('claude auth login'));
  await a.clicar('Entrar com ChatGPT');
  navegador('aceitou');
  await a.contem('Conectado com a sua conta do ChatGPT.');
  await a.contem('Qual projeto vamos usar?');
  assert.ok(!(await a.js(() => document.documentElement.outerHTML)).includes('SEGREDO-DO-LOGIN'));
  assert.equal(JSON.parse(fs.readFileSync(path.join(simulador, 'conta.json'), 'utf8')), 'deslogado');
  confere('login do ChatGPT: cancelar, falhar e entrar, sem mexer na conta do Claude');

  await a.escrever('form input', pasta);
  await a.clicar('Abrir projeto');
  await a.contem('Análise em dia.');
  assert.deepEqual(JSON.parse(fs.readFileSync(doCodex, 'utf8')).ferramentas, ['ler', 'listar', 'procurar']);
  await ditado(a, fotos);
  await a.escrever('textarea', 'o botão de salvar às vezes salva duas vezes');
  simular({ saida: interpretacao, geracao });
  await fotos('gpt-pedido');
  await a.clicar('Traduzir');
  await a.contem('Onde acontece?');
  await a.contem('Você decide na língua do seu pedido.');
  await fotos('gpt-perguntas');
  await a.marcar('p1', 0);
  await a.marcar('a1', 0);
  await a.clicar('Gerar prompt');
  await a.ate(() => [...document.querySelectorAll('textarea')].some((t) => t.value === 'Fix the button that saves twice.\n\nExplain the cause first.'));
  await fotos('gpt-prompt');
  const c = JSON.parse(fs.readFileSync(doCodex, 'utf8'));
  assert.deepEqual(c.ferramentas, ['ler']);
  assert.deepEqual(c.leituras, { 'leia.txt': 'conteúdo\n', '.env': 'NEGADO: arquivo protegido.' });
  assert.equal(fs.existsSync(chamada), false, 'o Claude não pode ser chamado');
  confere('análise, perguntas e prompt saem pelo ChatGPT, e o Claude não é chamado');

  await a.clicar('Conta do ChatGPT');
  await a.contem('Conectado com a sua conta do ChatGPT.');
  assert.ok(!(await a.texto()).includes('Atualizar plano'));
  await fotos('gpt-conta');
  await a.clicar('Sair da conta');
  await a.contem('Vale só para este app.');
  await a.clicar('Continuar conectado');
  await a.clicar('Fechar');
  await a.ate(() => !document.querySelector('[role=dialog]'));
  confere('conta do ChatGPT: sair avisa que vale só para o app');

  await a.js(escolherNaLateral, 'claude', 'ia');
  await a.contem('Entre na sua conta do Claude');
  await a.contem('Entrar na conta');
  contaClaude('max');
  await a.clicar('Verificar de novo');
  await a.comIa('claude');
  await a.contem('Conectado com assinatura Max.');
  // O aviso ainda está na tela quando a IA muda.
  await a.js(escolherNaLateral, 'chatgpt', 'ia');
  await a.comIa('chatgpt');
  assert.equal(JSON.parse(fs.readFileSync(preferencias, 'utf8')).ia, 'chatgpt');
  await a.ate(() => [...document.querySelectorAll('textarea')].some((t) => t.value.startsWith('Fix the button')));
  await a.fechar();
  a = await abrir();
  await a.comIa('chatgpt');
  assert.ok(await a.js(escolhidoNaLateral, 'chatgpt', 'ia'));
  confere('trocar de IA na lateral mantém o prompt na tela e vale depois de reabrir');

  await seletores(a, fotos);

  simular({ saida: interpretacao, cenario: 'limite' });
  await a.clicar('Novo');
  await a.escrever('textarea', 'outro pedido');
  await a.clicar('Traduzir');
  await a.contem('Horário de renovação informado pelo ChatGPT: 3:45 PM');
  assert.equal(await a.js(() => document.querySelector('textarea').value), 'outro pedido');
  await fotos('gpt-limite');
  confere('limite do plano mostra o horário e guarda o pedido');

  await a.js(escolherNaLateral, 'claude', 'ia');
  await a.comIa('claude');
  await a.ate(() => !document.body.innerText.includes('ChatGPT:'));
  assert.equal(await a.js(() => document.querySelector('textarea').value), 'outro pedido');
  await a.clicar('Conta do Claude');
  await a.clicar('Fechar');
  confere('trocar de IA tira o aviso da anterior e mantém o pedido');
  assert.deepEqual(a.erros, []);
  await a.fechar();
}

await executarTela(rodar);
