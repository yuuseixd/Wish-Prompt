/** O que um arquivo de dependências declara. Só o suficiente para comparar duas versões dele. */
export interface Manifesto {
  dependencias: Record<string, string>;
  comandos: Record<string, string>;
  entradas: Record<string, string>;
}

type Leitor = (texto: string) => Partial<Manifesto>;
type Json = Record<string, unknown>;

const LEITORES: [RegExp, Leitor][] = [
  [/^package\.json$/i, lerPackageJson],
  [/^composer\.json$/i, lerComposer],
  [/^(pyproject|cargo|wally)\.toml$/i, lerToml],
  [/^requirements[\w.-]*\.txt$/i, (t) => ({ dependencias: requisitos(t.split('\n')) })],
  [/^go\.mod$/i, lerGoMod],
  [/\.(cs|fs|vb)proj$/i, lerDotnet],
];

export const ehManifesto = (nome: string): boolean => LEITORES.some(([padrao]) => padrao.test(nome));

/** Null quando o arquivo está ilegível, por exemplo no meio de uma edição. */
export function lerManifesto(nome: string, texto: string): Manifesto | null {
  const leitor = LEITORES.find(([padrao]) => padrao.test(nome))?.[1];
  if (!leitor) return null;
  try {
    return { dependencias: {}, comandos: {}, entradas: {}, ...leitor(texto.replace(/^\uFEFF/, '').replaceAll('\r\n', '\n')) };
  } catch {
    return null;
  }
}

/** "^4.17.21" vira "4". Sem número no começo, como "latest" ou um endereço, vale o texto inteiro. */
export function versaoPrincipal(versao: string): string {
  const depois = /^(?:npm:|[\w-]+\/[\w-]+@)/.test(versao) ? versao.slice(versao.lastIndexOf('@') + 1) : versao;
  return /^[\s^~<>=!v]*(\d+)/i.exec(depois)?.[1] ?? versao.trim();
}

const textos = (v: unknown): Record<string, string> =>
  typeof v === 'object' && v !== null && !Array.isArray(v)
    ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, typeof x === 'string' ? x : JSON.stringify(x)]))
    : {};

function lerPackageJson(texto: string): Partial<Manifesto> {
  const j = JSON.parse(texto) as Json;
  const entradas = ['main', 'module', 'browser', 'bin', 'exports'].filter((c) => j[c] !== undefined).map((c) => [c, j[c]]);
  return {
    dependencias: { ...textos(j.peerDependencies), ...textos(j.optionalDependencies), ...textos(j.devDependencies), ...textos(j.dependencies) },
    comandos: textos(j.scripts),
    entradas: textos(Object.fromEntries(entradas)),
  };
}

function lerComposer(texto: string): Partial<Manifesto> {
  const j = JSON.parse(texto) as Json;
  return { dependencias: { ...textos(j['require-dev']), ...textos(j.require) }, comandos: textos(j.scripts) };
}

function requisitos(linhas: string[]): Record<string, string> {
  const achados = linhas.map((l) => /^\s*([A-Za-z0-9][\w.-]*)\s*(?:\[[^\]]*\])?\s*([^;#]*)/.exec(l)).filter((m) => m !== null);
  return Object.fromEntries(achados.map((m) => [m[1]!.toLowerCase(), m[2]!.trim()]));
}

/** Lê só seções, pares chave = valor e listas de texto. É o que estes arquivos usam para declarar dependências. */
function lerToml(texto: string): Partial<Manifesto> {
  const m: Manifesto = { dependencias: {}, comandos: {}, entradas: {} };
  let secao = '';
  let lista: string[] | null = null;
  const aspas = /"([^"]*)"|'([^']*)'/g;
  for (const bruta of texto.split('\n')) {
    const linha = bruta.trim();
    if (!linha || linha.startsWith('#')) continue;
    let resto = linha;
    if (!lista) {
      const titulo = /^\[{1,2}\s*([^\]]+?)\s*\]{1,2}/.exec(linha);
      if (titulo) {
        secao = titulo[1]!.replaceAll('"', '');
        continue;
      }
      const par = /^("?[\w.-]+"?)\s*=\s*(.*)$/.exec(linha);
      if (!par) continue;
      const chave = par[1]!.replaceAll('"', '');
      const valor = par[2]!;
      const deLista = (secao === 'project' && chave === 'dependencies') || /^(project\.optional-dependencies|dependency-groups)$/.test(secao);
      if (deLista && valor.startsWith('[')) {
        lista = [];
        resto = valor.slice(1);
      } else {
        const separada = /(?:^|\.)(?:(?:dev|build|server)-)?dependencies\.([\w-]+)$/.exec(secao);
        if (/(^|\.)((dev|build|server)-)?dependencies$/.test(secao)) {
          m.dependencias[chave] = (valor.startsWith('{') ? /version\s*=\s*"([^"]*)"/.exec(valor)?.[1] ?? valor : valor).replace(/^["']|["']$/g, '');
        } else if (separada) {
          m.dependencias[separada[1]!] ??= '';
          if (chave === 'version') m.dependencias[separada[1]!] = valor.replace(/["']/g, '');
        } else if (/^(project|tool\.poetry)\.scripts$/.test(secao)) {
          m.comandos[chave] = valor.replace(/["']/g, '');
        } else if (/^(bin|lib)$/.test(secao) && chave === 'path') {
          m.entradas[`${secao} ${valor.replace(/["']/g, '')}`] = valor;
        }
        continue;
      }
    }
    lista.push(...[...resto.matchAll(aspas)].map((a) => a[1] ?? a[2] ?? ''));
    if (resto.replace(aspas, '').includes(']')) {
      Object.assign(m.dependencias, requisitos(lista));
      lista = null;
    }
  }
  return m;
}

function lerGoMod(texto: string): Partial<Manifesto> {
  const linhas = texto.split('\n').filter((l) => !l.includes('// indirect'));
  const achados = linhas.map((l) => /^\s*(?:require\s+)?([\w.-]+\.[\w-]+\/\S+)\s+(v\d\S*)/.exec(l)).filter((x) => x !== null);
  return { dependencias: Object.fromEntries(achados.map((x) => [x[1]!, x[2]!])) };
}

function lerDotnet(texto: string): Partial<Manifesto> {
  const achados = [...texto.matchAll(/<PackageReference\s+Include="([^"]+)"(?:[^>]*?Version="([^"]+)")?/g)];
  return { dependencias: Object.fromEntries(achados.map((x) => [x[1]!, x[2] ?? ''])) };
}
