import fs from 'node:fs';
import path from 'node:path';
import { expect, it } from 'vitest';

const folder = path.join(import.meta.dirname, '../src/renderer/fonts');

it.each(fs.readdirSync(folder).filter((f) => f.endsWith('.woff2')))('%s is intact', (f) => {
  // A truncated font doesn't open, and the screen falls back to another without an error.
  const b = fs.readFileSync(path.join(folder, f));
  expect(b.toString('latin1', 0, 4)).toBe('wOF2');
  expect(b.length).toBe(b.readUInt32BE(8));
});
