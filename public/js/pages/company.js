// Empresa (6C): datos (nombre, NIT, contacto y presentación), imagen (logo, fondo del ingreso y banner) y redes
// sociales. Se ve con empresa.ver y se cambia con empresa.editar.
// EN: Company (6C): data, image and social networks. Viewed with empresa.ver, changed with empresa.editar.
import { panelValores } from '../settings-panel.js';
import { icon } from '../ui.js';
export const titulo = 'Empresa';

export const mostrar = (root, contexto) => panelValores(root, contexto, {
  titulo: 'Empresa', base: '/empresa', memoria: 'empresa-pestana', redes: true, guardado: 'Datos de la empresa guardados',
  editar: contexto.usuario.permisos.includes('empresa.editar'),
  descripcion: `Los datos, la imagen y las redes de la empresa. Los campos con <span class="param-pub">${icon('eye')}</span> se muestran en el catálogo público.`,
});
