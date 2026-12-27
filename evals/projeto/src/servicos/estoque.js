/** O estoque nunca fica negativo. */
export function baixarEstoque(banco, produtoId, quantidade) {
  const { changes } = banco.prepare('UPDATE produtos SET estoque = estoque - ? WHERE id = ? AND estoque >= ?').run(quantidade, produtoId, quantidade);
  if (!changes) throw new Error('Produto sem estoque.');
}
