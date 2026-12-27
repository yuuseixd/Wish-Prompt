const itens = [];

document.querySelector('#produtos').addEventListener('click', ({ target }) => {
  itens.push({ produtoId: Number(target.dataset.id), preco: Number(target.dataset.preco), quantidade: 1 });
  document.querySelector('#total').textContent = `Total: R$ ${itens.reduce((s, i) => s + i.preco, 0) / 100}`;
});

document.querySelector('#fechar').addEventListener('click', async () => {
  const r = await fetch('/api/pedidos', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ clienteId: 1, itens }) });
  const { pix } = await r.json();
  alert(`Pague com o Pix: ${pix}`);
});
