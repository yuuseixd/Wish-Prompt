import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { expect, it } from 'vitest';
import { PORTUGUESE, spaced } from './portuguese';

const ROOT = path.join(import.meta.dirname, '..');
/** The only files that need Portuguese: they read what older versions saved, or look for Portuguese. */
const ALLOWED = ['src/main/legacy.ts', 'tests/legacy.test.ts', 'tests/portuguese.ts'];
/** What has to be written exactly like this: names shared with installed versions, and words of a person or an AI. */
const EXACT = ['--aplicar-atualizacao', '--atualizado', '.atualizacao', 'falha.txt', '.nova', '--criar-chave', 'tradutor-de-prompts', 'café', 'Café', 'édition', 'naïve', 'Façade', 'façade', "'Sim', 'Não'", 'outr[ao]', "'Outra'", 'Português'];
/** Notes and tools of the author that don't go to GitHub. */
const PRIVATE = /^(prototipo|divulgacao|evals\/results)\/|^(PROGRESSO|INSTRUCOES-WISH-PROMPT)\.md$|^Testar login\.cmd$|^scripts\/(exportar|publicar)\.mjs$/;

it('everything that goes to GitHub is in English', () => {
  const files = execFileSync('git', ['ls-files', '-co', '--exclude-standard'], { cwd: ROOT, encoding: 'utf8' }).split('\n')
    .filter((f) => f && !PRIVATE.test(f) && !ALLOWED.includes(f) && fs.existsSync(path.join(ROOT, f)));
  expect(files.length).toBeGreaterThan(80);
  const found = files.filter((f) => PORTUGUESE.test(spaced(f)));
  for (const f of files) {
    if (!/\.(ts|tsx|mjs|json|md|css|html|yml|cmd|ps1)$|\.gitignore$/.test(f) || f === 'package-lock.json') continue;
    fs.readFileSync(path.join(ROOT, f), 'utf8').split('\n').forEach((line, i) => {
      const rest = EXACT.reduce((t, x) => t.replaceAll(x, ''), line);
      const [word] = PORTUGUESE.exec(spaced(rest)) ?? [];
      if (word) found.push(`${f}:${i + 1} ${word}: ${line.trim().slice(0, 120)}`);
    });
  }
  expect(found).toEqual([]);
});
