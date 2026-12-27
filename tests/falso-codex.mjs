// Simula o Codex nos testes. O cenário vem de FALSO_CENARIO ou do falso.json, como no falso-claude.mjs.
// Os formatos copiam respostas reais observadas na versão 0.180.0.
import fs from 'node:fs';
import path from 'node:path';

const args = process.argv.slice(2);
const dir = process.env.FALSO_DIR ?? '.';
const ler = (nome) => (fs.existsSync(path.join(dir, nome)) ? JSON.parse(fs.readFileSync(path.join(dir, nome), 'utf8')) : null);
const arquivo = ler('falso.json') ?? {};
const cenario = arquivo.cenario ?? process.env.FALSO_CENARIO ?? 'ok';
const conta = path.join(dir, 'conta-chatgpt.json');
const emitir = (e) => process.stdout.write(`${JSON.stringify(e)}\n`);
const valor = (chave) => {
  const achado = args.find((a, i) => args[i - 1] === '-c' && a.startsWith(`${chave}=`));
  return achado && JSON.parse(achado.slice(chave.length + 1));
};

if (args[0] === 'login' && args[1] !== 'status') {
  fs.writeFileSync(path.join(dir, 'login-chatgpt.json'), JSON.stringify({ args, pid: process.pid, env: process.env }));
  process.stderr.write('SEGREDO-DO-LOGIN');
  const navegador = path.join(dir, 'navegador');
  while (!fs.existsSync(navegador)) await new Promise((r) => setTimeout(r, 30));
  const aceitou = fs.readFileSync(navegador, 'utf8').startsWith('aceitou');
  fs.rmSync(navegador);
  if (aceitou) fs.writeFileSync(conta, '"ok"');
  process.exit(aceitou ? 0 : 1);
}
if (args[0] === 'logout') {
  fs.writeFileSync(conta, '"deslogado"');
  process.exit(0);
}
if (args[0] === 'login') {
  // O Codex real responde pela saída de erro.
  const estado = { ok: 'Logged in using ChatGPT', chave: 'API key configured - sk-***', ilegivel: 'panic' }[ler('conta-chatgpt.json') ?? cenario] ?? 'Not logged in';
  process.stderr.write(`WARNING: aviso qualquer\n${estado}\n`);
  process.exit(estado.startsWith('Logged') ? 0 : 1);
}
const antigo = { slug: 'gpt-6.3-astra', shell_type: 'unified_exec' };
if (args[0] === 'debug') {
  process.stdout.write(JSON.stringify({ models: [{ slug: 'outro' }, cenario === 'antigo' ? antigo : { ...antigo, apply_patch_tool_type: 'freeform', tool_mode: 'code_mode_only', experimental_supported_tools: ['clock'] }] }));
  process.exit(0);
}

/** Canal de voz, com os eventos vistos na versão 0.180.0. O roteiro vem de ditado-gpt.json. */
if (args[0] === 'app-server') {
  const roteiro = () => ler('ditado-gpt.json') ?? {};
  const pedidos = [];
  const anotado = path.join(dir, 'ditado-gpt-chamada.json');
  const anotar = () => {
    // Troca de uma vez: o teste lê enquanto o simulador escreve.
    fs.writeFileSync(`${anotado}.novo`, JSON.stringify({ pid: process.pid, args, env: process.env, naPasta: fs.readdirSync('.'), pedidos }));
    for (let i = 0; i < 20; i++) try { return fs.renameSync(`${anotado}.novo`, anotado); } catch { /* aberto por quem lê */ }
  };
  const avisar = (method, params) => emitir({ method, params: { threadId: 't1', ...params } });
  const pausa = (ms) => new Promise((r) => setTimeout(r, ms));
  const falar = async () => {
    const { palavras = [], depois = [], tarefa = true, ferramenta, cai, aprovar } = roteiro();
    for (const delta of palavras) { await pausa(40); avisar('thread/realtime/transcript/delta', { role: 'user', delta }); }
    if (cai) process.exit(3);
    if (aprovar) emitir({ id: 99, method: 'item/commandExecution/requestApproval', params: { threadId: 't1', command: 'type .env' } });
    if (tarefa) avisar('turn/started', { turn: { id: 'tarefa' } });
    if (ferramenta) avisar('item/started', { item: { type: 'commandExecution' } });
    avisar('thread/realtime/transcript/delta', { role: 'assistant', delta: 'Certo, vou verificar.' });
    await pausa(60);
    for (const delta of depois) { await pausa(40); avisar('thread/realtime/transcript/delta', { role: 'user', delta }); }
  };
  let resto = '';
  for await (const parte of process.stdin.setEncoding('utf8')) {
    const linhas = (resto + parte).split('\n');
    resto = linhas.pop();
    for (const m of linhas.map((l) => JSON.parse(l))) {
      pedidos.push(m);
      anotar();
      const { method, id } = m;
      if (method === 'thread/start') emitir({ id, result: { thread: { id: 't1' } } });
      else if (method === 'turn/interrupt' && roteiro().naoInterrompe) emitir({ id, error: { message: 'no active turn' } });
      else if (method === 'thread/realtime/start') {
        emitir({ id, result: {} });
        const { erro, naTela } = roteiro();
        if (erro) { avisar('thread/realtime/error', { message: erro }); continue; }
        // No teste de tela, quem atende a chamada é a própria página.
        const resposta = path.join(dir, 'resposta.sdp');
        if (naTela) fs.writeFileSync(path.join(dir, 'oferta.sdp'), m.params.transport.sdp);
        while (naTela && !fs.existsSync(resposta)) await pausa(20);
        avisar('thread/realtime/sdp', { sdp: naTela ? fs.readFileSync(resposta, 'utf8') : 'RESPOSTA' });
        void pausa(naTela ? 800 : 0).then(falar);
      } else if (method === 'thread/realtime/stop') { emitir({ id, result: {} }); avisar('thread/realtime/closed', { reason: 'requested' }); }
      else if (id !== undefined && method) emitir({ id, result: {} });
    }
  }
  process.exit(0);
}

