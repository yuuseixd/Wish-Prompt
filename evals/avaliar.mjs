// Avaliação da tradução: interpreta, decide, gera e dá nota a 11 pedidos fixos, com as mesmas funções do app.
// Uso: npm run avaliar                      (só explica, não gasta nada)
//      npm run avaliar -- --rodar           (33 chamadas ou mais ao Claude: consome o limite da assinatura)
//      npm run avaliar -- --rodar --caso cupom,ditado --idioma pt-BR
//      npm run avaliar -- --simular         (confere o próprio script com o Claude Code simulado)
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { createServer } from 'vite';

const AQUI = import.meta.dirname;
const { values: o } = parseArgs({ options: { rodar: { type: 'boolean' }, simular: { type: 'boolean' }, caso: { type: 'string' }, idioma: { type: 'string', default: 'en' } } });
const ler = (nome) => fs.readFileSync(path.join(AQUI, nome), 'utf8');
const casos = JSON.parse(ler('casos.json')).filter((c) => !o.caso || o.caso.split(',').includes(c.id));
if (!casos.length || (o.caso && casos.length !== o.caso.split(',').length)) throw new Error(`Não há caso "${o.caso}" em evals/casos.json.`);
if (!o.rodar && !o.simular) {
  console.log(`Esta avaliação faz cerca de ${casos.length * 3} chamadas ao Claude e consome o limite da sua assinatura.\nPara rodar: npm run avaliar -- --rodar`);
  process.exit();
}

const CRITERIOS = ['fidelidade', 'especificidade', 'proporcao', 'verificabilidade', 'clareza'];
const nota = { type: 'object', additionalProperties: false, required: ['nota', 'motivo'], properties: { nota: { type: 'integer', enum: [1, 2, 3, 4, 5] }, motivo: { type: 'string' } } };
const esquemaJuiz = { type: 'object', additionalProperties: false, required: [...CRITERIOS, 'problema'], properties: { ...Object.fromEntries(CRITERIOS.map((c) => [c, nota])), problema: { type: ['string', 'null'] } } };

const vite = await createServer({ root: path.join(AQUI, '..'), configFile: false, logLevel: 'error', appType: 'custom', server: { middlewareMode: true, ws: false, watch: null } });
const [{ executarClaude, localizarClaude }, { PADRAO }, { carregarContexto, salvarAnalise }, { entradaGeracao }, { Rascunhos }, { Tradutor }, { itensDe }, { ehIdioma }, { definirLingua }] = await Promise.all(
  ['main/claude', 'main/config', 'main/contexto', 'main/prompt', 'main/rascunhos', 'main/tradutor', 'shared/confirmacao', 'shared/tipos', 'shared/lingua'].map((m) => vite.ssrLoadModule(`/src/${m}.ts`)),
);
// Os casos e as notas são de perguntas em português.
definirLingua('pt-BR');
if (!ehIdioma(o.idioma)) throw new Error(`Idioma desconhecido: ${o.idioma}`);

const base = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'avaliacao-')));
const projeto = path.join(base, 'projeto');
fs.cpSync(path.join(AQUI, 'projeto'), projeto, { recursive: true });
salvarAnalise(projeto, JSON.parse(ler('analise.json')), null);
const contexto = carregarContexto(projeto).markdown;
const dicionario = fs.readFileSync(path.join(AQUI, '../resources/dicionario.md'), 'utf8');
if (o.simular) {
  process.env.FALSO_DIR = base;
  fs.writeFileSync(path.join(base, 'falso.json'), ler('simulacao.json'));
}
const exe = o.simular ? { comando: process.execPath, antes: [path.join(AQUI, '../tests/falso-claude.mjs')] } : localizarClaude();

/** Decide como uma pessoa que aceita a recomendação. Os casos com "recusar" conferem se o recusado fica fora. */
function decidir(r, caso) {
  return Object.fromEntries(itensDe(r).filter((i) => !r.respostas[i.id]).map(({ id, tipo }) => {
    if (tipo === 'pergunta') return [id, { valor: String(Math.max(0, [...r.interpretacao.perguntas, r.extra].find((p) => p?.id === id).recomendada)) }];
    return [id, { valor: tipo === 'ajuste' && caso.ajustes === 'recusar' ? 'nao' : 'sim' }];
  }));
}

