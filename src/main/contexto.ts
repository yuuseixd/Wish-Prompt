import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { dataCurta, lingua, tr, trEm, type Lingua } from '../shared/lingua';
import { LINHA_COMPARTILHAR, PASTA_DO_CONTEXTO, type Analise, type Contexto, type EstadoAnalise, type ResultadoAnalise } from '../shared/tipos';
import { gravarAtomico } from './arquivo';
import { Falha } from './erros';
import { comparar, registrarEscrita, type Fotografia } from './fotografia';
import { esquemaAnalise, valida } from './schema';

interface Salvo {
  versao: 1;
  analisadoEm: string;
  /** Hash do CONTEXTO.md gerado. Se o arquivo no disco for diferente, a pessoa editou. */
  hashMarkdown: string;
  /** Língua do CONTEXTO.md. Ausente nas análises antigas, todas em português. */
  lingua?: Lingua;
  analise: Analise;
}

const normalizar = (texto: string) => texto.replace(/^\uFEFF/, '').replaceAll('\r\n', '\n');
const hash = (texto: string) => createHash('sha256').update(normalizar(texto)).digest('hex');
/** Nome da pasta até a versão 0.16. */
const PASTA_ANTIGA = '.tradutor';
const caminhos = (pasta: string) => {
  const [nova, antiga] = [PASTA_DO_CONTEXTO, PASTA_ANTIGA].map((p) => path.join(pasta, p)) as [string, string];
  // Vale a antiga enquanto ela não puder ser renomeada.
  const dir = !fs.existsSync(nova) && fs.existsSync(antiga) ? antiga : nova;
  return { dir, json: path.join(dir, 'contexto.json'), md: path.join(dir, 'CONTEXTO.md'), foto: path.join(dir, 'fotografia.json') };
};

export function gerarMarkdown(a: Analise, analisadoEm: string, qual: Lingua): string {
  const linha = (t: string) => t.replace(/\s+/g, ' ').trim();
  const lista = (titulo: string, itens: string[]) => (itens.length ? [`## ${titulo}`, '', ...itens.map((i) => `- ${linha(i)}`), ''] : []);
  const { rodar, testar, compilar } = a.comandos;
  const comandos = [[trEm(qual, 'rodar'), rodar], [trEm(qual, 'testar'), testar], [trEm(qual, 'compilar'), compilar]].filter((c) => c[1] !== null);
  return [
    `# ${linha(a.nome)}`,
    '',
    `> ${trEm(qual, 'Contexto gerado pelo Wish Prompt em {data}. Pode corrigir: o seu texto prevalece.', { data: dataCurta(analisadoEm, qual) })}`,
    '',
    a.resumo.trim(),
    '',
    ...lista(trEm(qual, 'Stack'), a.stack),
    ...lista(trEm(qual, 'Pontos de entrada'), a.entradas),
    ...lista(trEm(qual, 'Comandos'), comandos.map(([nome, comando]) => `${nome}: ${comando}`)),
    ...lista(trEm(qual, 'Estrutura'), a.estrutura.map((e) => `${e.caminho}: ${e.funcao}`)),
    ...lista(trEm(qual, 'Convenções'), a.convencoes),
    ...lista(trEm(qual, 'Regras de negócio'), a.regras_de_negocio.map((r) => `${r.regra} (${r.evidencia})`)),
    ...lista(trEm(qual, 'Áreas sensíveis'), a.areas_sensiveis),
    ...lista(trEm(qual, 'Dúvidas'), a.duvidas),
  ].join('\n');
}

function ler(arquivo: string): string | null {
  try {
    return fs.readFileSync(arquivo, 'utf8');
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw e;
  }
}

function lerSalvo(pasta: string): Salvo | null {
  try {
    const salvo = JSON.parse(ler(caminhos(pasta).json) ?? 'null') as Salvo | null;
    const ok = salvo?.versao === 1 && !Number.isNaN(Date.parse(salvo.analisadoEm)) && valida(esquemaAnalise, salvo.analise);
    return ok ? salvo : null;
  } catch {
    return null;
  }
}

function escrever(pasta: string, arquivo: string, texto: string): void {
  const { dir } = caminhos(pasta);
  fs.mkdirSync(dir, { recursive: true });
  // Um projeto de terceiros não pode desviar a gravação para fora dele.
  for (const alvo of [dir, arquivo]) {
    if (fs.lstatSync(alvo, { throwIfNoEntry: false })?.isSymbolicLink()) {
      throw new Falha('contexto', tr('{alvo} é um atalho para outro lugar. Remova o atalho e tente de novo.', { alvo }));
    }
  }
  gravarAtomico(arquivo, texto);
}

