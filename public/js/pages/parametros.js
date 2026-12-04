// Parámetros del sistema, por pestañas: una sección a la vez. Los grupos, su orden y las ayudas vienen de la base
// (columnas orden y ayuda), así un parámetro nuevo aparece en su lugar sin tocar esta pantalla.
import { api } from '../api.js';
import { esc, toast, fechaHora, icon } from '../ui.js';
export const title = 'Parámetros';

const tam = n => (n >= 1048576 ? `${(n / 1048576).toLocaleString('es-CO', { maximumFractionDigits: 1 })} MB` : `${Math.max(0, Math.round(n / 1024)).toLocaleString('es-CO')} KB`);
const ESTADO_REPO = { sin_ubicacion: '<span class="badge danger">Sin ubicación</span>', no_disponible: '<span class="badge warn">No disponible</span>', otro_sistema: '<span class="badge warn">Otro sistema</span>' };
// Datos de contacto que el catálogo muestra a los clientes: si alguno está vacío se avisa y el campo se resalta
const CONTACTO = ['empresa.whatsapp', 'empresa.telefono', 'empresa.direccion', 'empresa.ciudad', 'empresa.horario', 'empresa.correo'];
const slug = g => g.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-');
const MEMORIA = 'parametros-pestana';

export async function render(root, { user, alive }) {
  const verRepos = user.permisos.includes('repositorios.admin') || user.permisos.includes('parametros.admin');
  const [lista, repos, correo] = await Promise.all([api('/parametros'), verRepos ? api('/repositorios').then(r => r.repositorios).catch(() => []) : [],
    api('/admin/correo').catch(() => null)]);   // null: identidad no responde; la pestaña no se muestra
  if (!alive()) return;
  const grupos = [...new Set(lista.map(p => p.grupo))];   // en el orden de la base
  const vacio = p => CONTACTO.includes(p.clave) && p.publico && !String(p.valor).trim();
  const faltanDe = g => lista.filter(p => p.grupo === g && vacio(p)).length;
  const faltan = lista.filter(vacio);
  const grupoContacto = faltan[0]?.grupo;
  const reposMal = repos.filter(r => r.estado !== 'ok').length;
  const pestanas = [...grupos.map(g => ({ id: slug(g), nombre: g, aviso: faltanDe(g) })), ...(correo ? [{ id: 'correo', nombre: 'Correo', aviso: correo.configurado ? 0 : '!' }] : []), ...(repos.length ? [{ id: 'archivos', nombre: 'Archivos', aviso: reposMal }] : [])];

  // Ayuda debajo del campo: la de la base y, si es un número con rango, el rango
  const ayuda = p => [p.ayuda, p.minimo !== null || p.maximo !== null ? `Entre ${p.minimo ?? '…'} y ${p.maximo ?? '…'}.` : ''].filter(Boolean).join(' ');
  const campo = p => {
    const id = `p-${esc(p.clave)}`, comun = `id="${id}" data-clave="${esc(p.clave)}" data-orig="${esc(p.valor)}"`;
    const publico = p.publico ? ` <span class="param-pub" title="Se muestra en el catálogo público">${icon('eye')}<span class="sr-only">Se muestra en el catálogo</span></span>` : '';
    const tipo = { entero: 'inputmode="decimal"', decimal: 'inputmode="decimal"', correo: 'type="email"', url: 'type="url" placeholder="https://"', telefono: 'type="tel"', whatsapp: 'type="tel"' }[p.tipo] || '';
    const control = p.tipo === 'parrafo'
      ? `<textarea class="input" ${comun} maxlength="300" rows="4">${esc(p.valor)}</textarea>`
      : `<input class="input" ${comun} value="${esc(p.valor)}" maxlength="120" ${tipo}>`;
    return `<div class="field ${vacio(p) ? 'falta' : ''} ${p.tipo === 'parrafo' ? 'ancho' : ''}"><label for="${id}">${esc(p.descripcion)}${publico}</label>
      ${control}${ayuda(p) ? `<span class="hint">${esc(ayuda(p))}</span>` : ''}<span class="field-error" data-err hidden></span></div>`;
  };

  root.innerHTML = `<div class="page-head"><div><h1>Parámetros</h1>
      <p>Ajustes del sistema por secciones. Los campos con <span class="param-pub">${icon('eye')}</span> se muestran en el catálogo público.</p></div></div>
    ${faltan.length ? `<div class="notice warn param-aviso"><span>Al catálogo le faltan <b>${faltan.length}</b> dato(s) de contacto para que los clientes sepan cómo comunicarse.</span>
      <button class="btn sm" type="button" data-ir="${slug(grupoContacto)}">Completar</button></div>` : ''}
    <div class="card param-card">
      <div class="param-tabs" role="tablist" aria-label="Secciones de parámetros">${pestanas.map(t => `
        <button class="param-tab" type="button" role="tab" id="tab-${t.id}" aria-controls="panel-${t.id}" data-tab="${t.id}" aria-selected="false" tabindex="-1">
          ${esc(t.nombre)}${t.aviso ? `<span class="param-tab-aviso" title="Requiere atención">${t.aviso}</span>` : ''}<span class="param-tab-cambios" title="Cambios sin guardar" hidden></span></button>`).join('')}
      </div>
      ${grupos.map(g => `<section class="param-panel" role="tabpanel" id="panel-${slug(g)}" aria-labelledby="tab-${slug(g)}" hidden>
        <form class="form-grid" data-grupo="${esc(g)}" novalidate>
          <div class="param-grid">${lista.filter(p => p.grupo === g).map(campo).join('')}</div>
          <div class="dlg-actions"><button class="btn primary" type="submit">Guardar ${esc(g.toLowerCase())}</button></div>
        </form></section>`).join('')}
      ${correo ? `<section class="param-panel" role="tabpanel" id="panel-correo" aria-labelledby="tab-correo" hidden>
        <p class="muted" style="margin-bottom:1rem">Por este correo le llegan a cada persona su clave temporal y el aviso cuando cambia su contraseña.
          Se configura en el archivo <code>.env</code> del servidor; la clave nunca se muestra aquí.</p>
        <div class="param-correo">
          <dl class="param-datos">
            <dt>Estado</dt><dd>${correo.configurado ? '<span class="badge ok">Configurado</span>' : '<span class="badge warn">Sin configurar</span>'}</dd>
            <dt>Servidor</dt><dd>${correo.servidor ? `<code>${esc(correo.servidor)}</code> · puerto ${esc(correo.puerto)}` : '<span class="muted">—</span>'}</dd>
            <dt>Cuenta</dt><dd>${esc(correo.usuario) || '<span class="muted">—</span>'}</dd>
            <dt>Remitente</dt><dd>${esc(correo.remitente) || '<span class="muted">—</span>'}</dd>
          </dl>
          ${correo.configurado ? '' : `<div class="notice warn"><b>Para activarlo con Gmail:</b> en la cuenta de Google activa la verificación en dos pasos,
            crea una «contraseña de aplicación» y escribe en el <code>.env</code>: <code>SMTP_HOST=smtp.gmail.com</code>, <code>SMTP_PUERTO=465</code>,
            <code>SMTP_USUARIO</code> (la cuenta), <code>SMTP_CLAVE</code> (la contraseña de aplicación, sin espacios) y <code>SMTP_REMITENTE</code>. Luego reinicia el servidor.</div>`}
        </div>
        <form id="form-prueba" class="con-boton" novalidate>
          <div class="field" style="flex:1"><label for="prueba-para">Enviar un correo de prueba a</label>
            <input class="input" id="prueba-para" type="email" maxlength="120" value="${esc(user.email || '')}" required>
            <span class="hint">Llega en menos de un minuto; si no lo ves, revisa la carpeta de spam.</span></div>
          <button class="btn primary" type="submit">${icon('mail')} Enviar prueba</button>
        </form>
        <div id="prueba-res" class="notice" role="status" hidden></div>
      </section>` : ''}
      ${repos.length ? `<section class="param-panel" role="tabpanel" id="panel-archivos" aria-labelledby="tab-archivos" hidden>
        <div class="cat-cars-head"><p class="muted">Dónde se guarda cada clase de archivo. Se administran en su propia pantalla.</p>
          ${user.permisos.includes('repositorios.admin') ? '<a class="btn sm" href="#/repositorios">Administrar repositorios</a>' : ''}</div>
        <div class="table-wrap"><table><thead><tr><th>Repositorio</th><th>Ubicación</th><th>Carpeta</th><th>Máximo</th><th>Tipos</th></tr></thead><tbody>
          ${repos.map(r => `<tr><td><strong>${esc(r.nombre)}</strong><small class="muted" style="display:block"><code>${esc(r.codigo)}</code></small></td>
            <td>${r.ubicacion ? `<code>${esc(r.ubicacion)}</code> ` : ''}${ESTADO_REPO[r.estado] || ''}</td>
            <td><code>${esc(r.carpeta)}</code></td><td>${tam(r.max_bytes)}</td><td>${esc(r.tipos.join(', '))}</td></tr>`).join('')}</tbody></table></div>
      </section>` : ''}
    </div>
    <p class="muted" style="margin-top:1rem;font-size:.85rem">Última modificación: ${esc(fechaHora(lista.map(p => p.actualizado_en).sort().pop()))}</p>`;

  // ── Pestañas: una sección a la vez; lo escrito en otra pestaña se conserva hasta guardarlo ──
  const tabs = [...root.querySelectorAll('.param-tab')];
  const abrir = (id, foco = false) => {
    if (!tabs.some(t => t.dataset.tab === id)) id = tabs[0].dataset.tab;
    for (const t of tabs) {
      const sel = t.dataset.tab === id;
      t.setAttribute('aria-selected', String(sel)); t.tabIndex = sel ? 0 : -1;
      root.querySelector(`#panel-${t.dataset.tab}`).hidden = !sel;
      if (sel && foco) t.focus();
    }
    try { sessionStorage.setItem(MEMORIA, id); } catch { /* sin almacenamiento: no pasa nada */ }
  };
  const barra = root.querySelector('.param-tabs');
  barra.addEventListener('click', e => { const t = e.target.closest('.param-tab'); if (t) abrir(t.dataset.tab); });
  barra.addEventListener('keydown', e => {   // flechas, Inicio y Fin para moverse entre pestañas
    const i = tabs.indexOf(document.activeElement); if (i < 0) return;
    const j = { ArrowRight: (i + 1) % tabs.length, ArrowLeft: (i - 1 + tabs.length) % tabs.length, Home: 0, End: tabs.length - 1 }[e.key];
    if (j !== undefined) { e.preventDefault(); abrir(tabs[j].dataset.tab, true); }
  });
  root.querySelector('[data-ir]')?.addEventListener('click', e => {
    abrir(e.currentTarget.dataset.ir); root.querySelector(`#panel-${e.currentTarget.dataset.ir} .falta .input`)?.focus();
  });
  let guardada = null; try { guardada = sessionStorage.getItem(MEMORIA); } catch { /* */ }
  abrir(guardada || (grupoContacto ? slug(grupoContacto) : tabs[0].dataset.tab));

  // «Guardar» de cada sección deshabilitado mientras ningún valor sea distinto del guardado; la pestaña marca los cambios pendientes
  const revisar = form => {
    const b = form.querySelector('[type="submit"]'), hay = [...form.querySelectorAll('[data-clave]')].some(i => i.value.trim() !== i.dataset.orig);
    b.disabled = !hay; b.title = hay ? '' : 'No hay cambios para guardar';
    root.querySelector(`#tab-${form.closest('.param-panel').id.slice('panel-'.length)} .param-tab-cambios`).hidden = !hay;
  };
  root.querySelectorAll('form[data-grupo]').forEach(f => { revisar(f); f.addEventListener('input', () => revisar(f)); });

  // Correo de prueba: dice en palabras sencillas qué falló (clave rechazada, servidor, sin configurar…)
  root.querySelector('#form-prueba')?.addEventListener('submit', async e => {
    e.preventDefault();
    const para = root.querySelector('#prueba-para'), res = root.querySelector('#prueba-res'), btn = e.submitter;
    if (!para.checkValidity()) { res.className = 'notice warn'; res.textContent = 'Escribe un correo válido.'; res.hidden = false; return; }
    btn.disabled = true; res.className = 'notice'; res.textContent = `Enviando a ${para.value.trim()}…`; res.hidden = false;
    try {
      const r = await api('/admin/correo/prueba', { method: 'POST', body: { para: para.value.trim() } });
      res.className = `notice ${r.estado === 'enviado' ? 'ok' : 'warn'}`; res.textContent = r.mensaje;
    } catch (ex) { res.className = 'notice warn'; res.textContent = ex.message; }
    finally { btn.disabled = false; }
  });

  root.addEventListener('submit', async e => {
    e.preventDefault();
    const form = e.target.closest('form'), btn = e.submitter;
    if (!form?.matches('form[data-grupo]')) return;
    const campos = [...form.querySelectorAll('[data-clave]')].filter(i => i.value.trim() !== i.dataset.orig);
    if (!campos.length) { toast('No hay cambios para guardar'); return; }
    btn.disabled = true; let ok = 0;
    for (const i of campos) {
      const caja = i.closest('.field'), err = caja.querySelector('[data-err]'); err.hidden = true;
      try {
        const r = await api(`/parametros/${encodeURIComponent(i.dataset.clave)}`, { method: 'PUT', body: { valor: i.value } });
        i.value = i.dataset.orig = r.valor; ok++;
        if (String(r.valor).trim()) caja.classList.remove('falta');
      } catch (ex) { err.textContent = ex.message; err.hidden = false; }
    }
    revisar(form);
    if (ok) toast(ok === campos.length ? 'Parámetros guardados' : `Se guardaron ${ok} de ${campos.length}; revisa los marcados`, ok === campos.length ? '' : 'error');
  });
}
