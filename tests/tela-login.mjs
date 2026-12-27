// Teste de tela do login, com o Claude Code simulado. Não abre o navegador nem mexe na conta real.
// Uso: igual ao tela.mjs. Os dois podem rodar ao mesmo tempo.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { abrir, analise, confere, executarTela, larguraSobrando, pasta, simulador, simular } from './apoio-tela.mjs';

const conta = (quem) => fs.writeFileSync(path.join(simulador, 'conta.json'), JSON.stringify(quem));
const navegador = (resposta) => fs.writeFileSync(path.join(simulador, 'navegador'), resposta);
const chamada = path.join(simulador, 'login-chamada.json');
const janela = () => document.querySelector('[role=dialog]')?.innerText ?? '';

async function rodar() {
  simular({ saida: analise });
  conta('deslogado');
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
  assert.equal(await a.js(() => document.querySelector('form input')), null);
  assert.equal(fs.existsSync(chamada), false);
  await fotos('login-entrada');
  confere('quem não entrou vê a tela de entrada, e nenhum login começa sozinho');

  await a.clicar('Entrar com Claude');
  await a.contem('Termine o login no navegador');
  await fotos('login-esperando');
  await a.ate(() => true);
  while (!fs.existsSync(chamada)) await new Promise((r) => setTimeout(r, 30));
  assert.deepEqual(JSON.parse(fs.readFileSync(chamada, 'utf8')).args, ['auth', 'login', '--claudeai']);
  await a.clicar('Cancelar login');
  await a.contem('Entrar com Claude');
  assert.ok(!(await a.texto()).includes('O login não terminou'));
  confere('cancelar volta para a escolha, sem mensagem de erro');

  await a.clicar('Entrar com Claude');
  navegador('recusou');
  await a.contem('O login não terminou');
  await a.contem('claude auth login');
  await fotos('login-falhou');
  await a.clicar('Entrar com Claude');
  navegador('aceitou');
  await a.contem('Qual projeto vamos usar?');
  await a.contem('Conectado com assinatura Pro.');
  assert.ok(!(await a.js(() => document.documentElement.outerHTML)).includes('SEGREDO-DO-LOGIN'));
  confere('falha explica e deixa repetir; ao entrar, o app segue sozinho e nada do login chega à tela');

  await a.escrever('form input', pasta);
  await a.clicar('Abrir projeto');
  await a.contem('Análise em dia.');
  await a.clicar('Conta do Claude');
  await a.contem('Conectado com assinatura Pro.');
  assert.ok(!(await a.js(janela)).includes('@'));
  await fotos('conta-janela');
  await a.clicar('Atualizar plano');
  await a.contem('Entrar no Claude');
  await fotos('conta-atualizando');
  navegador('aceitou-max');
  await a.contem('Conectado com assinatura Max.');
  await a.ate(() => !document.querySelector('[role=dialog]'));
  confere('mudança de plano aparece depois de "Atualizar plano"');
  await a.clicar('Conta do Claude');
  await a.clicar('Trocar de conta');
  await a.contem('A troca vale para o computador todo');
  await fotos('conta-trocar');
  await a.clicar('Fechar');
  await a.ate(() => !document.querySelector('[role=dialog]'));
  await a.clicar('Conta do Claude');
  await a.clicar('Sair da conta');
  await a.contem('Sair da conta do Claude?');
  await fotos('conta-sair');
  assert.equal(JSON.parse(fs.readFileSync(path.join(simulador, 'conta.json'), 'utf8')), 'max');
  await a.clicar('Sair da conta');
  await a.contem('Você ainda não entrou neste computador, ou o login venceu.');
  assert.ok((await a.texto()).includes('Jogo de torres'));
  await fotos('conta-vencida');
  confere('conta: mostra o plano, sair pede confirmação e o projeto continua na tela');

  await a.js(() => document.querySelector('.MuiAlert-message button').click());
  await a.clicar('Entrar pela Console');
  navegador('aceitou');
  await a.contem('Conectado com cobrança por uso.');
  await a.ate(() => !document.querySelector('[role=dialog]') && !document.body.innerText.includes('Você ainda não entrou'));
  await a.fechar();
  a = await abrir();
  await a.contem('Conectada');
  await a.clicar('Conta do Claude');
  await a.contem('Conectado com cobrança por uso.');
  confere('login pela Console vale depois de reabrir o app');

  await a.clicar('Trocar de conta');
  await a.clicar('Entrar com Claude');
  navegador('aceitou');
  await a.contem('Conectado com assinatura Pro.');
  await a.ate(() => !document.querySelector('[role=dialog]'));
  conta('chave');
  await a.fechar();
  a = await abrir();
  await a.contem('O Claude Code está com cobrança por uso');
  await fotos('conta-chave');
  await a.clicar('Escolher como continuar');
  await fotos('conta-chave-janela');
  await a.clicar('Aceitar cobrança por uso');
  await a.contem('Conectado com cobrança por uso.');
  await a.ate(() => !document.body.innerText.includes('Escolher como continuar'));
  confere('quem entrou com a assinatura não passa a pagar por uso sem aceitar');

  assert.deepEqual(a.erros, []);
  await a.fechar();
}

await executarTela(rodar);
