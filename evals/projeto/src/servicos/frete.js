const FRETE = 900;
const GRATIS_ACIMA_DE = 8000;

export const calcularFrete = (total) => (total > GRATIS_ACIMA_DE ? 0 : FRETE);
