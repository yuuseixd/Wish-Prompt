import assert from 'node:assert/strict';
import { test } from 'node:test';
import { baixarEstoque } from '../src/servicos/estoque.js';

test('recusa quando falta estoque', () => {
  const banco = { prepare: () => ({ run: () => ({ changes: 0 }) }) };
  assert.throws(() => baixarEstoque(banco, 1, 2), /sem estoque/);
});
