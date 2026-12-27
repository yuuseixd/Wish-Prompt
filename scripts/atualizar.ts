// Prepara e aplica atualizações do app instalado.
//   npm run patch              compila a versão nova e a entrega ao app, que mostra o alerta
//   Atualizar.cmd              aplica por fora, se o app não abrir (ou: npm run atualizar)
//   Atualizar.cmd --voltar     desfaz a última atualização
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { aplicar, EXE, preparar, publicar, registrarVersao, voltar, type Lista } from '../src/main/atualizacao.ts';

const dist = path.join(import.meta.dirname, '..', 'dist');
const origem = path.join(dist, 'win-unpacked');
const arquivoLista = path.join(dist, 'patch.json');
// Quem instalou antes da 0.15 continua na pasta com o nome antigo.
const [novo, antigo] = ['wish-prompt', 'tradutor-de-prompts'].map((p) => path.join(process.env.LOCALAPPDATA ?? '', 'Programs', p)) as [string, string];
const destino = fs.existsSync(path.join(antigo, EXE)) ? antigo : novo;

function reabrir(args: string[]): void {
  // Sem variáveis do terminal que mudariam o modo do Electron.
  const { ELECTRON_RUN_AS_NODE: _, ...env } = process.env;
  // O que não é opção daqui vai para o app, como --user-data-dir nos ensaios.
  spawn(path.join(destino, EXE), args.filter((a) => a !== '--voltar'), { cwd: destino, env, detached: true, stdio: 'ignore' }).unref();
}

function principal(args: string[]): void {
  if (args.includes('--preparar')) {
    const lista = preparar(origem);
    fs.writeFileSync(arquivoLista, JSON.stringify(lista));
    console.log(`Patch ${lista.versao} pronto.`);
    if (!args.includes('--publicar')) return;
    publicar(origem, lista, destino);
    console.log('Entregue ao app instalado: o alerta aparece ao abrir ou voltar para a janela.');
    return;
  }
  if (args.includes('--voltar')) {
    const { de, para } = voltar(destino);
    registrarVersao(destino, para);
    console.log(`Pronto: voltou da versão ${de} para a ${para}.`);
  } else {
    if (!fs.existsSync(arquivoLista)) throw new Error('Nenhum patch pronto. Gere com "npm run patch".');
    const { de, para, trocados } = aplicar(origem, JSON.parse(fs.readFileSync(arquivoLista, 'utf8')) as Lista, destino);
    registrarVersao(destino, para);
    console.log(trocados.length ? `Pronto: da versão ${de} para a ${para}, com ${trocados.length} arquivos trocados.\nSeus projetos, pedidos e preferências não foram tocados.` : `O app já está na versão ${para}.`);
  }
  reabrir(args);
}

try {
  principal(process.argv.slice(2));
} catch (e) {
  console.error(`\n${(e as Error).message}`);
  process.exitCode = 1;
}
