import assert from 'node:assert/strict';
import { test } from 'node:test';
import { takeFromStock } from '../src/services/stock.js';

test('refuses when there is not enough stock', () => {
  const database = { prepare: () => ({ run: () => ({ changes: 0 }) }) };
  assert.throws(() => takeFromStock(database, 1, 2), /out of stock/);
});
