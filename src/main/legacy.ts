// Up to version 0.19, the app saved its files under Portuguese names.
// This is the only place that still knows them: it converts what it finds to the current format, once.
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { NO_PROJECT } from '../shared/types';
import { writeAtomic } from './file';

type Names = Record<string, string>;

const QUESTION: Names = { texto: 'text', opcoes: 'choices', recomendada: 'recommendedOption', motivo: 'reason' };
const DRAFT: Names = {
  ...QUESTION,
  pasta: 'folder', rascunho: 'draft', arquivadoEm: 'archivedAt', pedido: 'request', escolha: 'choice', lingua: 'language',
  interpretacao: 'interpretation', entendimento: 'understanding', perguntas: 'questions', premissas: 'assumptions', ajustes: 'suggestions',
  avisos: 'notices', arquivos_relevantes: 'relevant_files', texto_no_prompt: 'prompt_text', recomendado: 'recommended', risco: 'risk',
  entregas: 'deliverables', fatos: 'facts', arquivo: 'file', respostas: 'answers', valor: 'value',
  versoes: 'versions', criadaEm: 'createdAt', idioma: 'promptLanguage', destino: 'destination', titulo: 'title',
  termos_usados: 'terms_used', termo: 'term', effort_sugerido: 'suggested_effort', imagens: 'images',
};
const ANALYSIS: Names = {
  versao: 'version', analisadoEm: 'analyzedAt', hashMarkdown: 'markdownHash', analise: 'analysis',
  nome: 'name', resumo: 'summary', entradas: 'entry_points', comandos: 'commands', rodar: 'run', testar: 'test', compilar: 'build',
  estrutura: 'structure', caminho: 'filePath', funcao: 'purpose', convencoes: 'conventions', regras_de_negocio: 'business_rules',
  regra: 'rule', evidencia: 'evidence', areas_sensiveis: 'sensitive_areas', duvidas: 'open_questions',
};
const SNAPSHOT: Names = {
  analisadoEm: 'analyzedAt', foto: 'snapshot', versao: 'version', comGit: 'withGit', arquivos: 'files', pastas: 'folders',
  manifestos: 'manifests', dependencias: 'dependencies', comandos: 'commands', entradas: 'entry_points',
};
const PROJECT: Names = { pasta: 'folder', nome: 'name', analisadoEm: 'analyzedAt' };
const PREFERENCES: Names = { tema: 'theme', voz: 'voice', fala: 'speech', idioma: 'promptLanguage', ia: 'ai', aceitaUso: 'acceptsUsage' };
const CONFIG: Names = { effortAnalise: 'analysisEffort', effortTraducao: 'promptEffort', minutosAnalise: 'analysisMinutes', minutosTraducao: 'promptMinutes' };

/** Objects whose keys are data, such as a file path or a package name: only what is inside is converted. */
const DRAFT_DATA = ['respostas'];
const SNAPSHOT_DATA = ['arquivos', 'manifestos', 'dependencias', 'comandos', 'entradas'];

/** Fixed values, by the new name of the field. Text the person or the AI wrote is never touched. */
const VALUES: Record<string, Names> = {
  folder: { '*sem projeto*': NO_PROJECT },
  language: { outra: 'other' },
  destination: { agente: 'agent', externo: 'external' },
  value: { sim: 'yes', nao: 'no', livre: 'free' },
  voice: { ia: 'ai', claude: 'ai' },
};
const DELIVERABLES: Names = { codigo: 'code', imagem: 'image', documento: 'document', outro: 'other' };
VALUES.deliverables = VALUES.choice = DELIVERABLES;

const own = (names: Names | undefined, key: string) => (names && Object.hasOwn(names, key) ? names[key]! : key);

function convert(value: unknown, names: Names, data: string[] = [], field = ''): unknown {
  if (typeof value === 'string') return own(VALUES[field], value);
  if (Array.isArray(value)) return value.map((v) => convert(v, names, data, field));
  if (typeof value !== 'object' || value === null) return value;
  return Object.fromEntries(Object.entries(value).map(([key, v]) => {
    const name = own(names, key);
    if (!data.includes(key) || typeof v !== 'object' || v === null) return [name, convert(v, names, data, name)];
    return [name, Object.fromEntries(Object.entries(v).map(([k, x]) => [k, convert(x, names, data)]))];
  }));
}

/** Writes the new file before deleting the old one: a crash halfway loses nothing, and the next opening finishes the job. */
function move(from: string, to: string, translate: (text: string) => string): void {
  if (!fs.existsSync(from) || fs.existsSync(to)) return;
  writeAtomic(to, translate(fs.readFileSync(from, 'utf8').replace(/^\uFEFF/, '')));
  fs.rmSync(from);
}

