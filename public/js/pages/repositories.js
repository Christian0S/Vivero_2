// Repositorios de archivos: dónde vive cada clase de archivo, cuánto puede pesar y qué tipos acepta. Solo el
// administrador. La ubicación es obligatoria (no hay almacén por defecto): un repositorio sin ubicación disponible no
// guarda nada. El código (máximo 6 letras: la clase de archivo) se escribe al crearlo y después no se cambia. Si cambia
// la ubicación o la carpeta, el servidor mueve los archivos. Eliminar no borra nada: el repositorio queda «eliminado»,
// sus archivos se siguen leyendo de allí y otro repositorio con el mismo código recibe lo nuevo («Crear reemplazo»).
import { api } from '../api.js';
import { filtroEstado } from '../filters.js';
import { esc, dialogo, mostrarAviso, confirmar, fechaHora, botonIcono, guardarSoloConCambios, plural } from '../ui.js';
export const titulo = 'Repositorios';

const tam = n => (n >= 1048576 ? `${(n / 1048576).toLocaleString('es-CO', { maximumFractionDigits: 1 })} MB` : `${Math.max(n > 0 ? 1 : 0, Math.round(n / 1024)).toLocaleString('es-CO')} KB`);
const ESTADO = {
  ok: '',
  sin_ubicacion: '<span class="badge danger">Sin ubicación</span>',
  no_disponible: '<span class="badge warn" title="La carpeta no se puede crear: revisa que el disco o volumen esté conectado">No disponible</span>',
  otro_sistema: '<span class="badge warn" title="La ruta es de otro sistema operativo: no se guardarán archivos hasta que el servidor sea de ese sistema">Otro sistema</span>',
};

