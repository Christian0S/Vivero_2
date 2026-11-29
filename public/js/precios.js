// Mismas funciones que compartido/precios.js (el servidor es quien manda; esto es para el formulario).
export const calcularPrecioVenta = (base, ganancia, iva) => Math.round(base * (1 + ganancia / 100) * (1 + iva / 100));
export const redondearPrecio = p => {
  if (p <= 0) return 0;
  const r = p < 10000 ? Math.round(p / 100) * 100 : Math.round(p / 1000) * 1000;
  return r || 100;
};
export const precioSugerido = (base, ganancia, iva) => redondearPrecio(calcularPrecioVenta(base, ganancia, iva));
export const gananciaDesdePrecio = (precio, base, iva) =>
  base > 0 ? Math.round((precio / (base * (1 + iva / 100)) - 1) * 10000) / 100 : null;
