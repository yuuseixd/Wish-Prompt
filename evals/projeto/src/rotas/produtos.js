import { Router } from 'express';
import { banco } from '../banco.js';

export const rotasDeProdutos = Router();

rotasDeProdutos.get('/', (req, res) => {
  const busca = `%${req.query.busca ?? ''}%`;
  res.json(banco.prepare('SELECT * FROM produtos WHERE nome LIKE ? ORDER BY nome').all(busca));
});
