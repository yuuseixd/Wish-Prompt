import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const read = (file: string): string => {
  try {
    return fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '');
  } catch {
    return '';
  }
};
/** Goes as a program argument, so nothing that looks like an option or has a space gets through. */
const name = (v: unknown): string | undefined => (typeof v === 'string' && /^\w[\w.:/@[\]-]{0,199}$/.test(v.trim()) ? v.trim() : undefined);

/** Model chosen in Claude Code, such as "opus" or "claude-opus-5-6". Undefined: the person did not choose. Nothing else in the file is used. */
export function claudeModel(env: NodeJS.ProcessEnv = process.env, home = os.homedir()): string | undefined {
  let saved: unknown;
  try {
    saved = (JSON.parse(read(path.join(env.CLAUDE_CONFIG_DIR || path.join(home, '.claude'), 'settings.json'))) as { model?: unknown } | null)?.model;
  } catch {
    // With no file or with invalid JSON, the account's default applies.
  }
  return name(env.ANTHROPIC_MODEL) ?? name(saved);
}

/** Model chosen in Codex, stored before the first section of config.toml. The sign-in, in another file, is not read. */
export function codexModel(env: NodeJS.ProcessEnv = process.env, home = os.homedir()): string | undefined {
  const general = read(path.join(env.CODEX_HOME || path.join(home, '.codex'), 'config.toml')).split(/^\s*\[/m)[0]!;
  return name(/^\s*model\s*=\s*(["'])(.*?)\1/m.exec(general)?.[2]);
}

/** "claude-opus-5-6" becomes "Opus 5.6". An alias such as "opus" has no version: Claude Code decides it. */
export function claudeModelName(model: string): string {
  const [family = '', ...version] = model.replace(/^claude-|\[.*$|-\d{8}$/g, '').split('-');
  return [family.charAt(0).toUpperCase() + family.slice(1), version.join('.')].filter(Boolean).join(' ');
}
