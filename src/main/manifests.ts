/** What a dependency file declares. Just enough to compare two versions of it. */
export interface Manifest {
  dependencies: Record<string, string>;
  commands: Record<string, string>;
  entry_points: Record<string, string>;
}

type FileReader = (text: string) => Partial<Manifest>;
type Json = Record<string, unknown>;

const READERS: [RegExp, FileReader][] = [
  [/^package\.json$/i, readPackageJson],
  [/^composer\.json$/i, readComposer],
  [/^(pyproject|cargo|wally)\.toml$/i, readToml],
  [/^requirements[\w.-]*\.txt$/i, (t) => ({ dependencies: requirements(t.split('\n')) })],
  [/^go\.mod$/i, readGoMod],
  [/\.(cs|fs|vb)proj$/i, readDotnet],
];

export const isManifest = (name: string): boolean => READERS.some(([pattern]) => pattern.test(name));

/** Null when the file is unreadable, for example in the middle of an edit. */
export function readManifest(name: string, text: string): Manifest | null {
  const reader = READERS.find(([pattern]) => pattern.test(name))?.[1];
  if (!reader) return null;
  try {
    return { dependencies: {}, commands: {}, entry_points: {}, ...reader(text.replace(/^\uFEFF/, '').replaceAll('\r\n', '\n')) };
  } catch {
    return null;
  }
}

/** "^4.17.21" becomes "4". Without a leading number, like "latest" or an address, the whole text counts. */
export function majorVersion(version: string): string {
  const after = /^(?:npm:|[\w-]+\/[\w-]+@)/.test(version) ? version.slice(version.lastIndexOf('@') + 1) : version;
  return /^[\s^~<>=!v]*(\d+)/i.exec(after)?.[1] ?? version.trim();
}

const texts = (v: unknown): Record<string, string> =>
  typeof v === 'object' && v !== null && !Array.isArray(v)
    ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, typeof x === 'string' ? x : JSON.stringify(x)]))
    : {};

function readPackageJson(text: string): Partial<Manifest> {
  const j = JSON.parse(text) as Json;
  const entry_points = ['main', 'module', 'browser', 'bin', 'exports'].filter((c) => j[c] !== undefined).map((c) => [c, j[c]]);
  return {
    dependencies: { ...texts(j.peerDependencies), ...texts(j.optionalDependencies), ...texts(j.devDependencies), ...texts(j.dependencies) },
    commands: texts(j.scripts),
    entry_points: texts(Object.fromEntries(entry_points)),
  };
}

function readComposer(text: string): Partial<Manifest> {
  const j = JSON.parse(text) as Json;
  return { dependencies: { ...texts(j['require-dev']), ...texts(j.require) }, commands: texts(j.scripts) };
}

function requirements(lines: string[]): Record<string, string> {
  const matches = lines.map((l) => /^\s*([A-Za-z0-9][\w.-]*)\s*(?:\[[^\]]*\])?\s*([^;#]*)/.exec(l)).filter((m) => m !== null);
  return Object.fromEntries(matches.map((m) => [m[1]!.toLowerCase(), m[2]!.trim()]));
}

/** Reads only sections, key = value pairs and lists of text. That's what these files use to declare dependencies. */
function readToml(text: string): Partial<Manifest> {
  const m: Manifest = { dependencies: {}, commands: {}, entry_points: {} };
  let sectionName = '';
  let list: string[] | null = null;
  const quote = /"([^"]*)"|'([^']*)'/g;
  for (const raw of text.split('\n')) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    let rest = line;
    if (!list) {
      const title = /^\[{1,2}\s*([^\]]+?)\s*\]{1,2}/.exec(line);
      if (title) {
        sectionName = title[1]!.replaceAll('"', '');
        continue;
      }
      const pair = /^("?[\w.-]+"?)\s*=\s*(.*)$/.exec(line);
      if (!pair) continue;
      const key = pair[1]!.replaceAll('"', '');
      const value = pair[2]!;
      const fromList = (sectionName === 'project' && key === 'dependencies') || /^(project\.optional-dependencies|dependency-groups)$/.test(sectionName);
      if (fromList && value.startsWith('[')) {
        list = [];
        rest = value.slice(1);
      } else {
        const separate = /(?:^|\.)(?:(?:dev|build|server)-)?dependencies\.([\w-]+)$/.exec(sectionName);
        if (/(^|\.)((dev|build|server)-)?dependencies$/.test(sectionName)) {
          m.dependencies[key] = (value.startsWith('{') ? /version\s*=\s*"([^"]*)"/.exec(value)?.[1] ?? value : value).replace(/^["']|["']$/g, '');
        } else if (separate) {
          m.dependencies[separate[1]!] ??= '';
          if (key === 'version') m.dependencies[separate[1]!] = value.replace(/["']/g, '');
        } else if (/^(project|tool\.poetry)\.scripts$/.test(sectionName)) {
          m.commands[key] = value.replace(/["']/g, '');
        } else if (/^(bin|lib)$/.test(sectionName) && key === 'path') {
          m.entry_points[`${sectionName} ${value.replace(/["']/g, '')}`] = value;
        }
        continue;
      }
    }
    list.push(...[...rest.matchAll(quote)].map((a) => a[1] ?? a[2] ?? ''));
    if (rest.replace(quote, '').includes(']')) {
      Object.assign(m.dependencies, requirements(list));
      list = null;
    }
  }
  return m;
}

function readGoMod(text: string): Partial<Manifest> {
  const lines = text.split('\n').filter((l) => !l.includes('// indirect'));
  const matches = lines.map((l) => /^\s*(?:require\s+)?([\w.-]+\.[\w-]+\/\S+)\s+(v\d\S*)/.exec(l)).filter((x) => x !== null);
  return { dependencies: Object.fromEntries(matches.map((x) => [x[1]!, x[2]!])) };
}

function readDotnet(text: string): Partial<Manifest> {
  const matches = [...text.matchAll(/<PackageReference\s+Include="([^"]+)"(?:[^>]*?Version="([^"]+)")?/g)];
  return { dependencies: Object.fromEntries(matches.map((x) => [x[1]!, x[2] ?? ''])) };
}
