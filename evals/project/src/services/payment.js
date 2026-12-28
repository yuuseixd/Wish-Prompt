/** Creates the charge at the provider. The confirmation is still marked by hand in the database. */
export async function requestPayment(orderId, amount) {
  const r = await fetch(process.env.PAYMENT_URL, { method: 'POST', body: JSON.stringify({ orderId, amount }) });
  return (await r.json()).paymentCode;
}