export function carregarContexto(pasta: string): Contexto | null {
  const salvo = lerSalvo(pasta);
  if (!salvo) return null;
  // Sem o CONTEXTO.md, a versão legível é refeita a partir dos dados.
  const markdown = normalizar(ler(caminhos(pasta).md) ?? gerarMarkdown(salvo.analise, salvo.analisadoEm, salvo.lingua ?? 'pt-BR'));
  return {
    nome: salvo.analise.nome,
    resumo: salvo.analise.resumo,
    analisadoEm: salvo.analisadoEm,
    markdown,
    editado: hash(markdown) !== salvo.hashMarkdown,
  };
}

/** A data liga a fotografia à análise: se uma das gravações falhar, elas não combinam e a comparação não é usada. */
const gravarFoto = (pasta: string, analisadoEm: string, foto: Fotografia) => escrever(pasta, caminhos(pasta).foto, JSON.stringify({ analisadoEm, foto }));

function lerFoto(pasta: string, analisadoEm: string): Fotografia | null {
  try {
    const salva = JSON.parse(ler(caminhos(pasta).foto) ?? 'null') as { analisadoEm: string; foto: Fotografia } | null;
    return salva?.analisadoEm === analisadoEm && salva.foto.versao === 1 ? salva.foto : null;
  } catch {
    return null;
  }
}

function gravar(pasta: string, { analise, analisadoEm, lingua: qual, foto }: Nova, trocarMarkdown: boolean): Contexto {
  const { md, json } = caminhos(pasta);
  const markdown = gerarMarkdown(analise, analisadoEm, qual);
  const salvo: Salvo = { versao: 1, analisadoEm, hashMarkdown: hash(markdown), lingua: qual, analise };
  if (trocarMarkdown) escrever(pasta, md, markdown);
  escrever(pasta, json, `${JSON.stringify(salvo, null, 2)}\n`);
  if (foto) gravarFoto(pasta, analisadoEm, foto);
  return carregarContexto(pasta)!;
}

interface Nova {
  analise: Analise;
  analisadoEm: string;
  lingua: Lingua;
  foto: Fotografia | null;
}

const pendentes = new Map<string, Nova & { atual: string }>();

export function salvarAnalise(pasta: string, analise: Analise, foto: Fotografia | null = null): ResultadoAnalise {
  const analisadoEm = new Date().toISOString();
  pendentes.delete(pasta);
  const primeira = !fs.existsSync(caminhos(pasta).dir);
  const bruto = ler(caminhos(pasta).md);
  const nova: Nova = { analise, analisadoEm, lingua: lingua(), foto };
  const novo = gerarMarkdown(analise, analisadoEm, nova.lingua);
  if (bruto !== null && hash(bruto) !== lerSalvo(pasta)?.hashMarkdown && hash(bruto) !== hash(novo)) {
    const atual = normalizar(bruto);
    pendentes.set(pasta, { ...nova, atual });
    return { tipo: 'conflito', atual, novo };
  }
  const contexto = gravar(pasta, nova, true);
  return { tipo: 'salvo', contexto, perguntarGitignore: primeira && usaGit(pasta) && !jaIgnorado(pasta) };
}

export function resolverConflito(pasta: string, usarNova: boolean): Contexto {
  const pendente = pendentes.get(pasta);
  if (!pendente) throw new Falha('contexto', tr('Esta comparação não vale mais. Analise o projeto de novo.'));
  if (usarNova && normalizar(ler(caminhos(pasta).md) ?? '') !== pendente.atual) {
    pendentes.delete(pasta);
    throw new Falha('contexto', tr('O CONTEXTO.md mudou enquanto você comparava, então nada foi substituído. Analise o projeto de novo.'));
  }
  const contexto = gravar(pasta, pendente, usarNova);
  pendentes.delete(pasta);
  return contexto;
}

export function salvarEdicao(pasta: string, texto: string, original: string): Contexto {
  const atual = carregarContexto(pasta);
  if (!atual) throw new Falha('contexto', tr('Este projeto ainda não tem contexto. Analise primeiro.'));
  if (atual.markdown !== normalizar(original)) {
    throw new Falha('contexto', tr('O CONTEXTO.md foi alterado fora do app. Copie seu texto, feche e abra o contexto de novo.'));
  }
  escrever(pasta, caminhos(pasta).md, normalizar(texto));
  return carregarContexto(pasta)!;
}

