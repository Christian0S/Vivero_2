// Reduce una imagen en el navegador antes de subirla: se sube liviana y el servidor solo valida y guarda.
//   cuadrada: true  -> recorte cuadrado de lado × lado (fotos de perfil)
//   cuadrada: false -> la imagen completa, sin recortar, con su lado mayor en «lado» (logos)
//   tipos: formatos a probar, en orden (el primero que el navegador sepa producir)
export async function reducirImagen(file, { lado = 256, cuadrada = true, tipos = ['image/webp', 'image/jpeg'] } = {}) {
  if (file.size > 15 * 1024 * 1024) throw new Error('La imagen es demasiado grande (máximo 15 MB)');
  let bmp;
  try { bmp = await createImageBitmap(file); } catch { throw new Error('No se pudo leer esa imagen. Prueba con JPG, PNG o WebP'); }
  const c = document.createElement('canvas');
  if (cuadrada) {
    const l = Math.min(bmp.width, bmp.height);
    c.width = c.height = lado;
    c.getContext('2d').drawImage(bmp, (bmp.width - l) / 2, (bmp.height - l) / 2, l, l, 0, 0, lado, lado);
  } else {
    const k = Math.min(1, lado / Math.max(bmp.width, bmp.height));   // Nunca se agranda. | EN: Never enlarged.
    c.width = Math.max(1, Math.round(bmp.width * k)); c.height = Math.max(1, Math.round(bmp.height * k));
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
  }
  for (const tipo of tipos) {
    const blob = await new Promise(r => c.toBlob(r, tipo, 0.85));
    if (blob && blob.type === tipo) return blob;
  }
  throw new Error('No se pudo preparar la imagen');
}
