// Teste de tela da língua: o app abre em inglês e nenhuma tela mostra texto em português.
// Uso: igual ao tela.mjs. Pode rodar ao mesmo tempo que os outros.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { EN } from '../src/shared/en.ts';
import { abrir, base, chamada, confere, escolherNaLateral, executarTela, larguraSobrando, pasta, preferencias, simulador, simular } from './apoio-tela.mjs';

const analise = {
  nome: 'Tower game', resumo: 'Defense game with towers and heroes.', stack: ['Luau'], entradas: ['src/main.lua'], comandos: { rodar: null, testar: 'npm test', compilar: null },
  estrutura: [], convencoes: [], regras_de_negocio: [], areas_sensiveis: [], duvidas: [],
};
const pedido = 'the save button sometimes saves twice';
const interpretacao = {
  lingua_do_pedido: 'en', entendimento: 'you want one click to save only once.',
  perguntas: [{ id: 'q', texto: 'Where does it happen?', opcoes: ['On the profile screen', 'On every form'], recomendada: 1, motivo: 'the button is shared.' }],
  premissas: [{ id: 'q', texto: 'The duplicate shows up in the database.' }, { id: 'r', texto: 'The button is the only way to save.' }],
  ajustes: [
    { id: 'q', texto_no_prompt: 'Explain the root cause before fixing it.', motivo: 'the defect is intermittent.', recomendado: true, risco: null },
    { id: 'r', texto_no_prompt: 'Ask for approval before deleting duplicates.', motivo: 'deleting is permanent.', recomendado: false, risco: 'records could be lost.' },
  ],
  avisos: ['Existing duplicates are not removed.'], arquivos_relevantes: [],
};
const geracao = {
  destino: 'agente', titulo: 'Save only once', partes: [{ texto: 'Fix the button that saves twice.', origens: ['pedido'] }, { texto: 'x', origens: ['a1'] }],
  termos_usados: [{ termo: 'Root cause', motivo: 'the defect is intermittent' }], effort_sugerido: 'medium', imagens: ['docs/b.png'],
};

/** Textos em português que têm tradução diferente. Os curtos demais, como " e ", ficam de fora. */
const PROIBIDOS = Object.entries(EN).filter(([pt, en]) => pt !== en && pt.length > 3 && !pt.includes('{')).map(([pt]) => pt);
/** Tudo o que a pessoa lê ou ouve: texto, dica, rótulo e exemplo do campo. */
const emPortugues = (proibidos) => {
  const lidos = new Set([document.title]);
  for (const el of document.querySelectorAll('body *')) {
    if (['STYLE', 'SCRIPT'].includes(el.tagName)) continue;
    for (const n of el.childNodes) if (n.nodeType === 3 && n.data.trim()) lidos.add(n.data.trim());
    for (const nome of ['title', 'aria-label', 'placeholder']) if (el.getAttribute(nome)) lidos.add(el.getAttribute(nome));
  }
  // A pasta do teste tem acento de propósito, e o caminho dela aparece na tela.
  return [...lidos].filter((t) => !/[\\/]/.test(t) && (proibidos.includes(t) || /[ãõçáéíóúâêô]|^(Criad|Removid|Renomead|Adicionad|Alterad|Movid|Sumiu|Mudou|Falta |Sem |Voltar|Gerar|Ver )/i.test(t)));
};

