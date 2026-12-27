import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { tr } from '../shared/lingua';
import type { Conta, TipoErro } from '../shared/tipos';
import type { Execucao, Executavel } from './claude';
import { Falha } from './erros';
import { abrirLeitor, type Ferramenta, type Leitor } from './leitor';
import { rodar } from './processo';
import { valida, type Schema } from './schema';

export const MODELO_CODEX = 'gpt-6.3-astra';
const VARIAVEL_DA_CHAVE = 'WISH_PROMPT_LEITOR';

const falha = (tipo: TipoErro, mensagem?: string) => new Falha(tipo, mensagem, 'chatgpt');

const PLATAFORMA = process.arch === 'arm64' ? ['codex-win32-arm64', 'aarch64-pc-windows-msvc'] : ['codex-win32-x64', 'x86_64-pc-windows-msvc'];

/** Aceita o instalador oficial e o npm. O codex.cmd do npm só passa por um terminal, então o app usa o .exe que vem dentro dele. */
export function localizarCodex(casa: string, env: NodeJS.ProcessEnv = process.env): Executavel {
  const valor = (nome: string) => Object.entries(env).find(([k]) => k.toUpperCase() === nome)?.[1] ?? '';
  const pastas = valor('PATH').split(path.delimiter).map((p) => p.trim().replace(/^"|"$/g, '')).filter((p) => path.isAbsolute(p));
  if (valor('LOCALAPPDATA')) pastas.push(path.join(valor('LOCALAPPDATA'), 'Programs', 'OpenAI', 'Codex', 'bin'));
  if (valor('APPDATA')) pastas.push(path.join(valor('APPDATA'), 'npm'));
  const [pacote, alvo] = PLATAFORMA as [string, string];
  const doNpm = ['codex/node_modules/@openai', ''].map((meio) => path.join('node_modules', '@openai', meio, pacote, 'vendor', alvo, 'bin', 'codex.exe'));
  const exe = pastas.flatMap((p) => ['codex.exe', ...doNpm].map((e) => path.join(p, e))).find((p) => fs.existsSync(p));
  if (!exe) throw falha('nao_instalado');
  fs.mkdirSync(casa, { recursive: true });
  return { comando: exe, antes: [], casa };
}

/** Tira chaves que cobrariam por uso e aponta para a pasta do app, onde não há instruções nem configuração pessoais. */
export function ambienteCodex(env: NodeJS.ProcessEnv, casa: string): NodeJS.ProcessEnv {
  const limpo = Object.fromEntries(Object.entries(env).filter(([k]) => !/^(OPENAI_|CODEX_|AZURE_OPENAI)/i.test(k)));
  // Com proxy configurado, a conversa com o leitor não pode sair do computador.
  return { ...limpo, CODEX_HOME: casa, NO_PROXY: [env.NO_PROXY ?? env.no_proxy, '127.0.0.1'].filter(Boolean).join(',') };
}

const ajuste = (chave: string, valor: unknown) => ['-c', `${chave}=${JSON.stringify(valor)}`];

/** O login fica no cofre do Windows, criptografado, e só com a conta do ChatGPT: chave de API não entra. */
export const LOGIN_CODEX = [...ajuste('cli_auth_credentials_store', 'keyring'), ...ajuste('forced_login_method', 'chatgpt')];

export const DESLIGADOS = [
  'shell_tool', 'unified_exec', 'hooks', 'plugins', 'apps', 'browser_use', 'browser_use_external', 'in_app_browser', 'computer_use', 'image_generation',
  'multi_agent', 'view_image', 'sleep_tool', 'tool_suggest', 'shell_snapshot', 'memories', 'remote_plugin', 'skill_mcp_dependency_install', 'goals',
];

/** Sem telemetria nem instruções de fora. */
export const SEM_RASTRO = [
  ...ajuste('project_doc_max_bytes', 0),
  ...ajuste('include_environment_context', false),
  ...ajuste('skills.include_instructions', false),
  ...ajuste('skills.bundled.enabled', false),
  ...ajuste('analytics.enabled', false),
  ...ajuste('feedback.enabled', false),
  ...ajuste('otel.metrics_exporter', 'none'),
];

