import fs from 'node:fs';
import { OLD_CONTEXT_FOLDER } from './legacy';

const EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'];

/** The only place with effort and time limits. A config.json in userData can override the values. */
export const DEFAULTS = {
  analysisEffort: 'high',
  promptEffort: 'medium',
  analysisMinutes: 15,
  promptMinutes: 5,
};

export type Config = typeof DEFAULTS;

export function readConfig(file: string): Config {
  let stored: Partial<Record<keyof Config, unknown>> = {};
  try {
    stored = (JSON.parse(fs.readFileSync(file, 'utf8')) as typeof stored | null) ?? {};
  } catch {
    // With no file or invalid JSON, the defaults apply.
  }
  const effort = (v: unknown, fallback: string) => (EFFORTS.includes(v as string) ? (v as string) : fallback);
  const minutes = (v: unknown, fallback: number) => (typeof v === 'number' && v > 0 && v <= 120 ? v : fallback);
  return {
    analysisEffort: effort(stored.analysisEffort, DEFAULTS.analysisEffort),
    promptEffort: effort(stored.promptEffort, DEFAULTS.promptEffort),
    analysisMinutes: minutes(stored.analysisMinutes, DEFAULTS.analysisMinutes),
    promptMinutes: minutes(stored.promptMinutes, DEFAULTS.promptMinutes),
  };
}

/** The only place that says what does and doesn't count as a project change. */
export const CHANGE = {
  /** Fraction of files created, removed or moved that already calls for a new analysis. */
  fileLimit: 0.2,
  /** Folders tracked from the project root. */
  folderLevels: 2,
  /** Installed dependencies, builds, caches and logs. Whatever is in .gitignore stays out too. */
  ignoredFolders: [
    '.git', '.wish-prompt', OLD_CONTEXT_FOLDER, 'node_modules', 'bower_components', '.venv', 'venv', '__pycache__',
    'dist', 'out', 'build', 'target', 'bin', 'obj', '.next', '.nuxt', '.output', '.gradle', '.vs',
    '.cache', '.turbo', '.parcel-cache', '.pytest_cache', '.mypy_cache', 'coverage', 'logs',
  ],
  ignoredFiles: [/\.log$/i, /^thumbs\.db$/i, /^desktop\.ini$/i, /^\.ds_store$/i, /\.tsbuildinfo$/i],
  /** Files where any edit counts, because they change the build. */
  buildConfig: [
    /^(electron\.)?(vite|vitest|webpack|rollup|rolldown|esbuild|tsup|next|nuxt|svelte|astro|metro|babel|postcss|tailwind)\.config\.\w+$/i,
    /^tsconfig(\..+)?\.json$/i, /^\.babelrc(\..+)?$/i, /^electron-builder\.(ya?ml|json5?|toml|js|cjs)$/i,
    /^(angular|nx|turbo|lerna)\.json$/i, /^pnpm-workspace\.yaml$/i, /^(.+\.)?project\.json$/i,
    /^(gnu)?makefile$/i, /^justfile$/i, /^cmakelists\.txt$/i, /^dockerfile(\..+)?$/i, /^(docker-)?compose(\..+)?\.ya?ml$/i,
    /^(build|settings)\.gradle(\.kts)?$/i, /^pom\.xml$/i, /^gemfile$/i, /^pubspec\.yaml$/i, /^setup\.(py|cfg)$/i,
  ],
};