function usaGit(pasta: string): boolean {
  for (let dir = pasta; ; dir = path.dirname(dir)) {
    if (fs.existsSync(path.join(dir, '.git'))) return true;
    if (dir === path.dirname(dir)) return false;
  }
}

const jaIgnorado = (pasta: string) => /^\/?\.wish-prompt\/?\s*$/m.test(ler(path.join(pasta, '.gitignore')) ?? '');

/** Diz se a análise salva ainda vale. Só lê arquivos: não chama o Claude. */
export async function conferirAnalise(pasta: string): Promise<EstadoAnalise> {
  const contexto = carregarContexto(pasta);
  const foto = contexto && lerFoto(pasta, contexto.analisadoEm);
  return foto ? comparar(pasta, foto, contexto.markdown) : { estado: 'sem_base' };
}

/** O que o próprio app escreve no projeto não conta como projeto alterado. */
async function escreverNoProjeto(pasta: string, nome: string, gravarArquivo: () => void): Promise<void> {
  const analisadoEm = lerSalvo(pasta)?.analisadoEm;
  const foto = analisadoEm && lerFoto(pasta, analisadoEm);
  if (foto) gravarFoto(pasta, analisadoEm, await registrarEscrita(pasta, foto, nome, gravarArquivo));
  else gravarArquivo();
}

/** Projeto analisado até a 0.16: renomeia a pasta e as linhas que o app escreveu no .gitignore e no CLAUDE.md. */
export async function adotarPastaNova(pasta: string): Promise<void> {
  const [nova, antiga] = [PASTA_DO_CONTEXTO, PASTA_ANTIGA].map((p) => path.join(pasta, p)) as [string, string];
  if (fs.existsSync(nova) || !fs.lstatSync(antiga, { throwIfNoEntry: false })?.isDirectory()) return;
  try {
    // Só a pasta que o app criou.
    if (!fs.existsSync(path.join(antiga, 'contexto.json'))) return;
    fs.renameSync(antiga, nova);
  } catch {
    // Aberta em outro programa: continua valendo com o nome antigo, e tenta de novo na próxima vez.
    return;
  }
  const linhas: [string, RegExp][] = [['.gitignore', /^(\/?)\.tradutor(?=\/?[ \t]*\r?$)/gm], ['CLAUDE.md', /^([ \t]*@)\.tradutor(?=\/CONTEXTO\.md[ \t]*\r?$)/gm]];
  for (const [nome, linha] of linhas) {
    const arquivo = path.join(pasta, nome);
    try {
      if (!fs.lstatSync(arquivo, { throwIfNoEntry: false })?.isFile()) continue;
      const bruto = fs.readFileSync(arquivo);
      const texto = bruto.toString('utf8');
      const novo = texto.replace(linha, `$1${PASTA_DO_CONTEXTO}`);
      // Arquivo em outra codificação sairia estragado: fica como está.
      if (novo !== texto && Buffer.from(texto).equals(bruto)) await escreverNoProjeto(pasta, nome, () => fs.writeFileSync(arquivo, novo));
    } catch {
      // Arquivo protegido: a pessoa ainda pode acrescentar a linha pelo app.
    }
  }
}

async function acrescentarLinha(pasta: string, nome: string, linha: string): Promise<void> {
  const arquivo = path.join(pasta, nome);
  if (fs.lstatSync(arquivo, { throwIfNoEntry: false })?.isSymbolicLink()) {
    throw new Falha('contexto', tr('{arquivo} é um atalho para outro arquivo. Acrescente a linha {linha} à mão.', { arquivo, linha }));
  }
  const atual = ler(arquivo) ?? '';
  const quebra = atual.includes('\r\n') ? '\r\n' : '\n';
  await escreverNoProjeto(pasta, nome, () => fs.appendFileSync(arquivo, `${atual && !atual.endsWith('\n') ? quebra : ''}${linha}${quebra}`, 'utf8'));
}

export async function ignorarNoGit(pasta: string): Promise<void> {
  if (!jaIgnorado(pasta)) await acrescentarLinha(pasta, '.gitignore', `${PASTA_DO_CONTEXTO}/`);
}

export function jaCompartilhado(pasta: string): boolean {
  try {
    return (ler(path.join(pasta, 'CLAUDE.md')) ?? '').split('\n').some((l) => l.trim() === LINHA_COMPARTILHAR);
  } catch {
    return false;
  }
}

export async function compartilhar(pasta: string): Promise<void> {
  if (!jaCompartilhado(pasta)) await acrescentarLinha(pasta, 'CLAUDE.md', LINHA_COMPARTILHAR);
}
