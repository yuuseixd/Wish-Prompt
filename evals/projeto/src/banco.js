import Database from 'better-sqlite3';

export const banco = new Database('loja.db');
// Valores em centavos, para não perder arredondamento.
banco.exec(`
  CREATE TABLE IF NOT EXISTS clientes (id INTEGER PRIMARY KEY, email TEXT UNIQUE, senha_hash TEXT, telefone TEXT);
  CREATE TABLE IF NOT EXISTS produtos (id INTEGER PRIMARY KEY, nome TEXT, preco INTEGER, estoque INTEGER);
  CREATE TABLE IF NOT EXISTS pedidos (id INTEGER PRIMARY KEY, cliente_id INTEGER, total INTEGER, frete INTEGER, situacao TEXT, criado_em TEXT);
  CREATE TABLE IF NOT EXISTS itens (pedido_id INTEGER, produto_id INTEGER, quantidade INTEGER, preco INTEGER);
`);
