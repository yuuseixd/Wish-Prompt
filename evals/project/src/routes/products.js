import { Router } from 'express';
import { database } from '../database.js';

export const productRoutes = Router();

productRoutes.get('/', (req, res) => {
  const search = `%${req.query.search ?? ''}%`;
  res.json(database.prepare('SELECT * FROM products WHERE name LIKE ? ORDER BY name').all(search));
});
