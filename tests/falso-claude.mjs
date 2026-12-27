// Simula o Claude Code nos testes. O cenário vem da variável FALSO_CENARIO.
// Um falso.json na pasta do projeto vence as variáveis: { cenario, saida, geracao }.
// "geracao" responde à segunda chamada, quando ela vem logo depois da primeira.
// Na avaliação (evals/), "juiz" responde à nota e "ajustes" acrescenta uma parte para cada ajuste aprovado.
// Os formatos copiam respostas reais observadas na versão 2.1.357.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const args = process.argv.slice(2);
// FALSO_DIR tira estes arquivos da pasta do projeto, para não contarem como mudança.
const dir = process.env.FALSO_DIR ?? '.';
const arquivo = fs.existsSync(path.join(dir, 'falso.json')) ? JSON.parse(fs.readFileSync(path.join(dir, 'falso.json'), 'utf8')) : {};
const cenario = arquivo.cenario ?? process.env.FALSO_CENARIO ?? 'ok';
const comAjustes = (g) => ({ ...g, partes: [...g.partes, ...[...entrada.matchAll(/^\[(a\d+)\] (.*)$/gm)].map(([, id, texto]) => ({ texto, origens: [id] }))] });
const comLingua = (s) => (args.join(' ').includes('lingua_do_pedido') ? { lingua_do_pedido: 'pt-BR', tipos_de_entrega: ['codigo'], fatos: [], ...s } : s);
const saida = () => comLingua((args.join(' ').includes('"fidelidade"') && arquivo.juiz) || (args.join(' ').includes('"partes"') && arquivo.ajustes && comAjustes(arquivo.geracao)) || (args.join(' ').includes('"partes"') && arquivo.geracao) || (arquivo.saida ?? JSON.parse(process.env.FALSO_SAIDA)));
const emitir = (e) => process.stdout.write(`${JSON.stringify(e)}\n`);

// conta.json guarda quem entrou. O login espera o arquivo "navegador", como o real espera o navegador.
const conta = path.join(dir, 'conta.json');
if (args[0] === 'auth' && args[1] === 'login') {
  fs.writeFileSync(path.join(dir, 'login-chamada.json'), JSON.stringify({ args, pid: process.pid, env: Object.keys(process.env) }));
  // O link e o código do login real saem aqui. O app não pode ler nem repassar.
  process.stdout.write('SEGREDO-DO-LOGIN');
  const navegador = path.join(dir, 'navegador');
  while (!fs.existsSync(navegador)) await new Promise((r) => setTimeout(r, 30));
  const resposta = fs.readFileSync(navegador, 'utf8');
  const aceitou = resposta.startsWith('aceitou');
  fs.rmSync(navegador);
  if (aceitou) fs.writeFileSync(conta, JSON.stringify(args.includes('--console') ? 'chave' : resposta === 'aceitou-max' ? 'max' : 'ok'));
  process.exit(aceitou ? 0 : 1);
}
if (args[0] === 'auth' && args[1] === 'logout') {
  fs.writeFileSync(conta, '"deslogado"');
  process.exit(0);
}
if (args[0] === 'auth') {
  const status = {
    chave: { loggedIn: true, authMethod: 'api_key' },
    deslogado: { loggedIn: false, authMethod: 'none' },
    max: { loggedIn: true, authMethod: 'claude.ai', subscriptionType: 'max' },
    ok: { loggedIn: true, authMethod: 'claude.ai', subscriptionType: 'pro', email: 'nao-ler@exemplo.com' },
  }[fs.existsSync(conta) ? JSON.parse(fs.readFileSync(conta, 'utf8')) : cenario];
  process.stdout.write(status ? JSON.stringify(status) : 'texto que não é JSON');
  process.exit(status?.loggedIn ? 0 : 1);
}

let entrada = '';
for await (const parte of process.stdin.setEncoding('utf8')) entrada += parte;
const instrucoes = args[args.indexOf('--append-system-prompt-file') + 1];
fs.writeFileSync(path.join(dir, 'chamada.json'), JSON.stringify({ args, entrada, instrucoes, textoInstrucoes: fs.readFileSync(instrucoes, 'utf8'), env: Object.keys(process.env) }));

const init = (extra) => emitir({ type: 'system', subtype: 'init', model: 'claude-opus-5-6', apiKeySource: 'none', ...extra });
const erro = (categoria, status, result) => {
  emitir({ type: 'assistant', message: { model: '<synthetic>' }, error: categoria });
  emitir({ type: 'result', subtype: 'success', is_error: true, api_error_status: status, result });
  process.exitCode = 1;
};
const sucesso = (structured_output) => {
  emitir({ type: 'assistant', message: { model: 'claude-opus-5-6' } });
  emitir({ type: 'result', subtype: 'success', is_error: false, api_error_status: null, result: '', structured_output });
};
const repetir = (extra) => {
  for (const attempt of [1, 2, 3, 4]) emitir({ type: 'system', subtype: 'api_retry', attempt, max_retries: 10, ...extra });
  setInterval(() => {}, 1000);
};

const cenarios = {
  ok: () => { init(); sucesso(saida()); },
  quebrado: () => {
    init();
    // Entrega a linha final em pedaços, cortando no meio de um acento.
    const linha = Buffer.from(`${JSON.stringify({ type: 'result', is_error: false, structured_output: saida() })}\n`);
    const corte = linha.indexOf(0xc3) + 1;
    process.stdout.write(linha.subarray(0, corte));
    setTimeout(() => process.stdout.write(linha.subarray(corte)), 100);
  },
  semSaida: () => { init(); emitir({ type: 'result', subtype: 'success', is_error: false, result: 'não posso' }); },
  chave: () => { init({ apiKeySource: 'apiKeyHelper' }); setInterval(() => {}, 1000); },
  chaveOk: () => { init({ apiKeySource: '/login managed key' }); sucesso(saida()); },
  outroModeloInit: () => { init({ model: 'claude-sonnet-5-6' }); setInterval(() => {}, 1000); },
  outroModelo: () => { init(); emitir({ type: 'assistant', message: { model: 'claude-sonnet-5-6' } }); setInterval(() => {}, 1000); },
  deslogado: () => { init(); erro('authentication_failed', null, 'Not logged in · Please run /login'); },
  modelo: () => { init(); erro('model_not_found', 404, "There's an issue with the selected model (x)."); },
  sobrecarga: () => { init(); erro('overloaded', 529, 'API Error: Repeated 529 Overloaded errors.'); },
  limiteEvento: () => {
    init();
    emitir({ type: 'rate_limit_event', rate_limit_info: { status: 'rejected', resetsAt: 1798244400 } });
    erro('rate_limit', 429, "You've hit your session limit · resets 3:45pm");
  },
  limiteTexto: () => { init(); erro('rate_limit', 429, "You've hit your weekly limit · resets Mon 12:00am"); },
  limiteSemHora: () => { init(); erro('rate_limit', 429, "You've hit your session limit"); },
  rede: () => { init(); repetir({ error_status: null, error: 'unknown' }); },
  chaveInvalida: () => { init(); repetir({ error_status: 401, error: 'authentication_failed' }); },
  caiu: () => { process.stderr.write('falha interna'); process.exitCode = 3; },
  preso: () => {
    init();
    const neto = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'inherit' });
    fs.writeFileSync('pids.json', JSON.stringify([process.pid, neto.pid]));
    setInterval(() => {}, 1000);
  },
};
cenarios[cenario]();
