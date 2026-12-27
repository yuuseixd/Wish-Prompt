import express from 'express';
import { rotasDeLogin } from './rotas/login.js';
import { rotasDePedidos } from './rotas/pedidos.js';
import { rotasDeProdutos } from './rotas/produtos.js';

const app = express();
app.use(express.json());
app.use(express.static('publico'));
app.use('/api/login', rotasDeLogin);
app.use('/api/pedidos', rotasDePedidos);
app.use('/api/produtos', rotasDeProdutos);
app.listen(3000);