const json = (names: Names, data?: string[]) => (text: string) => JSON.stringify(convert(JSON.parse(text), names, data));
/** An unreadable line stays as it is: it may hold a recoverable request. */
const jsonLines = (text: string) => text.split('\n').map((line) => {
  try {
    return line && json(DRAFT, DRAFT_DATA)(line);
  } catch {
    return line;
  }
}).join('\n');

/** One file that fails doesn't stop the others. It stays where it is, and the next opening tries again. */
function attempt(task: () => void): void {
  try {
    task();
  } catch {
    // Open in another program, or unreadable.
  }
}

const hashOf = (folder: string) => createHash('sha256').update(folder).digest('hex').slice(0, 32);

/** Projects, requests, history and preferences, in the app's data folder. The ChatGPT sign-in doesn't change place. */
export function convertUserData(dir: string): void {
  const at = (...names: string[]) => path.join(dir, ...names);
  attempt(() => move(at('projetos.json'), at('projects.json'), json(PROJECT)));
  // The first versions saved only the last project.
  attempt(() => move(at('estado.json'), at('projects.json'), (text) => {
    const { ultimaPasta: folder } = JSON.parse(text) as { ultimaPasta?: unknown };
    return JSON.stringify(typeof folder === 'string' ? [{ folder, name: path.basename(folder), analyzedAt: null }] : []);
  }));
  attempt(() => move(at('preferencias.json'), at('preferences.json'), json(PREFERENCES)));
  attempt(() => {
    const config = fs.existsSync(at('config.json')) ? fs.readFileSync(at('config.json'), 'utf8') : '';
    if (Object.keys(CONFIG).some((k) => config.includes(`"${k}"`))) writeAtomic(at('config.json'), json(CONFIG)(config));
  });

  if (fs.existsSync(at('pedidos'))) {
    attempt(() => fs.mkdirSync(at('requests'), { recursive: true }));
    for (const name of fs.readdirSync(at('pedidos'))) {
      // The file name comes from the project folder, and Just Prompt has a new one.
      const to = at('requests', name.replace(hashOf('*sem projeto*'), hashOf(NO_PROJECT)).replace(/\.historico\.jsonl$/, '.history.jsonl').replace(/\.ilegivel$/, '.unreadable'));
      const translate = name.endsWith('.json') ? json(DRAFT, DRAFT_DATA) : name.endsWith('.jsonl') ? jsonLines : (text: string) => text;
      attempt(() => move(at('pedidos', name), to, translate));
    }
    // Only goes away once it's empty.
    attempt(() => fs.rmdirSync(at('pedidos')));
  }
  // Working folders the app creates again under the new names.
  for (const name of ['ditado', 'ditado-chatgpt', 'anexos', 'atualizacao']) attempt(() => fs.rmSync(at(name), { recursive: true, force: true }));
}

/** Name of the context folder up to version 0.16. No AI may read it. */
export const OLD_CONTEXT_FOLDER = '.tradutor';
export const OLD_CONTEXT_FILE = 'contexto.json';

/** The context, the analysis and the snapshot of a project, inside the folder the app created in it. */
export function convertContext(dir: string): void {
  const at = (name: string) => path.join(dir, name);
  if (!fs.existsSync(at(OLD_CONTEXT_FILE)) || fs.existsSync(at('context.json'))) return;
  if (fs.existsSync(at('CONTEXTO.md')) && !fs.existsSync(at('CONTEXT.md'))) fs.renameSync(at('CONTEXTO.md'), at('CONTEXT.md'));
  attempt(() => move(at('fotografia.json'), at('snapshot.json'), json(SNAPSHOT, SNAPSHOT_DATA)));
  // Last on purpose: while it's here, the conversion isn't finished.
  attempt(() => move(at(OLD_CONTEXT_FILE), at('context.json'), (text) => {
    const { lingua: _, ...saved } = JSON.parse(text) as Record<string, unknown>;
    return `${JSON.stringify(convert(saved, ANALYSIS), null, 2)}\n`;
  }));
}

/** Lines the app wrote in the project's own files, and how they are written now. */
export const OLD_LINES: [file: string, line: RegExp, replacement: string][] = [
  ['.gitignore', /^(\/?)\.tradutor(?=\/?[ \t]*\r?$)/gm, '$1.wish-prompt'],
  ['CLAUDE.md', /^([ \t]*@)\.(?:tradutor|wish-prompt)\/CONTEXTO\.md(?=[ \t]*\r?$)/gm, '$1.wish-prompt/CONTEXT.md'],
];
