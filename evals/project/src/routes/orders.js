import { Router } from 'express';
import { database } from '../database.js';
import { requestPayment } from '../services/payment.js';
import { calculateShipping } from '../services/shipping.js';
import { takeFromStock } from '../services/stock.js';

export const orderRoutes = Router();

orderRoutes.post('/', async (req, res) => {
  const { customerId, items } = req.body;
  const total = items.reduce((sum, i) => sum + i.price * i.quantity, 0);
  const shipping = calculateShipping(total);
  const { lastInsertRowid: id } = database
    .prepare("INSERT INTO orders (customer_id, total, shipping, status, created_at) VALUES (?, ?, ?, 'waiting', datetime('now'))")
    .run(customerId, total, shipping);
  for (const i of items) takeFromStock(database, i.productId, i.quantity);
  const paymentCode = await requestPayment(id, total + shipping);
  res.status(201).json({ id, paymentCode });
});

orderRoutes.get('/:customerId', (req, res) => {
  res.json(database.prepare('SELECT * FROM orders WHERE customer_id = ? ORDER BY created_at DESC').all(req.params.customerId));
});
