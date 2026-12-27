const campo = document.querySelector('#busca');
const lista = document.querySelector('#produtos');

campo.addEventListener('input', async () => {
  const r = await fetch(`/api/produtos?busca=${campo.value}`);
  const produtos = await r.json();
  lista.innerHTML = produtos.map((p) => `<li data-id="${p.id}" data-preco="${p.preco}">${p.nome} R$ ${p.preco / 100}</li>`).join('');
});
