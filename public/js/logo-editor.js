// Editor de logo o imagen (5B.1; unificado en 5B.2 con la foto de Mi perfil y la del producto): «Cambiar» o «Quitar» dejan
// el cambio PENDIENTE (vista previa + «Deshacer»); se sube solo cuando el formulario se guarda, con guardar(ruta).
// Lo usan Parámetros (logo, fondo del ingreso y banner), Categorías (imagen de cada una) y el formulario de proveedor.
//   forma: 'logo' (círculo, sin recortar) o 'ancha' (rectángulo con la proporción dada, la imagen llena el espacio)
//   url: la imagen SUBIDA (null si no tiene); base: la que se ve sin ella (instalación o genérica), p. ej. al quitarla
//   formato: 'png' para el logo de la empresa (va en los correos, donde WebP no siempre se ve); 'webp' para los demás
//   lado: lado mayor al reducirla en el navegador · urlDe(respuesta): dirección de la imagen tras guardarla
//   alCambiar(): avisa que hay (o ya no hay) un cambio pendiente, para habilitar «Guardar» y marcar cambios sin guardar
//   guardar(ruta): PUT sube, DELETE quita. Devuelve la respuesta del servidor o null si no había cambio.
import { api } from './api.js';
import { esc, avatar, botonIcono, toast } from './ui.js';
import { reducirImagen } from './imagen.js';

const TEXTOS = {
  logo: { sust: 'logo', nuevo: 'Logo nuevo', quitado: 'El logo se quitará', subir: 'Subir logo', cambiar: 'Cambiar logo', quitar: 'Quitar logo' },
  imagen: { sust: 'imagen', nuevo: 'Imagen nueva', quitado: 'Se volverá a la imagen de instalación', subir: 'Subir imagen', cambiar: 'Cambiar imagen', quitar: 'Volver a la imagen de instalación' },
};

export function editorLogo(caja, { nombre, url, base = null, forma = 'logo', proporcion = '16 / 9', formato = 'webp', lado,
  ayuda = 'PNG, JPG o WebP. Mejor cuadrado y con fondo transparente.', urlDe = r => r.logo_url ?? null, alCambiar = () => {} }) {
  const T = TEXTOS[forma === 'logo' ? 'logo' : 'imagen'];
  lado ??= forma === 'logo' ? (formato === 'png' ? 320 : 400) : 1600;
  let nuevo = null, vista = null, quitar = false;
  const limpiar = () => { if (vista) URL.revokeObjectURL(vista); nuevo = vista = null; quitar = false; };
  const pintar = () => {
    const propia = quitar ? null : (vista || url), src = propia || base;
    const texto = nuevo ? `${T.nuevo}: se guarda al pulsar «Guardar».` : quitar ? `${T.quitado} al pulsar «Guardar».` : '';
    const figura = forma === 'logo' ? avatar(nombre, src, 'xl logo')
      : `<div class="img-ancha" style="aspect-ratio:${esc(proporcion)}">${src ? `<img src="${esc(src)}" alt="">` : ''}</div>`;
    caja.innerHTML = `<div class="dlg-prod perfil-foto logo-editor ${forma === 'logo' ? '' : 'ancha'}" data-sin-aviso><div class="foto-editable">${figura}
        ${botonIcono('camera', propia ? T.cambiar : T.subir, 'data-logo="cambiar"', `${propia ? T.cambiar : T.subir}: ${nombre}`)}
        ${propia ? botonIcono('trash', T.quitar, 'data-logo="quitar" data-foto="quitar"', `${T.quitar}: ${nombre}`) : ''}
        <input type="file" accept="image/png,image/jpeg,image/webp" hidden></div>
      <div><p class="muted" style="font-size:.85rem">${esc(ayuda)}</p>
        <p class="foto-nota" ${texto ? '' : 'hidden'}><span>${esc(texto)}</span> <button type="button" class="btn sm" data-logo="deshacer">Deshacer</button></p></div></div>`;
    const input = caja.querySelector('input[type=file]');
    caja.querySelector('[data-logo=cambiar]').onclick = () => input.click();
    input.onchange = async () => {
      const f = input.files[0]; input.value = ''; if (!f) return;
      try {
        const tipos = formato === 'png' ? ['image/png'] : ['image/webp', 'image/png'];   // con transparencia (JPG la pierde)
        const blob = await reducirImagen(f, { lado, cuadrada: false, tipos });
        limpiar(); nuevo = blob; vista = URL.createObjectURL(blob); pintar(); alCambiar();
      } catch (ex) { toast(ex.message, 'error'); }
    };
    caja.querySelector('[data-logo=quitar]')?.addEventListener('click', () => { limpiar(); quitar = !!url; pintar(); alCambiar(); });
    caja.querySelector('[data-logo=deshacer]').onclick = () => { limpiar(); pintar(); alCambiar(); };
  };
  pintar();
  return {
    cambio: () => (nuevo ? 'subir' : quitar ? 'quitar' : null),
    async guardar(ruta) {
      if (!nuevo && !quitar) return null;
      const r = nuevo ? await api(ruta, { method: 'PUT', blob: nuevo }) : await api(ruta, { method: 'DELETE' });
      url = urlDe(r);
      if (url) url += `${url.includes('?') ? '&' : '?'}t=${Date.now()}`;   // que se vea la nueva, no la guardada en caché
      limpiar(); pintar();
      return r;
    },
  };
}
