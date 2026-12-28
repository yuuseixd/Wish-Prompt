// Teste de tela da atualização pela internet, com um GitHub falso neste computador. Nenhum instalador roda: o app anota o que executaria.
// Uso: igual ao tela.mjs. Pode rodar ao mesmo tempo que os outros.
import assert from 'node:assert/strict';
import { createHash, generateKeyPairSync, randomBytes } from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { assinar } from '../src/main/novaVersao.ts';
import { abrir, base, confere, dormir, executarTela, larguraSobrando, simular } from './apoio-tela.mjs';

const { privateKey, publicKey } = generateKeyPairSync('ed25519');
const EXE = randomBytes(3 * 1024 * 1024);
const nome = 'Wish-Prompt-Setup-99.0.0.exe';
const github = { exe: EXE, pausaMs: 0, consultas: 0 };
const servidor = http.createServer(async (pedido, resposta) => {
  const raiz = `http://127.0.0.1:${servidor.address().port}`;
  if (pedido.url === '/latest') {
    github.consultas++;
    return resposta.end(JSON.stringify({ tag_name: 'v99.0.0', assets: [{ name: nome, size: EXE.length, browser_download_url: `${raiz}/exe` }, { name: `${nome}.sig`, size: 89, browser_download_url: `${raiz}/sig` }] }));
  }
  if (pedido.url === '/sig') return resposta.end(assinar('99.0.0', createHash('sha256').update(EXE).digest('hex'), privateKey));
  for (let i = 0; i < 10 && !resposta.destroyed; i++) {
    resposta.write(github.exe.subarray((i * EXE.length) / 10, ((i + 1) * EXE.length) / 10));
    await dormir(github.pausaMs);
  }
  resposta.end();
});

const faixa = () => document.querySelector('section[aria-label="Atualização do app"]')?.innerText ?? '';
const anotado = path.join(base, 'instalador.json');
const baixado = path.join(base, 'dados', 'atualizacao', nome);

async function rodar() {
  await new Promise((r) => servidor.listen(0, '127.0.0.1', r));
  process.env.WISH_PROMPT_LANCAMENTOS = JSON.stringify({ endereco: `http://127.0.0.1:${servidor.address().port}/latest`, chave: publicKey.export({ type: 'spki', format: 'pem' }) });
  process.env.WISH_PROMPT_INSTALADOR = anotado;

  let a = await abrir();
  await a.contem('Versão 99.0.0 disponível. O app baixa 3 MB, fecha e abre de novo.');
  for (const [tema, largura] of [['light', 1240], ['dark', 1240], ['light', 720]]) {
    await a.tela(largura, tema);
    assert.ok((await a.js(larguraSobrando)) <= 0);
    await a.foto(`internet-${tema}-${largura}`);
  }
  await a.tela(1240, 'light');
  await a.js(() => window.dispatchEvent(new Event('focus')));
  await dormir(200);
  assert.equal(github.consultas, 1);
  assert.ok(!fs.existsSync(baixado));
  confere('versão publicada aparece ao abrir, sem baixar nada, e o GitHub não é consultado a cada volta para a janela');

  github.exe = Buffer.from(EXE);
  github.exe[5000] ^= 1;
  await a.clicar('Atualizar agora');
  await a.contem('A versão 99.0.0 não entrou. O arquivo baixado não passou na conferência de segurança e foi apagado. Nada foi instalado.');
  await a.foto('internet-adulterado');
  assert.ok(!fs.existsSync(anotado) && !fs.existsSync(baixado));
  confere('arquivo adulterado é apagado, não roda e o app continua aberto');

  github.exe = EXE;
  github.pausaMs = 300;
  await a.clicar('Just Prompt');
  await a.escrever('main textarea', 'um pedido no meio do download');
  await a.clicar('Tentar de novo');
  await a.contem('Baixando: 50%. Você pode continuar usando o app.');
  await a.foto('internet-baixando');
  simular({ cenario: 'preso' });
  await a.clicar('Traduzir');
  await a.contem('Versão 99.0.0 disponível. Você pode atualizar quando a tarefa atual terminar.');
  assert.ok(fs.existsSync(baixado) && !fs.existsSync(anotado));
  confere('dá para trabalhar durante o download, e uma tarefa em andamento não é interrompida');

  await a.clicar('Cancelar');
  await a.contem('O app fecha e abre de novo em alguns segundos.');
  const fechou = a.fechou();
  await a.clicar('Atualizar agora').catch(() => undefined);
  await fechou;
  assert.deepEqual(JSON.parse(fs.readFileSync(anotado, 'utf8')), [baixado, '--updated', '/S', '--force-run']);
  assert.ok(fs.readFileSync(baixado).equals(EXE));
  confere('com o arquivo já baixado, fecha o app e entrega ao instalador só o arquivo conferido');

  servidor.close();
  servidor.closeAllConnections();
  a = await abrir();
  await a.ate((t) => document.querySelector('main textarea')?.value === t, 'um pedido no meio do download');
  await dormir(500);
  assert.equal(await a.js(faixa), '');
  assert.deepEqual(a.erros, []);
  confere('o pedido continua lá depois de atualizar, e sem internet o app abre sem alerta nem erro');
  await a.fechar();
}

await executarTela(rodar);
servidor.close();
servidor.closeAllConnections();
