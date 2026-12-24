// Auditoría, solo lectura. Pestañas «Cambios» (auditoria.ver) y «Seguridad» (auditoria.seguridad), con filtros
// (fechas, persona, módulo, acción, texto y un registro concreto), lista que se carga al bajar, exportación a Excel o
// PDF (auditoria.exportar, queda registrada con su huella SHA-256) y «Verificar archivo».
// Desde otras pantallas: #/auditoria?modulo=producto&registro=25 abre el historial de ese registro.
// EN: Audit, read only: Changes and Security tabs, filters, infinite list, export and file verification.
import { api, apiArchivo } from '../api.js';
import { esc, fechaHora, dialogo, mostrarAviso, copiar, conPausa } from '../ui.js';
export const titulo = 'Auditoría';

const FILTROS = ['desde', 'hasta', 'persona', 'modulo', 'accion', 'q', 'registro'];

export async function mostrar(root, { parametros, vivo }) {
  const op = await api('/auditoria/opciones');
  if (!vivo()) return;
  const { puede } = op;
  let pestana = parametros?.get('pestana') === 'seguridad' && puede.seguridad ? 'seguridad' : puede.cambios ? 'cambios' : 'seguridad';
  // Filtros de cada pestaña (se conservan al cambiar de una a otra). | EN: Per-tab filters (kept when switching).
  const f = { cambios: {}, seguridad: {} };
  for (const k of FILTROS) if (parametros?.get(k)) f[pestana][k] = parametros.get(k);
  let filas = [], mas = false, cargando = false, turno = 0;

  const opciones = (lista, actual, vacio) => `<option value="">${vacio}</option>${lista.map(x => `<option value="${esc(x.valor ?? x.id)}" ${String(x.valor ?? x.id) === String(actual ?? '') ? 'selected' : ''}>${esc(x.texto ?? `${x.nombre}${x.rol ? ` (${x.rol})` : ''}`)}</option>`).join('')}`;
  root.innerHTML = `<div class="page-head"><div><h1>Auditoría</h1>
      <p>Quién hizo qué, cuándo y sobre qué. Solo se consulta: nadie la puede cambiar ni borrar.</p></div>
      <div class="acts-head">
        <button class="btn" type="button" id="verificar">Verificar archivo</button>
        ${puede.exportar ? '<button class="btn" type="button" data-exportar="excel">Exportar Excel</button><button class="btn primary" type="button" data-exportar="pdf">Exportar PDF</button>' : ''}
      </div></div>
    ${puede.cambios && puede.seguridad ? `<div class="param-tabs" role="tablist" aria-label="Secciones de la auditoría">
      <button class="param-tab" type="button" role="tab" id="tab-cambios" aria-controls="aud-panel" data-tab="cambios">Cambios</button>
      <button class="param-tab" type="button" role="tab" id="tab-seguridad" aria-controls="aud-panel" data-tab="seguridad">Seguridad</button></div>` : ''}
    <form class="aud-filtros card" id="filtros" role="search" aria-label="Filtros de la auditoría" data-sin-aviso></form>
    <div id="aud-panel" role="tabpanel">
      <p class="muted aud-cuenta" id="cuenta" aria-live="polite"></p>
      <div class="card"><div class="table-wrap"><table class="aud-tabla"><thead id="cabeza"></thead><tbody id="filas"></tbody></table></div></div>
      <div class="aud-mas"><button class="btn" type="button" id="mas" hidden>Cargar más</button></div>
    </div>`;
  const $ = s => root.querySelector(s);

  function pintarFiltros() {
    const x = f[pestana], cambios = pestana === 'cambios';
    $('#filtros').innerHTML = `
      <div class="field"><label for="a-desde">Desde</label><input class="input" type="date" id="a-desde" name="desde" value="${esc(x.desde || '')}"></div>
      <div class="field"><label for="a-hasta">Hasta</label><input class="input" type="date" id="a-hasta" name="hasta" value="${esc(x.hasta || '')}"></div>
      <div class="field"><label for="a-persona">Persona</label><select class="input" id="a-persona" name="persona">${opciones(op.personas, x.persona, 'Todas')}</select></div>
      ${cambios ? `<div class="field"><label for="a-modulo">Módulo</label><select class="input" id="a-modulo" name="modulo">${opciones(op.modulos, x.modulo, 'Todos')}</select></div>` : ''}
      <div class="field"><label for="a-accion">${cambios ? 'Acción' : 'Evento'}</label><select class="input" id="a-accion" name="accion">${opciones(cambios ? op.acciones : op.eventos, x.accion, 'Todas')}</select></div>
      <div class="field"><label for="a-q">Texto</label><input class="input" type="search" id="a-q" name="q" maxlength="100" value="${esc(x.q || '')}" placeholder="${cambios ? 'Nombre, valor, correo…' : 'Correo, IP, detalle…'}"></div>
      <div class="aud-filtros-acts"><button class="btn" type="button" id="limpiar">Limpiar filtros</button></div>
      ${x.registro ? `<div class="aud-registro"><span class="badge" id="registro">Historial del registro n.º ${esc(x.registro)}
        <button type="button" class="chip-x" data-quitar-registro aria-label="Quitar el filtro del registro">×</button></span></div>` : ''}`;
  }

  function pintarCabeza() {
    $('#cabeza').innerHTML = pestana === 'cambios'
      ? '<tr><th>Fecha y hora</th><th>Persona</th><th>Módulo</th><th>Acción</th><th>Detalle</th></tr>'
      : '<tr><th>Fecha y hora</th><th>Cuenta</th><th>Evento</th><th>Hecho por</th><th>IP y equipo</th><th>Detalle</th></tr>';
  }
  const detalle = l => l.length ? `<ul class="aud-detalle">${l.map(t => `<li>${esc(t)}</li>`).join('')}</ul>` : '<span class="muted">—</span>';
  const fila = x => pestana === 'cambios'
    ? `<tr><td class="aud-fecha" data-et="Fecha">${esc(fechaHora(x.fecha))}</td><td data-et="Persona"><strong>${esc(x.persona)}</strong>${x.rol ? `<br><small class="muted">${esc(x.rol)}</small>` : ''}</td>
        <td data-et="Módulo">${esc(x.modulo)}</td><td data-et="Acción">${esc(x.accion_texto)}${x.registro ? ` <strong>«${esc(x.registro)}»</strong>` : ''}</td><td data-et="Detalle">${detalle(x.detalle)}</td></tr>`
    : `<tr class="${/fallid|bloqueo|reutilizado|rechazad/.test(x.accion) ? 'aud-alerta' : ''}"><td class="aud-fecha" data-et="Fecha">${esc(fechaHora(x.fecha))}</td>
        <td data-et="Cuenta"><strong>${esc(x.persona)}</strong>${x.cuenta && x.cuenta !== x.persona ? `<br><small class="muted">${esc(x.cuenta)}</small>` : ''}</td>
        <td data-et="Evento">${esc(x.accion_texto)}</td><td data-et="Hecho por">${esc(x.hecho_por || '—')}</td><td data-et="IP y equipo">${esc(x.ip || '—')}${x.equipo ? `<br><small class="muted">${esc(x.equipo)}</small>` : ''}</td><td data-et="Detalle">${detalle(x.detalle)}</td></tr>`;

  function pintarFilas() {
    $('#filas').innerHTML = filas.map(fila).join('') || `<tr><td colspan="6" class="muted">${Object.keys(f[pestana]).length ? 'No hay registros con estos filtros.' : 'Aún no hay registros.'}</td></tr>`;
    $('#cuenta').textContent = filas.length ? `${filas.length.toLocaleString('es-CO')} registro${filas.length === 1 ? '' : 's'}${mas ? ' (baja para ver más)' : ''}` : '';
    $('#mas').hidden = !mas;
  }

  const consulta = extra => new URLSearchParams(Object.entries({ ...f[pestana], ...extra }).filter(([, v]) => v !== undefined && v !== '')).toString();
  async function cargar(desdeCero) {
    if (cargando && !desdeCero) return;
    const yo = ++turno; cargando = true;
    try {
      const r = await api(`/auditoria/${pestana}?${consulta(desdeCero ? {} : { antes: filas.at(-1)?.id })}`);
      if (yo !== turno || !vivo()) return;
      filas = desdeCero ? r.filas : [...filas, ...r.filas]; mas = r.mas; pintarFilas();
    } catch (ex) { if (yo === turno) mostrarAviso(ex.message, 'error'); } finally { if (yo === turno) cargando = false; }
  }

  function ponerPestana(t) {
    pestana = t;
    root.querySelectorAll('.param-tab').forEach(b => { const si = b.dataset.tab === t; b.setAttribute('aria-selected', String(si)); b.tabIndex = si ? 0 : -1; });
    $('#aud-panel').setAttribute('aria-labelledby', `tab-${t}`);
    filas = []; mas = false; pintarFiltros(); pintarCabeza(); cargar(true);
  }
  root.querySelector('.param-tabs')?.addEventListener('click', e => { const b = e.target.closest('[data-tab]'); if (b && b.dataset.tab !== pestana) ponerPestana(b.dataset.tab); });

  // Filtros: cada cambio vuelve a cargar; el texto, con una pausa. | EN: Each change reloads; text with a pause.
  const aplicar = () => {
    const x = f[pestana];
    for (const k of ['desde', 'hasta', 'persona', 'modulo', 'accion', 'q']) { const el = $(`#filtros [name=${k}]`); if (el) { if (el.value.trim()) x[k] = el.value.trim(); else delete x[k]; } }
    if (x.registro && !x.modulo) delete x.registro;
    cargar(true);
  };
  $('#filtros').addEventListener('change', e => { if (e.target.name !== 'q') aplicar(); });
  $('#filtros').addEventListener('input', conPausa(e => { if (e.target.name === 'q') aplicar(); }, 400));
  $('#filtros').addEventListener('submit', e => { e.preventDefault(); aplicar(); });
  $('#filtros').addEventListener('click', e => {
    if (e.target.closest('#limpiar')) { f[pestana] = {}; pintarFiltros(); cargar(true); }
    if (e.target.closest('[data-quitar-registro]')) { delete f[pestana].registro; pintarFiltros(); cargar(true); }
  });

  // Más filas: con el botón o al llegar al final. | EN: More rows: with the button or on reaching the end.
  $('#mas').addEventListener('click', () => cargar(false));
  const vigia = new IntersectionObserver(e => { if (e[0].isIntersecting && mas && vivo()) cargar(false); }, { rootMargin: '300px' });
  vigia.observe($('.aud-mas'));

  // Exportar lo filtrado: descarga el archivo y muestra su huella.
  // EN: Export the filtered rows and show the fingerprint.
  root.querySelectorAll('[data-exportar]').forEach(b => b.addEventListener('click', async () => {
    const formato = b.dataset.exportar;
    root.querySelectorAll('[data-exportar]').forEach(x => { x.disabled = true; });
    try {
      const { blob, nombre, huella } = await apiArchivo('/auditoria/exportar', { pestana, formato, filtros: f[pestana] });
      const url = URL.createObjectURL(blob), a = Object.assign(document.createElement('a'), { href: url, download: nombre });
      document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 10000);
      const d = dialogo(`<h2>Exportación lista</h2>
        <p style="margin:.6rem 0">Se descargó <strong>${esc(nombre)}</strong>. Su huella SHA-256 quedó registrada en la auditoría:</p>
        <p class="aud-huella"><code id="huella">${esc(huella)}</code></p>
        <p class="muted">Si alguien cambia el archivo, aunque sea una letra, su huella deja de coincidir. Para comprobarlo: «Verificar archivo».</p>
        <div class="dlg-actions"><button class="btn" type="button" data-copiar>Copiar huella</button><button class="btn primary" type="button" data-cancel>Listo</button></div>`);
      d.querySelector('[data-copiar]').onclick = () => copiar(huella, 'Huella copiada');
      d.querySelector('[data-cancel]').onclick = () => d.close();
      if (pestana === 'cambios') cargar(true);
    } catch (ex) { mostrarAviso(ex.message, 'error'); } finally { root.querySelectorAll('[data-exportar]').forEach(x => { x.disabled = false; }); }
  }));

  // Verificar un archivo exportado. | EN: Verify an exported file.
  $('#verificar').addEventListener('click', () => {
    const d = dialogo(`<h2>Verificar un archivo exportado</h2>
      <p class="muted" style="margin:.5rem 0 1rem">Elige un Excel o PDF que salió de esta auditoría. Se calcula su huella y se compara con las exportaciones registradas. El archivo no se guarda.</p>
      <form novalidate data-sin-aviso><div class="field"><span class="field-lbl">Archivo</span>
        <label class="aud-archivo" for="v-archivo"><input class="sr-only" type="file" id="v-archivo" accept=".xlsx,.pdf" required>
          <span class="btn">Elegir archivo</span><span class="aud-archivo-nombre" id="v-nombre">Ningún archivo elegido · Excel o PDF, o arrástralo aquí</span></label></div>
        <div id="v-res" class="aud-verif" aria-live="polite"></div>
        <div class="dlg-actions"><button class="btn" type="button" data-cancel>Cerrar</button><button class="btn primary" type="submit">Verificar</button></div></form>`);
    const res = d.querySelector('#v-res'), entrada = d.querySelector('#v-archivo'), zona = d.querySelector('.aud-archivo');
    // Muestra el archivo elegido; también se puede soltar encima. | EN: Shows the chosen file; dropping also works.
    const elegido = () => {
      const a = entrada.files[0];
      d.querySelector('#v-nombre').innerHTML = a ? `${esc(a.name)}<small>${(a.size / 1024).toLocaleString('es-CO', { maximumFractionDigits: 0 })} KB</small>` : 'Ningún archivo elegido · Excel o PDF, o arrástralo aquí';
      zona.classList.toggle('con-archivo', !!a); res.innerHTML = '';
    };
    entrada.addEventListener('change', elegido);
    zona.addEventListener('dragover', e => { e.preventDefault(); zona.classList.add('encima'); });
    zona.addEventListener('dragleave', () => zona.classList.remove('encima'));
    zona.addEventListener('drop', e => { e.preventDefault(); zona.classList.remove('encima'); if (e.dataTransfer.files.length) { entrada.files = e.dataTransfer.files; elegido(); } });
    d.querySelector('[data-cancel]').onclick = () => d.close();
    d.querySelector('form').addEventListener('submit', async e => {
      e.preventDefault();
      const archivo = d.querySelector('#v-archivo').files[0];
      if (!archivo) { res.innerHTML = '<div class="notice warn">Elige el archivo.</div>'; return; }
      const boton = e.submitter; boton.disabled = true; res.innerHTML = '<p class="muted">Calculando…</p>';
      try {
        const r = await api('/auditoria/verificar', { method: 'POST', blob: new Blob([archivo], { type: 'application/octet-stream' }) });
        const x = r.exportacion;
        res.innerHTML = r.coincide
          ? `<div class="notice ok"><strong>El archivo coincide: no fue alterado.</strong><br>Lo exportó ${esc(x.persona)} el ${esc(fechaHora(x.fecha))}
              (${esc(x.pestana === 'seguridad' ? 'Seguridad' : 'Cambios')}, ${esc(x.formato === 'pdf' ? 'PDF' : 'Excel')}, ${Number(x.filas).toLocaleString('es-CO')} filas).<br>Filtros: ${esc(x.filtros)}</div>`
          : '<div class="notice danger"><strong>No coincide con ninguna exportación registrada.</strong><br>El archivo fue modificado o no salió de esta auditoría.</div>';
        res.insertAdjacentHTML('beforeend', `<p class="aud-huella muted">Huella: <code>${esc(r.huella)}</code></p>`);
      } catch (ex) { res.innerHTML = `<div class="notice danger">${esc(ex.message)}</div>`; } finally { boton.disabled = false; }
    });
  });

  ponerPestana(pestana);
}
