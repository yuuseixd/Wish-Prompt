const items = [];

document.querySelector('#products').addEventListener('click', ({ target }) => {
  items.push({ productId: Number(target.dataset.id), price: Number(target.dataset.price), quantity: 1 });
  document.querySelector('#total').textContent = `Total: $${items.reduce((s, i) => s + i.price, 0) / 100}`;
});

document.querySelector('#checkout').addEventListener('click', async () => {
  const r = await fetch('/api/orders', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ customerId: 1, items }) });
  const { paymentCode } = await r.json();
  alert(`Pay with this code: ${paymentCode}`);
});
