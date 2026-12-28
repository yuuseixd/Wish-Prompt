import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { claudeModel, codexModel, claudeModelName } from '../src/main/model';
import { tempFolder } from './support';

const homeWith = (name: string, text: string) => {
  const home = tempFolder();
  fs.mkdirSync(path.dirname(path.join(home, name)), { recursive: true });
  fs.writeFileSync(path.join(home, name), text);
  return home;
};

describe('chosen model', () => {
  it.each([['{"model":"opus"}', 'opus'], ['\uFEFF{"model":"claude-opus-5-6"}', 'claude-opus-5-6'], ['{"model":"opus[1m]"}', 'opus[1m]'], ['{"theme":"dark"}', undefined], ['{"model":"--settings x"}', undefined], ['{"model":5}', undefined], ['{quebrado', undefined], ['null', undefined]])('Claude Code: %s', (text, expectedValue) => {
    expect(claudeModel({}, homeWith('.claude/settings.json', text))).toBe(expectedValue);
  });

  it.each([['model = "gpt-6.3-astra"\nmodel_reasoning_effort = "high"', 'gpt-6.3-astra'], ['# model = "x"\nmodel_provider = \'y\'\n  model = \'gpt-6.2-sol\' # note', 'gpt-6.2-sol'], ['[profiles.a]\nmodel = "gpt-6-luna"', undefined], ['model = "-c x"', undefined], ['', undefined]])('Codex: %s', (text, expectedValue) => {
    expect(codexModel({}, homeWith('.codex/config.toml', text))).toBe(expectedValue);
  });

  it("follows each program's folder and variable, and with no file there is no choice", () => {
    const home = homeWith('settings.json', '{"model":"sonnet"}');
    fs.writeFileSync(path.join(home, 'config.toml'), 'model = "gpt-6.2-sol"');
    expect(claudeModel({ CLAUDE_CONFIG_DIR: home }, '')).toBe('sonnet');
    expect(claudeModel({ CLAUDE_CONFIG_DIR: home, ANTHROPIC_MODEL: 'haiku' }, '')).toBe('haiku');
    expect(codexModel({ CODEX_HOME: home }, '')).toBe('gpt-6.2-sol');
    expect([claudeModel({}, home), codexModel({}, home)]).toEqual([undefined, undefined]);
  });

  it.each([['claude-opus-5-6', 'Opus 5.6'], ['opus', 'Opus'], ['opus[1m]', 'Opus'], ['claude-haiku-4-5-20251001', 'Haiku 4.5'], ['claude-fable-5-2', 'Fable 5.2']])('%s shows as %s', (model, name) => {
    expect(claudeModelName(model)).toBe(name);
  });
});