export function argumentosCodex(o: { effort: string; esquema: string; instrucoes: string; catalogo: string; leitor?: Pick<Leitor, 'url'>; pasta: string }): string[] {
  return [
    'exec', '--json', '--ephemeral', '--ignore-user-config', '--ignore-rules', '--skip-git-repo-check', '--no-subagents',
    '--web-search', 'disabled', '--sandbox', 'read-only',
    // Uma pasta vazia: o Codex não toca no projeto, que só chega pelo leitor do app.
    '-C', o.pasta,
    '--output-schema', o.esquema,
    ...DESLIGADOS.flatMap((f) => ['--disable', f]),
    '-m', MODELO_CODEX,
    ...LOGIN_CODEX,
    ...ajuste('model_reasoning_effort', o.effort),
    ...ajuste('model_catalog_json', o.catalogo),
    ...ajuste('model_instructions_file', o.instrucoes),
    ...ajuste('approval_policy', 'never'),
    ...SEM_RASTRO,
    ...(o.leitor ? [
      ...ajuste('mcp_servers.leitor.url', o.leitor.url),
      ...ajuste('mcp_servers.leitor.bearer_token_env_var', VARIAVEL_DA_CHAVE),
      ...ajuste('mcp_servers.leitor.required', true),
    ] : []),
    '-',
  ];
}

/** Deixa só o modelo do app no catálogo do próprio Codex, sem terminal e sem edição de arquivos. */
export function catalogoSeguro(bruto: string): object {
  let modelo: Record<string, unknown> | undefined;
  try {
    modelo = (JSON.parse(bruto) as { models?: Record<string, unknown>[] }).models?.find((m) => m.slug === MODELO_CODEX);
  } catch {
    // Cai no aviso abaixo.
  }
  // Sem estes campos não dá para garantir que as ferramentas ficaram desligadas.
  if (!modelo || !('apply_patch_tool_type' in modelo) || !('shell_type' in modelo)) {
    throw falha('nao_instalado', tr('Esta versão do Codex não serve para o app. Atualize com o comando abaixo e clique em "Verificar de novo".'));
  }
  return { models: [{ ...modelo, apply_patch_tool_type: null, shell_type: 'disabled', experimental_supported_tools: [] }] };
}

function perguntar(exe: Executavel, args: string[]): Promise<{ stdout: string; stderr: string }> {
  return new Promise((resolve) => {
    execFile(exe.comando, [...exe.antes, ...args], { cwd: os.tmpdir(), env: ambienteCodex(process.env, exe.casa!), windowsHide: true, timeout: 20_000, maxBuffer: 32_000_000 }, (_erro, stdout, stderr) => resolve({ stdout, stderr }));
  });
}

/** O Codex só diz se há login e de que tipo. Não informa o plano. */
export async function verificarCodex(exe: Executavel): Promise<Conta> {
  const { stdout, stderr } = await perguntar(exe, ['login', 'status', ...LOGIN_CODEX]);
  const estado = `${stdout}\n${stderr}`;
  if (/logged in using chatgpt/i.test(estado)) return { ia: 'chatgpt', cobranca: 'assinatura', plano: null };
  if (/not logged in|logged in using|api key/i.test(estado)) throw falha('sem_login');
  throw falha('outro', tr('O Codex não informou o estado do login. Atualize o Codex e tente de novo.'));
}

/** A OpenAI só aceita formato em que todo campo é obrigatório. O que era opcional passa a aceitar null. */
export function esquemaEstrito(s: Schema): Schema {
  if (Array.isArray(s.type) && s.properties) {
    return { anyOf: [esquemaEstrito({ ...s, type: s.type.find((t) => t !== 'null') }), { type: 'null' }] };
  }
  const estrito = { ...s };
  if (s.items) estrito.items = esquemaEstrito(s.items);
  if (s.properties) {
    estrito.properties = Object.fromEntries(Object.entries(s.properties).map(([k, v]) => [k, esquemaEstrito(v)]));
    estrito.required = Object.keys(s.properties);
    estrito.additionalProperties = false;
  }
  return estrito;
}

interface Evento {
  type?: string;
  message?: string;
  error?: { message?: string };
  item?: { type?: string; text?: string; server?: string; tool?: string };
}