async function rodar() {
  delete process.env.WISH_PROMPT_LINGUA;
  // Escolha que uma versão antiga pode ter deixado salva.
  fs.writeFileSync(preferencias, JSON.stringify({ lingua: 'pt-BR' }));
  fs.writeFileSync(path.join(simulador, 'conta.json'), '"deslogado"');
  fs.writeFileSync(path.join(simulador, 'conta-chatgpt.json'), '"deslogado"');
  simular({ saida: analise });
  let a = await abrir();
  const conferir = async (nome) => {
    for (const [largura, tema] of [[720, 'dark'], [1240, 'dark'], [1240, 'light']]) {
      await a.tela(largura, tema);
      assert.ok((await a.js(larguraSobrando)) <= 0, `${nome} passa da largura em ${largura}`);
      await a.foto(`en-${nome}-${largura}-${tema}`);
    }
    assert.deepEqual(await a.js(emPortugues, PROIBIDOS), [], nome);
  };

  await a.contem('Sign in with your Claude account');
  assert.equal(await a.js(() => document.documentElement.lang), 'en');
  await conferir('entrada');
  confere('o app abre em inglês, mesmo com o português salvo por uma versão antiga');
  await a.clicar('Use ChatGPT');
  await a.contem('Sign in with your ChatGPT account');
  await conferir('entrada-chatgpt');
  await a.clicar('Use Claude');
  await a.contem('Sign in with your Claude account');
  await a.clicar('Sign in with Claude');
  fs.writeFileSync(path.join(simulador, 'navegador'), 'aceitou-max');
  await a.contem('Signed in with the Max plan.');
  await a.contem('Which project are we using?');
  await conferir('projeto');

  await a.escrever('form input', path.join(base, 'nothing'));
  await a.clicar('Open project');
  await a.contem('The folder doesn\'t exist');
  await a.escrever('form input', pasta);
  await a.clicar('Open project');
  await a.contem('Analysis up to date.');
  assert.ok(fs.readFileSync(chamada, 'utf8').includes('Escreva em inglês todos os textos da análise'));
  assert.ok(fs.readFileSync(path.join(pasta, '.wish-prompt', 'CONTEXTO.md'), 'utf8').includes('## Entry points'));
  await conferir('pedido');
  await a.clicar('Speak');
  await a.contem('Language you will speak');
  assert.ok(await a.js(() => ['English', 'Portuguese', 'Spanish', 'Japanese'].every((l) => [...document.querySelectorAll('[role=dialog] option')].some((o) => o.text === l))));
  await conferir('voz');
  await a.tecla('Escape', 27);
  await a.ate(() => !document.querySelector('[role=dialog]'));

  await a.escrever('textarea', pedido);
  const marcados = () => [...document.querySelectorAll('[role=group] button[aria-pressed=true]')].map((b) => b.innerText.trim()).join();
  await a.ate(() => document.querySelector('[role=group] button[aria-pressed=true]')?.innerText.trim() === 'Auto');
  await a.clicar('Image');
  await a.clicar('Video');
  assert.equal(await a.js(marcados), 'Image,Video');
  await conferir('tipos');
  await a.clicar('Image');
  await a.clicar('Video');
  assert.equal(await a.js(marcados), 'Auto');
  await a.clicar('Code');
  await a.clicar('Auto');
  assert.equal(await a.js(marcados), 'Auto');
  await a.clicar('Video');
  await a.clicar('Image');
  await a.fechar();
  a = await abrir();
  await a.contem('Analysis up to date.');
  assert.equal(await a.js(marcados), 'Image,Video');
  confere('tipo: marca um ou mais, desmarcar todos volta para Auto, e a escolha fica salva');
  simular({ saida: interpretacao });
  await a.clicar('Refine');
  await a.contem('Type: Image + Video');
  assert.ok(JSON.parse(fs.readFileSync(chamada, 'utf8')).entrada.includes('<tipos_escolhidos>\nimagem, video\n'));
  await a.contem('Here\'s what I understood: you want one click');
  await a.contem('You still need to answer question 1; confirm assumptions 1 and 2; decide on suggestions 1 and 2.');
  assert.ok(!(await a.texto()).includes('translated into'));
  await conferir('confirmar');
  confere('entrada, projeto, pedido e perguntas em inglês');

  await a.marcar('p1', 2);
  await a.escrever('#livre-p1', 'Only on mobile');
  await a.marcar('s1', 1);
  await a.marcar('s2', 2);
  await a.marcar('a1', 0);
  await a.marcar('a2', 1);
  await a.contem('Warning: you left out a safety suggestion.');
  await conferir('respondido');
  simular({ saida: geracao });
  await a.clicar('Generate prompt');
  await a.contem('Suggested effort: medium');
  // Decidido em inglês e prompt em inglês: o texto aprovado entra como está.
  assert.equal(await a.js(() => document.querySelector('main textarea').value), 'Fix the button that saves twice.\n\nExplain the root cause before fixing it.');
  await a.contem('Images to attach');
  await a.js(() => document.querySelectorAll('aside details').forEach((d) => { d.open = true; }));
  await conferir('resultado');
  await a.js(escolherNaLateral, 'pt-BR');
  await a.contem('This prompt is in English, and you chose Portuguese (Brazil).');
  await a.clicar('Change answers');
  await a.contem('You decide in the language of your request. The approved text goes into the prompt translated into Portuguese (Brazil).');
  await conferir('outro-idioma');
  await a.js(escolherNaLateral, 'en');
  confere('respostas, prompt, imagens e troca do idioma do prompt em inglês');

  await a.clicar('Buy me a coffee');
  const aberto = path.join(simulador, 'aberto.txt');
  for (const fim = Date.now() + 5000; !fs.existsSync(aberto) && Date.now() < fim; ) await new Promise((r) => setTimeout(r, 50));
  assert.equal(fs.readFileSync(aberto, 'utf8'), 'https://buymeacoffee.com/yuuseixd');
  confere('doação: o botão abre só o endereço fixo');
  for (const [botao, texto, nome] of [['View context', 'What the app knows', 'contexto'], ['History', 'On screen now.', 'historico'], ['Dictionary', 'These are the terms', 'dicionario'], ['Claude account', 'Signed in with', 'conta']]) {
    await a.clicar(botao);
    await a.contem(texto);
    await conferir(nome);
    if (nome === 'dicionario') assert.ok((await a.js(() => document.querySelector('[role=dialog] textarea').value)).includes('| Root cause |'));
    await a.clicar('Close');
    await a.ate(() => !document.querySelector('[role=dialog]'));
  }
  assert.ok(fs.existsSync(path.join(base, 'dados', 'dicionario.en.md')) && !fs.existsSync(path.join(base, 'dados', 'dicionario.md')));
  fs.mkdirSync(path.join(pasta, 'server'));
  await a.js(() => window.dispatchEvent(new Event('focus')));
  await a.contem('The project structure has changed. We recommend a new analysis.');
  await a.clicar('See what changed');
  await a.contem('Created: server');
  await conferir('mudancas');
  await a.clicar('Close');
  simular({ cenario: 'limiteEvento' });
  await a.clicar('Generate again');
  await a.contem('Usage limit reached');
  await conferir('erro');
  confere('janelas, projeto alterado e erro em inglês, com dicionário próprio');

  await a.clicar('New');
  await a.contem('Your previous request is in the history.');
  await a.ate(() => document.querySelector('main textarea')?.value === '');
  assert.equal(await a.js(marcados), 'Auto');
  await conferir('novo');
  await a.clicar('History');
  await a.ate(() => document.querySelector('[role=dialog] details'));
  await a.js(() => { document.querySelector('[role=dialog] details').open = true; });
  await a.clicar('Reopen');
  await a.contem('Change answers');
  await a.clicar('Edit my prompt');
  assert.equal(await a.ate(() => document.querySelector('main textarea')?.value), pedido);
  confere('New começa em branco, Edit my prompt mantém o texto, e o anterior volta pelo histórico');

  // Just Prompt: sem projeto, sem análise e sem ferramentas.
  fs.rmSync(chamada);
  await a.clicar('New project');
  await a.contem('Which project are we using?');
  const botoes = await a.js(() => [...document.querySelectorAll('form button')].map((b) => b.innerText.trim()));
  assert.deepEqual(botoes.slice(0, 3), ['Just Prompt', 'Open project', 'Choose folder']);
  await conferir('tres-botoes');
  await a.clicar('Just Prompt');
  await a.contem('What do you want to create?');
  assert.equal(fs.existsSync(chamada), false, 'nada pode ser analisado');
  const botao = (n) => [...document.querySelectorAll('button')].some((b) => b.innerText.trim() === n);
  for (const n of ['View context', 'Analyze project', 'Analyze again']) assert.equal(await a.js(botao, n), false, n);
  await conferir('just-prompt');
  await a.escrever('textarea', 'a website for my bakery');
  simular({ saida: { ...interpretacao, arquivos_relevantes: ['package.json'] } });
  await a.clicar('Refine');
  await a.contem('Here\'s what I understood');
  const semProjeto = JSON.parse(fs.readFileSync(chamada, 'utf8'));
  assert.equal(semProjeto.args[semProjeto.args.indexOf('--tools') + 1], '');
  assert.ok(!semProjeto.entrada.includes('contexto_do_projeto') && semProjeto.textoInstrucoes.includes('SEM PROJETO'));
  await a.marcar('p1', 0);
  for (const n of ['s1', 's2', 'a1', 'a2']) await a.marcar(n, 0);
  simular({ saida: { ...geracao, partes: [{ texto: 'Build a website for a bakery.', origens: ['pedido'] }, { texto: 'x', origens: ['a1'] }, { texto: 'y', origens: ['a2'] }] } });
  await a.clicar('Generate prompt');
  await a.contem('Suggested effort: medium');
  assert.ok((await a.js(() => document.querySelector('main textarea').value)).startsWith('Build a website for a bakery.'));
  assert.ok(!(await a.texto()).includes('Images to attach'));
  await conferir('just-prompt-resultado');
  await a.fechar();
  a = await abrir();
  await a.contem('No project. Only what you write or say counts.');
  await a.ate(() => document.querySelector('main textarea')?.value.startsWith('Build a website'));
  await a.clicar('New');
  await a.contem('What do you want to create?');
  await a.contem('Recent requests');
  await a.js(() => document.querySelectorAll('nav li button')[1].click());
  await a.contem('We recommend a new analysis.');
  await a.ate((p) => document.querySelector('main textarea')?.value === p, pedido);
  confere('Just Prompt: começa sem projeto, não analisa nada, guarda o próprio pedido e convive com os projetos');

  assert.ok(!(await a.js(() => [...document.querySelectorAll('button')].map((b) => b.innerText.trim()))).includes('Português'));
  confere('não há mais botão para trocar a língua da tela');

  assert.deepEqual(a.erros, []);
  await a.fechar();
}

await executarTela(rodar);
