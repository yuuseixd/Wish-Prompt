const SHIPPING = 900;
const FREE_ABOVE = 8000;

export const calculateShipping = (total) => (total > FREE_ABOVE ? 0 : SHIPPING);