async function avaliar(caso) {
  const inicio = Date.now();
  const rascunhos = new Rascunhos(path.join(base, caso.id));
  const tradutor = new Tradutor(() => exe, () => PADRAO, rascunhos, () => dicionario, () => o.idioma);
  rascunhos.escreverPedido(projeto, caso.pedido);
  let r = await tradutor.interpretar(projeto);
  for (let vez = 0; vez < 2 && !r.versoes.length; vez++) {
    rascunhos.responder(projeto, decidir(r, caso));
    r = await tradutor.gerar(projeto);
  }
  const { prompt } = r.versoes.at(-1);
  const fontes = entradaGeracao(contexto, r);
  const notas = await executarClaude({
    exe, pasta: projeto, instrucoes: ler('juiz.md'), entrada: `${fontes}\n<prompt_avaliado>\n${prompt}\n</prompt_avaliado>\n`, schema: esquemaJuiz,
    effort: PADRAO.effortTraducao, ferramentas: 'Read,Glob,Grep', minutos: PADRAO.minutosTraducao, sinal: new AbortController().signal,
  });
  const media = CRITERIOS.reduce((s, c) => s + notas[c].nota, 0) / CRITERIOS.length;
  return { ...caso, prompt, notas, media, fontes: fontes.slice(fontes.indexOf('<pedido_original>')), segundos: Math.round((Date.now() - inicio) / 1000) };
}

const fila = [...casos];
const feitos = [];
const falhas = [];
const trabalhar = async () => {
  for (let caso; (caso = fila.shift()); ) {
    try {
      const feito = await avaliar(caso);
      feitos.push(feito);
      console.log(`${feito.media.toFixed(1)}  ${caso.id} (${feito.segundos} s)`);
    } catch (e) {
      const { tipo, mensagem } = e.erro ?? { tipo: 'outro', mensagem: e.message };
      falhas.push({ id: caso.id, mensagem });
      console.log(`ERRO ${caso.id}: ${mensagem}`);
      // Sem limite, login ou internet, os outros casos também falhariam.
      if (['limite', 'sem_login', 'chave_api', 'nao_instalado', 'modelo', 'rede'].includes(tipo)) fila.length = 0;
    }
  }
};
await Promise.all([trabalhar(), trabalhar()]);
await vite.close();
fs.rmSync(base, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });

if (feitos.length) {
  // A nota mais fraca vem primeiro.
  feitos.sort((a, b) => a.media - b.media);
  const geral = feitos.reduce((s, f) => s + f.media, 0) / feitos.length;
  const piorFidelidade = Math.min(...feitos.map((f) => f.notas.fidelidade.nota));
  const completo = feitos.length === casos.length;
  const meta = completo && geral >= 4 && piorFidelidade >= 3;
  const linhas = [
    `# Avaliação da tradução${o.simular ? ' (simulada)' : ''}`, '',
    `Prompt em ${o.idioma}. Média ${geral.toFixed(2)}, pior fidelidade ${piorFidelidade}, ${feitos.length} de ${casos.length} casos. Meta (média 4, fidelidade 3 ou mais): ${meta ? 'atingida' : 'não atingida'}.`,
    'As notas são dadas pelo próprio Claude, então servem para comparar versões e achar o ponto fraco, não como prova final.', '',
    `| Caso | Média | ${CRITERIOS.join(' | ')} | O que mais vale corrigir |`, `| --- | --- |${' --- |'.repeat(CRITERIOS.length + 1)}`,
    ...feitos.map((f) => `| ${f.id} | ${f.media.toFixed(1)} | ${CRITERIOS.map((c) => f.notas[c].nota).join(' | ')} | ${(f.notas.problema ?? '').replace(/[|\n]/g, ' ')} |`),
    ...falhas.map((f) => `\nNão avaliado: ${f.id}. ${f.mensagem}`),
    ...feitos.flatMap((f) => ['', `## ${f.id} (${f.tipo})`, '', ...CRITERIOS.map((c) => `- ${c} ${f.notas[c].nota}: ${f.notas[c].motivo}`), '', '```text', f.fontes.trim(), '```', '', 'Prompt gerado:', '', '```text', f.prompt, '```']),
  ];
  const arquivo = path.join(o.simular ? os.tmpdir() : path.join(AQUI, 'resultados'), `avaliacao-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')}.md`);
  fs.mkdirSync(path.dirname(arquivo), { recursive: true });
  fs.writeFileSync(arquivo, `${linhas.join('\n')}\n`);
  console.log(`\nMédia ${geral.toFixed(2)}, pior fidelidade ${piorFidelidade}. Meta ${meta ? 'atingida' : 'não atingida'}.\nDetalhes: ${arquivo}`);
}
process.exitCode = falhas.length ? 1 : 0;