export function classificarCodex(texto: string): Falha {
  if (/usage limit|usage_limit|rate.?limit|insufficient_quota|status:? 429/i.test(texto)) {
    const informado = /try again (?:at|in) ([^\n."]{1,60})/i.exec(texto)?.[1]?.trim();
    return falha('limite', informado ? tr('Horário de renovação informado pelo ChatGPT: {informado}. Seu pedido continua aqui.', { informado }) : undefined);
  }
  if (/not logged in|sign in again|access token|\b401\b/i.test(texto)) return falha('sem_login');
  if (/at capacity|overloaded|not supported when using|model_not_found|does not exist|\b(404|5\d\d)\b/i.test(texto)) return falha('modelo');
  if (/network|error sending request|dns|connect|stream disconnected|timed out/i.test(texto)) return falha('rede');
  const resumo = texto.replace(/\s+/g, ' ').trim().slice(0, 200);
  return falha('outro', resumo ? tr('O Codex respondeu: {resumo}', { resumo }) : tr('O Codex fechou sem responder. Tente de novo.'));
}

/** Terminal, edição de arquivo e busca na web têm outros tipos. */
const PERMITIDOS = ['agent_message', 'reasoning', 'todo_list', 'error'];
const permitido = ({ type = '', tool = '', server }: NonNullable<Evento['item']>) =>
  // "exec" e "wait" são o JavaScript isolado do Codex, sem disco nem rede. É por ele que o leitor é chamado.
  PERMITIDOS.includes(type) || (type === 'tool_call' && ['exec', 'wait'].includes(tool)) || (type === 'mcp_tool_call' && server === 'leitor');

const COMO_LER = `
ARQUIVOS DO PROJETO
O projeto não está na sua pasta atual. Consulte os arquivos dele só com as ferramentas do servidor leitor, usando
caminhos relativos à raiz do projeto. Arquivo com senha ou chave é negado; não tente por outro caminho.
`;

export async function executarCodex(o: Execucao): Promise<unknown> {
  const casa = o.exe.casa!;
  const temporaria = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'wish-prompt-'));
  let leitor: Leitor | undefined;
  try {
    const guardar = async (nome: string, conteudo: string) => {
      const arquivo = path.join(temporaria, nome);
      await fs.promises.writeFile(arquivo, conteudo, 'utf8');
      return arquivo;
    };
    const vazia = path.join(temporaria, 'vazia');
    await fs.promises.mkdir(vazia);
    const catalogo = await guardar('catalogo.json', JSON.stringify(catalogoSeguro((await perguntar(o.exe, ['debug', 'models', '--bundled'])).stdout)));
    const ferramentas: Ferramenta[] = o.ferramentas === 'Read' ? ['ler'] : ['ler', 'listar', 'procurar'];
    // Sem projeto, não há leitor: o Codex fica sem nada para abrir.
    if (o.pasta !== null) leitor = await abrirLeitor(o.pasta, ferramentas);
    const args = argumentosCodex({
      effort: o.effort,
      esquema: await guardar('esquema.json', JSON.stringify(esquemaEstrito(o.schema as Schema))),
      instrucoes: await guardar('instrucoes.md', `${o.instrucoes}\n${leitor ? COMO_LER : ''}`),
      catalogo, leitor, pasta: vazia,
    });
    let resposta = '';
    let erro = '';
    let completo = false;
    return await rodar<Evento>({
      comando: o.exe.comando,
      args: [...o.exe.antes, ...args],
      cwd: vazia,
      env: { ...ambienteCodex(process.env, casa), ...(leitor && { [VARIAVEL_DA_CHAVE]: leitor.chave }) },
      entrada: o.entrada,
      minutos: o.minutos,
      sinal: o.sinal,
      tratar(e, interromper) {
        if (e.item && !permitido(e.item)) interromper(falha('outro', tr('O Codex tentou usar uma ferramenta que o app não permite, e foi encerrado. Atualize o app antes de tentar de novo.')));
        else if (e.type === 'item.completed' && e.item?.type === 'agent_message') resposta = e.item.text ?? '';
        else if (e.type === 'turn.completed') completo = true;
        else if (e.type === 'turn.failed') erro = e.error?.message ?? erro;
        else if (e.type === 'error') erro = e.message ?? erro;
      },
      concluir(codigo, stderr) {
        if (!completo || codigo !== 0) throw classificarCodex(erro || stderr);
        let dados: unknown = null;
        try {
          dados = JSON.parse(resposta);
        } catch {
          // Cai na validação abaixo.
        }
        if (!valida(o.schema, dados)) throw falha('resposta_invalida');
        return dados;
      },
      naoAbriu: (sumiu) => (sumiu ? falha('nao_instalado') : falha('outro', tr('O Windows não conseguiu iniciar o Codex.'))),
    });
  } finally {
    leitor?.fechar();
    await fs.promises.rm(temporaria, { recursive: true, force: true, maxRetries: 3 }).catch(() => undefined);
  }
}