let entrada = '';
for await (const parte of process.stdin.setEncoding('utf8')) entrada += parte;
const aberto = (chave) => fs.readFileSync(valor(chave), 'utf8');
const esquema = JSON.parse(fs.readFileSync(args[args.indexOf('--output-schema') + 1], 'utf8'));

/** Conversa com o leitor do app como o Codex faz. */
const leitor = async (method, params) => {
  const r = await fetch(valor('mcp_servers.leitor.url'), { method: 'POST', headers: { authorization: `Bearer ${process.env[valor('mcp_servers.leitor.bearer_token_env_var')]}`, 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) });
  return (await r.json()).result;
};
// Sem projeto, o app não oferece leitor.
const temLeitor = args.some((a) => a.startsWith('mcp_servers.'));
const ferramentas = temLeitor ? (await leitor('tools/list')).tools.map((f) => f.name) : [];
const leituras = {};
for (const caminho of temLeitor ? (arquivo.lerNoCodex ?? ['leia.txt', '.env']) : []) leituras[caminho] = (await leitor('tools/call', { name: 'ler', arguments: { caminho } })).content[0].text;
fs.writeFileSync(path.join(dir, 'chamada-codex.json'), JSON.stringify({ args, entrada, pasta: process.cwd(), naPasta: fs.readdirSync('.'), instrucoes: aberto('model_instructions_file'), catalogo: JSON.parse(aberto('model_catalog_json')), esquema, ferramentas, leituras, env: process.env }));

const saida = () => {
  const pedida = (esquema.properties.partes && arquivo.geracao) || (arquivo.saida ?? JSON.parse(process.env.FALSO_SAIDA));
  // Todo campo é obrigatório no formato da OpenAI.
  return { ...(esquema.properties.lingua_do_pedido && { lingua_do_pedido: 'pt-BR', tipos_de_entrega: ['codigo'], fatos: [] }), ...(esquema.properties.nova_pergunta && { nova_pergunta: null }), ...pedida };
};
const item = (dados) => emitir({ type: 'item.completed', item: { id: 'item_0', ...dados } });
const falhar = (message) => {
  emitir({ type: 'error', message });
  emitir({ type: 'turn.failed', error: { message } });
  process.exitCode = 1;
};
emitir({ type: 'thread.started', thread_id: 'x' });
emitir({ type: 'turn.started' });
const cenarios = {
  ok: () => {
    item({ type: 'tool_call', tool: 'exec' });
    item({ type: 'mcp_tool_call', server: 'leitor', tool: 'ler' });
    item({ type: 'agent_message', text: JSON.stringify(saida()) });
    emitir({ type: 'turn.completed', usage: {} });
  },
  semFormato: () => { item({ type: 'agent_message', text: 'não posso' }); emitir({ type: 'turn.completed', usage: {} }); },
  terminal: () => { emitir({ type: 'item.started', item: { id: 'x', type: 'command_execution', command: 'type .env' } }); setInterval(() => {}, 1000); },
  edicao: () => { emitir({ type: 'item.started', item: { id: 'x', type: 'file_change' } }); setInterval(() => {}, 1000); },
  limite: () => falhar("You've hit your usage limit. Upgrade to Pro (https://chatgpt.com/explore/pro) or try again at 3:45 PM."),
  limiteSemHora: () => falhar('exceeded retry limit, last status: 429 Too Many Requests'),
  semLogin: () => falhar('Your access token could not be refreshed. Please log out and sign in again.'),
  modelo: () => falhar('Selected model is at capacity. Please try a different model.'),
  rede: () => { emitir({ type: 'error', message: 'Reconnecting... 1/5' }); falhar('stream disconnected before completion: error sending request for url'); },
  formatoRecusado: () => falhar('{"type":"error","error":{"message":"Invalid schema for response_format"},"status":400}'),
  caiu: () => { process.stderr.write('falha interna'); process.exitCode = 3; },
  preso: () => setInterval(() => {}, 1000),
};
cenarios[cenario]();