export async function mostrar(root, { usuario, vivo }) {
  // Un permiso por acción. | EN: One permission per action.
  const puede = p => usuario.permisos.includes(p);
  const crear = puede('repositorios.crear'), editar = puede('repositorios.editar'), eliminar = puede('repositorios.eliminar');
  const info = await api('/repositorios');
  if (!vivo()) return;
  // La página abre aunque falte el dato. | EN: The page opens even if the data is missing.
  const srv = info.servidor || { so: 'desconocido', ejemplo: '/srv/empresa/archivos' };
  // Prueba real: el servidor crea una carpeta, escribe, lee y borra en esa ubicación.
  // EN: Real test: the server creates a folder, writes, reads and deletes at that location.
  const probar = ubicacion => api('/repositorios/probar', { method: 'POST', body: { ubicacion } });
  const resultado = p => `<div class="notice ${p.ok ? 'ok' : 'warn'} prueba-ubi" role="status"><strong>${esc(p.mensaje)}</strong>
    ${p.pasos.length ? `<ul>${p.pasos.map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}<small>Servidor ${esc(p.servidor)} · ${p.ms.toLocaleString('es-CO')} ms</small></div>`;
  root.innerHTML = `<div class="page-head"><div><h1>Repositorios de archivos</h1>
      <p>Dónde se guarda cada clase de archivo, cuánto puede pesar y qué tipos acepta.</p></div>
      ${crear ? '<button class="btn primary" id="nuevo" type="button">Nuevo repositorio</button>' : ''}</div>
    <div id="aviso"></div>
    <div class="toolbar"><div id="estados"></div></div>
    <div class="card"><div class="table-wrap"><table><thead><tr><th class="acts-col"><span class="sr-only">Acciones</span></th>
      <th>Sec.</th><th>Código</th><th>Nombre</th><th>Ubicación</th><th>Carpeta</th><th>Máximo</th><th>Tipos</th><th>Uso</th></tr></thead><tbody id="rows"></tbody></table></div></div>
    <p class="hint" style="margin-top:.8rem">Cada repositorio necesita su ubicación: si no la tiene o no está disponible, no se guarda ningún archivo en él.
      Conviene que los archivos vivan fuera de la carpeta del programa, en otro disco o volumen. El sistema crea las carpetas que falten.
      Servidor del programa: <strong>${esc(srv.so)}</strong>. Con el botón de prueba de cada fila se verifica que la ubicación responda de verdad.</p>`;
  const filas = root.querySelector('#rows');
  // Estado como lista desplegable (Activos / Eliminados / Todos), igual que en las demás pantallas.
  // EN: Status as a dropdown (Active / Deleted / All), same as other screens.
  const fEstado = filtroEstado(root.querySelector('#estados'), { pantalla: 'repositorios', etiquetas: ['Activos', 'Eliminados', 'Todos'], alCambiar: () => repintar() });
  const hayActivo = codigo => info.repositorios.some(x => x.codigo === codigo && !x.eliminado);
  const repintar = () => {
    const malos = info.repositorios.filter(r => !r.eliminado && r.estado !== 'ok');
    // Código sin repositorio activo: lo nuevo de esa clase no se guarda hasta crear su reemplazo.
    // EN: Code with no active repository: new files of that class cannot be saved until replaced.
    const sinActivo = [...new Set(info.repositorios.filter(r => r.eliminado && r.en_uso && !hayActivo(r.codigo)).map(r => r.codigo))];
    root.querySelector('#aviso').innerHTML = [
      malos.length && `<div class="notice warn" style="margin-bottom:1rem">No se pueden guardar archivos en: ${malos.map(r => `<strong>${esc(r.nombre)}</strong>`).join(', ')}. Revisa su ubicación.</div>`,
      sinActivo.length && `<div class="notice warn" style="margin-bottom:1rem">Sin repositorio activo: ${sinActivo.map(c => `<code>${esc(c)}</code>`).join(', ')}. Los archivos nuevos de esa clase no se pueden guardar: usa «Crear reemplazo» en Eliminados.</div>`,
    ].filter(Boolean).join('');
    const n = info.repositorios.filter(r => r.eliminado).length;
    fEstado.contar(n);
    const ver = info.repositorios.filter(r => fEstado.coincide(!r.eliminado));
    filas.innerHTML = ver.map(r => `<tr data-sec="${r.secuencia}" class="${r.eliminado ? 'fila-eliminada' : ''}">
      <td class="acts-col"><div class="acts">${r.eliminado
        ? `${hayActivo(r.codigo) || !r.en_uso ? '' : `${crear ? botonIcono('plus', 'Crear reemplazo', 'data-acc="reemplazo"', `Crear un repositorio nuevo con el código ${r.codigo}`) : ''}${eliminar ? botonIcono('upload', 'Restaurar', 'data-acc="restaurar"', `Restaurar el repositorio ${r.nombre}`) : ''}`}`
        : `${editar ? botonIcono('edit', 'Editar', 'data-acc="editar"', `Editar el repositorio ${r.nombre}`) : ''}${eliminar ? botonIcono('trash', 'Eliminar', 'data-acc="eliminar"', `Eliminar el repositorio ${r.nombre}`) : ''}`}
        ${r.ubicacion && (crear || editar) ? botonIcono('shield', 'Probar ubicación', 'data-acc="probar"', `Probar la ubicación del repositorio ${r.nombre}`) : ''}</div></td>
      <td>${r.secuencia}</td><td><code>${esc(r.codigo)}</code></td><td><strong>${esc(r.nombre)}</strong>${r.eliminado ? ` <span class="badge danger" title="Eliminado el ${esc(fechaHora(r.eliminado_en))}">Eliminado</span>` : ''}${r.en_uso ? '' : ' <span class="badge" title="La aplicación ya no guarda archivos aquí; los que tiene se siguen leyendo">Ya no se usa</span>'}${r.descripcion ? `<small class="muted" style="display:block">${esc(r.descripcion)}</small>` : ''}</td>
      <td>${r.ubicacion ? `<code>${esc(r.ubicacion)}</code> ` : ''}${r.eliminado ? '' : ESTADO[r.estado] || ''}</td>
      <td><code>${esc(r.carpeta)}</code></td><td>${tam(r.max_bytes)}</td><td>${esc(r.tipos.join(', '))}</td>
      <td>${plural(r.archivos, 'archivo', 'archivos')} · ${tam(r.bytes_usados)}</td></tr>`).join('')
      || `<tr><td colspan="9" class="empty">${fEstado.valor() === 'inactivos' ? 'No hay repositorios eliminados.' : 'Sin repositorios.'}</td></tr>`;
  };

  // r = null -> nuevo repositorio; base = repositorio eliminado que se reemplaza (se copian su código y su
  // configuración)
  // EN: r = null -> new repository; base = deleted repository being replaced (its code and settings are copied)
  function formulario(r, base = null) {
    const nuevo = !r, posibles = nuevo ? info.formatos : r.tipos_posibles, v = r || base;
    const d = dialogo(`<h2>${base ? `Reemplazo de ${esc(base.codigo)}` : nuevo ? 'Nuevo repositorio' : 'Editar repositorio'}</h2>
      ${nuevo ? '' : `<p class="muted" style="margin-top:.2rem">Código <code>${esc(r.codigo)}</code> · lo usa el sistema para encontrarlo; no se cambia.</p>`}
      ${base ? `<p class="muted" style="margin-top:.2rem">Los archivos nuevos de <code>${esc(base.codigo)}</code> se guardarán aquí. ${base.archivos === 1 ? 'El archivo que ya está' : `Los ${base.archivos} archivos que ya están`} en
        <code>${esc(base.ubicacion || '')}</code> se quedan allí y se siguen consultando. Escribe la <strong>nueva ubicación</strong>.</p>` : ''}
      <form class="form-grid" novalidate style="margin-top:1rem"><div class="form-error" role="alert" hidden></div>
        ${nuevo ? `<div class="field"><label for="r-cod">Código</label><input class="input" id="r-cod" maxlength="6" autocapitalize="characters" placeholder="FACPRV" value="${esc(base?.codigo || '')}" ${base ? 'readonly' : ''}>
          <span class="hint">De 2 a 6 letras. Es la clase de archivo: si eliminas un repositorio, el que crees con el mismo código toma su lugar. <strong>No se puede cambiar después.</strong></span></div>` : ''}
        <div class="field"><label for="r-nom">Nombre</label><input class="input" id="r-nom" maxlength="60" value="${esc(v?.nombre || '')}"></div>
        <div class="field"><label for="r-ubi">Ubicación (carpeta raíz donde se guardan los archivos)</label>
          <div class="con-boton"><input class="input" id="r-ubi" maxlength="260" value="${esc(r?.ubicacion || '')}" placeholder="${esc(srv.ejemplo)}">
            <button class="btn" type="button" id="r-probar">Probar</button></div>
          <span class="hint">Obligatoria. Ruta completa de una carpeta propia, fuera del programa: por ejemplo <code>/srv/empresa/archivos</code> o una carpeta de red <code>\\\\servidor\\empresa\\archivos</code>.
            El separador se ajusta al servidor (${esc(srv.so)}) y las carpetas que falten se crean solas. Usa <strong>Probar</strong> para verificar que responde.</span>
          <div id="r-prueba"></div></div>
        <div class="field"><label for="r-car">Carpeta</label><input class="input" id="r-car" maxlength="80" value="${esc(v?.carpeta || '')}">
          <span class="hint">Dentro de la ubicación. Minúsculas, números, - y _; subcarpetas con / (ej. <code>empresa/documentos</code>).</span></div>
        <div class="form-2">
          <div class="field"><label for="r-max">Tamaño máximo por archivo (KB)</label><input class="input" id="r-max" inputmode="numeric" value="${v ? Math.round(v.max_bytes / 1024) : ''}">
            <span class="hint">Entre 10 y 20.480 KB (20 MB).</span></div>
          <div class="field"><label for="r-tip">Tipos permitidos</label><input class="input" id="r-tip" value="${esc(v?.tipos.join(', ') || '')}">
            <span class="hint">Separados por coma. Aquí se admiten: ${esc(posibles.join(', '))}.</span></div>
        </div>
        <div class="field"><label for="r-des">Descripción <span class="muted">(opcional)</span></label><input class="input" id="r-des" maxlength="200" value="${esc(r?.descripcion || (base && !/^Ya no se usa/.test(base.descripcion || '') ? base.descripcion : '') || '')}"></div>
        <p class="foto-nota" id="r-aviso" hidden></p>
        <div class="dlg-actions"><button class="btn" type="button" data-cancel>Cancelar</button><button class="btn primary" type="submit">${nuevo ? 'Crear repositorio' : 'Guardar cambios'}</button></div>
      </form>`, { clase: 'wide' });
    const $ = s => d.querySelector(s), err = $('.form-error');
    // ¿Cambia el lugar de los archivos que ya tiene? | EN: Does the place of its existing files change?
    const mueve = () => !nuevo && r.archivos > 0 && ($('#r-ubi').value.trim() !== (r.ubicacion || '') || $('#r-car').value.trim() !== r.carpeta);
    if (!nuevo) {   // avisa que se moverán archivos si cambia la ubicación o la carpeta
      const avisar = () => {
        $('#r-aviso').hidden = !mueve();
        $('#r-aviso').textContent = `Al guardar se moverán ${r.archivos === 1 ? 'el archivo' : `los ${r.archivos} archivos`} de este repositorio al nuevo lugar. Si algo falla, quedan donde estaban.`;
      };
      $('#r-ubi').addEventListener('input', avisar); $('#r-car').addEventListener('input', avisar);
    } else $('#r-cod').addEventListener('input', e => { e.target.value = e.target.value.toUpperCase().normalize('NFD').replace(/[^A-Z]/g, '').slice(0, 6); });
    $('form').addEventListener('input', e => { err.hidden = true; if (e.target.id === 'r-ubi') $('#r-prueba').innerHTML = ''; });
    $('#r-probar').onclick = async () => {
      const b = $('#r-probar'), u = $('#r-ubi').value.trim();
      if (!u) { $('#r-prueba').innerHTML = resultado({ ok: false, mensaje: 'Escribe primero la ubicación.', pasos: [], servidor: srv.so, ms: 0 }); return; }
      b.disabled = true; b.textContent = 'Probando…';
      try { $('#r-prueba').innerHTML = resultado(await probar(u)); }
      catch (ex) { $('#r-prueba').innerHTML = resultado({ ok: false, mensaje: ex.message, pasos: [], servidor: srv.so, ms: 0 }); }
      finally { b.disabled = false; b.textContent = 'Probar'; }
    };
    // «Guardar cambios» deshabilitado mientras no cambie nada | EN: «Guardar cambios» disabled while nothing changes
    if (!nuevo) guardarSoloConCambios($('form'));
    $('[data-cancel]').onclick = () => d.close();
    $('form').addEventListener('submit', async e => {
      e.preventDefault(); const boton = e.submitter || $('[type="submit"]'), txt = boton.textContent;
      // Mover archivos se confirma antes, con cuántos son y cuánto pesan. | EN: Moving files is confirmed first, with count and size.
      const moviendo = mueve(), destino = `la carpeta «${$('#r-car').value.trim()}» de ${$('#r-ubi').value.trim()}`;
      if (moviendo && !(await confirmar(`Se ${r.archivos === 1 ? 'va a mover 1 archivo' : `van a mover ${r.archivos} archivos`} (${tam(r.bytes_usados || 0)}) a ${destino}. Si algo falla, quedan donde estaban.`,
        { titulo: 'Mover archivos', aceptar: r.archivos === 1 ? 'Mover el archivo y guardar' : 'Mover los archivos y guardar' }))) return;
      boton.disabled = true; boton.textContent = 'Guardando…';
      const cuerpo = { nombre: $('#r-nom').value, ubicacion: $('#r-ubi').value, carpeta: $('#r-car').value,
        max_kb: Number($('#r-max').value.replace(/\D/g, '')) || 0, tipos: $('#r-tip').value, descripcion: $('#r-des').value };
      if (nuevo) cuerpo.codigo = $('#r-cod').value;
      try {
        const res = await api(nuevo ? '/repositorios' : `/repositorios/${r.secuencia}`, { method: nuevo ? 'POST' : 'PUT', body: cuerpo });
        info.repositorios = nuevo ? [res, ...info.repositorios] : info.repositorios.map(x => (x.secuencia === r.secuencia ? res : x));
        if (nuevo && fEstado.valor() === 'inactivos') fEstado.poner('activos');
        repintar(); d.close();
        mostrarAviso(base ? `Reemplazo creado: los archivos nuevos de ${res.codigo} se guardan aquí` : nuevo ? 'Repositorio creado' : moviendo ? `Listo: ${res.trasladados === 1 ? 'se movió 1 archivo' : `se movieron ${res.trasladados} archivos`} a ${destino}` : 'Repositorio guardado');
      } catch (ex) { err.textContent = ex.message; err.hidden = false; boton.disabled = false; boton.textContent = txt; }
    });
    $(base ? '#r-ubi' : nuevo ? '#r-cod' : '#r-nom').focus();
  }
  if (crear) root.querySelector('#nuevo').onclick = () => formulario(null);
  filas.addEventListener('click', async e => {
    const b = e.target.closest('[data-acc]'); if (!b) return;
    const r = info.repositorios.find(x => x.secuencia === Number(b.closest('tr').dataset.sec));
    if (b.dataset.acc === 'editar') return formulario(r);
    if (b.dataset.acc === 'reemplazo') return formulario(null, r);
    if (b.dataset.acc === 'eliminar' || b.dataset.acc === 'restaurar') {
      const eliminar = b.dataset.acc === 'eliminar';
      const ok = await confirmar(eliminar
        ? `No se borra nada: ${r.archivos === 1 ? 'su archivo se queda' : `sus ${r.archivos} archivos se quedan`} en ${r.ubicacion || 'su ubicación'} y se siguen consultando. Ya no recibirá archivos nuevos: para que la clase ${r.codigo} siga guardando, crea su reemplazo (mismo código, otra ubicación).`
        : `Volverá a recibir los archivos nuevos de la clase ${r.codigo}.`,
      { titulo: eliminar ? `¿Eliminar el repositorio ${r.nombre}?` : `¿Restaurar el repositorio ${r.nombre}?`, aceptar: eliminar ? 'Eliminar' : 'Restaurar', peligro: eliminar });
      if (!ok) return;
      try {
        const res = await api(`/repositorios/${r.secuencia}${eliminar ? '' : '/restaurar'}`, { method: eliminar ? 'DELETE' : 'POST' });
        info.repositorios = info.repositorios.map(x => (x.secuencia === r.secuencia ? res : x)); repintar();
        mostrarAviso(eliminar ? `Repositorio eliminado. Sus archivos se siguen consultando.` : 'Repositorio restaurado');
      } catch (ex) { mostrarAviso(ex.message, 'error'); }
      return;
    }
    b.disabled = true;
    try {
      const p = await probar(r.ubicacion);
      const d = dialogo(`<h2>Prueba de ubicación</h2><p class="muted" style="margin-top:.2rem">${esc(r.nombre)} · <code>${esc(r.ubicacion)}</code></p>
        ${resultado(p)}<div class="dlg-actions"><button class="btn primary" type="button" data-cancel>Cerrar</button></div>`);
      d.querySelector('[data-cancel]').onclick = () => d.close();
    } catch (ex) { mostrarAviso(ex.message, 'error'); } finally { b.disabled = false; }
  });
  repintar();
}
