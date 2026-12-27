import fs from 'node:fs';
import path from 'node:path';
import { expect, it } from 'vitest';

const pasta = path.join(import.meta.dirname, '../src/renderer/fontes');

it.each(fs.readdirSync(pasta).filter((f) => f.endsWith('.woff2')))('%s está inteira', (f) => {
  // Uma fonte cortada não abre, e a tela cai em outra sem dar erro.
  const b = fs.readFileSync(path.join(pasta, f));
  expect(b.toString('latin1', 0, 4)).toBe('wOF2');
  expect(b.length).toBe(b.readUInt32BE(8));
});
