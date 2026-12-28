const field = document.querySelector('#search');
const list = document.querySelector('#products');

field.addEventListener('input', async () => {
  const r = await fetch(`/api/products?search=${field.value}`);
  const products = await r.json();
  list.innerHTML = products.map((p) => `<li data-id="${p.id}" data-price="${p.price}">${p.name} $${p.price / 100}</li>`).join('');
});
