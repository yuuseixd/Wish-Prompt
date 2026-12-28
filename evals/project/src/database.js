import Database from 'better-sqlite3';

export const database = new Database('shop.db');
// Amounts in cents, so rounding is never lost.
database.exec(`
  CREATE TABLE IF NOT EXISTS customers (id INTEGER PRIMARY KEY, email TEXT UNIQUE, password_hash TEXT, phone TEXT);
  CREATE TABLE IF NOT EXISTS products (id INTEGER PRIMARY KEY, name TEXT, price INTEGER, stock INTEGER);
  CREATE TABLE IF NOT EXISTS orders (id INTEGER PRIMARY KEY, customer_id INTEGER, total INTEGER, shipping INTEGER, status TEXT, created_at TEXT);
  CREATE TABLE IF NOT EXISTS items (order_id INTEGER, product_id INTEGER, quantity INTEGER, price INTEGER);
`);
