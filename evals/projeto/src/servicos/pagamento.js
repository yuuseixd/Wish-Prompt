/** Cria a cobrança no provedor. A confirmação ainda é marcada à mão no banco. */
export async function cobrarPix(pedidoId, valor) {
  const r = await fetch(process.env.PIX_URL, { method: 'POST', body: JSON.stringify({ pedidoId, valor }) });
  return (await r.json()).copiaECola;
}
