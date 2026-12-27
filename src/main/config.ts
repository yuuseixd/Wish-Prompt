import fs from 'node:fs';

const ESFORCOS = ['low', 'medium', 'high', 'xhigh', 'max'];

/** Único lugar com effort e tempo limite. Um config.json em userData pode trocar os valores. */
export const PADRAO = {
  effortAnalise: 'high',
  effortTraducao: 'medium',
  minutosAnalise: 15,
  minutosTraducao: 5,
};

export type Config = typeof PADRAO;

export function lerConfig(arquivo: string): Config {
  let lido: Partial<Record<keyof Config, unknown>> = {};
  try {
    lido = (JSON.parse(fs.readFileSync(arquivo, 'utf8')) as typeof lido | null) ?? {};
  } catch {
    // Sem arquivo ou com JSON inválido, valem os padrões.
  }
  const effort = (v: unknown, padrao: string) => (ESFORCOS.includes(v as string) ? (v as string) : padrao);
  const minutos = (v: unknown, padrao: number) => (typeof v === 'number' && v > 0 && v <= 120 ? v : padrao);
  return {
    effortAnalise: effort(lido.effortAnalise, PADRAO.effortAnalise),
    effortTraducao: effort(lido.effortTraducao, PADRAO.effortTraducao),
    minutosAnalise: minutos(lido.minutosAnalise, PADRAO.minutosAnalise),
    minutosTraducao: minutos(lido.minutosTraducao, PADRAO.minutosTraducao),
  };
}

/** Único lugar com o que conta, ou não, como alteração do projeto. */
export const ALTERACAO = {
  /** Fração dos arquivos criados, removidos ou movidos que já pede nova análise. */
  limiteDeArquivos: 0.2,
  /** Pastas acompanhadas a partir da raiz do projeto. */
  niveisDePasta: 2,
  /** Dependências instaladas, builds, caches e logs. O que estiver no .gitignore também fica de fora. */
  pastasIgnoradas: [
    '.git', '.wish-prompt', '.tradutor', 'node_modules', 'bower_components', '.venv', 'venv', '__pycache__',
    'dist', 'out', 'build', 'target', 'bin', 'obj', '.next', '.nuxt', '.output', '.gradle', '.vs',
    '.cache', '.turbo', '.parcel-cache', '.pytest_cache', '.mypy_cache', 'coverage', 'logs',
  ],
  arquivosIgnorados: [/\.log$/i, /^thumbs\.db$/i, /^desktop\.ini$/i, /^\.ds_store$/i, /\.tsbuildinfo$/i],
  /** Arquivos em que qualquer edição conta, porque mudam o build. */
  configuracaoDeBuild: [
    /^(electron\.)?(vite|vitest|webpack|rollup|rolldown|esbuild|tsup|next|nuxt|svelte|astro|metro|babel|postcss|tailwind)\.config\.\w+$/i,
    /^tsconfig(\..+)?\.json$/i, /^\.babelrc(\..+)?$/i, /^electron-builder\.(ya?ml|json5?|toml|js|cjs)$/i,
    /^(angular|nx|turbo|lerna)\.json$/i, /^pnpm-workspace\.yaml$/i, /^(.+\.)?project\.json$/i,
    /^(gnu)?makefile$/i, /^justfile$/i, /^cmakelists\.txt$/i, /^dockerfile(\..+)?$/i, /^(docker-)?compose(\..+)?\.ya?ml$/i,
    /^(build|settings)\.gradle(\.kts)?$/i, /^pom\.xml$/i, /^gemfile$/i, /^pubspec\.yaml$/i, /^setup\.(py|cfg)$/i,
  ],
};
