// Precio de venta = costo × (1 + ganancia %) × (1 + IVA %). Es la misma fórmula que traían los datos originales.
// public/js/precios.js tiene las mismas funciones para el formulario; una prueba comprueba que nunca se separen.

// Valor exacto de la operación, al peso
const calcularPrecioVenta = (base, ganancia, iva) => Math.round(base * (1 + ganancia / 100) * (1 + iva / 100));

// Para dar cambio fácil: menos de $10.000 -> a la centena más cercana; desde $10.000 -> al mil más cercano.
// Nunca deja en $0 un precio que no lo es.
const redondearPrecio = p => {
  if (p <= 0) return 0;
  const r = p < 10000 ? Math.round(p / 100) * 100 : Math.round(p / 1000) * 1000;
  return r || 100;
};
const precioSugerido = (base, ganancia, iva) => redondearPrecio(calcularPrecioVenta(base, ganancia, iva));

// Ganancia real (%) que deja un precio elegido a mano, con 2 decimales. Sin costo no se puede calcular: null.
const gananciaDesdePrecio = (precio, base, iva) =>
  base > 0 ? Math.round((precio / (base * (1 + iva / 100)) - 1) * 10000) / 100 : null;

module.exports = { calcularPrecioVenta, redondearPrecio, precioSugerido, gananciaDesdePrecio };
