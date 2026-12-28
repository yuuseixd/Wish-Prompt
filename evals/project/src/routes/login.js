import { createHash } from 'node:crypto';
import { Router } from 'express';
import { database } from '../database.js';

export const loginRoutes = Router();

loginRoutes.post('/', (req, res) => {
  const hash = createHash('sha256').update(req.body.password).digest('hex');
  const customer = database.prepare('SELECT id, email FROM customers WHERE email = ? AND password_hash = ?').get(req.body.email, hash);
  if (!customer) return res.status(401).json({ error: 'Wrong email or password.' });
  res.json(customer);
});
