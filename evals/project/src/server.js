import express from 'express';
import { loginRoutes } from './routes/login.js';
import { orderRoutes } from './routes/orders.js';
import { productRoutes } from './routes/products.js';

const app = express();
app.use(express.json());
app.use(express.static('public'));
app.use('/api/login', loginRoutes);
app.use('/api/orders', orderRoutes);
app.use('/api/products', productRoutes);
app.listen(3000);
