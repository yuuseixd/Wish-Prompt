import { Router } from 'express';
import { banco } from '../banco.js';
import { baixarEstoque } from '../servicos/estoque.js';
import { calcularFrete } from '../servicos/frete.js';
import { cobrarPix } from '../servicos/pagamento.js';

export const rotasDePedidos = Router();

rotasDePedidos.post('/', async (req, res) => {
  const { clienteId, itens } = req.body;
  const total = itens.reduce((soma, i) => soma + i.preco * i.quantidade, 0);
  const frete = calcularFrete(total);
  const { lastInsertRowid: id } = banco
    .prepare("INSERT INTO pedidos (cliente_id, total, frete, situacao, criado_em) VALUES (?, ?, ?, 'aguardando', datetime('now'))")
    .run(clienteId, total, frete);
  for (const i of itens) baixarEstoque(banco, i.produtoId, i.quantidade);
  const pix = await cobrarPix(id, total + frete);
  res.status(201).json({ id, pix });
});

rotasDePedidos.get('/:clienteId', (req, res) => {
  res.json(banco.prepare('SELECT * FROM pedidos WHERE cliente_id = ? ORDER BY criado_em DESC').all(req.params.clienteId));
});
