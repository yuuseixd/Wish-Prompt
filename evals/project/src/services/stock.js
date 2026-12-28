/** The stock never goes negative. */
export function takeFromStock(database, productId, quantity) {
  const { changes } = database.prepare('UPDATE products SET stock = stock - ? WHERE id = ? AND stock >= ?').run(quantity, productId, quantity);
  if (!changes) throw new Error('Product out of stock.');
}
