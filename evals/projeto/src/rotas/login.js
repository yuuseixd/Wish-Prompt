import { createHash } from 'node:crypto';
import { Router } from 'express';
import { banco } from '../banco.js';

export const rotasDeLogin = Router();

rotasDeLogin.post('/', (req, res) => {
  const hash = createHash('sha256').update(req.body.senha).digest('hex');
  const cliente = banco.prepare('SELECT id, email FROM clientes WHERE email = ? AND senha_hash = ?').get(req.body.email, hash);
  if (!cliente) return res.status(401).json({ erro: 'E-mail ou senha incorretos.' });
  res.json(cliente);
});
