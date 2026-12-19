// Verificación en dos pasos (6I) en la interfaz: el código QR con su clave, los códigos de respaldo (copiar y descargar)
// y las ventanas de Mi perfil (activar, códigos nuevos y desactivar). El ingreso (login.js) usa las mismas piezas.
// EN: Two-step verification (6I) UI: QR with its key, backup codes (copy and download) and My profile dialogs.
import { api } from './api.js';
import { esc, copiar, dialogo, ojosClave } from './ui.js';

// Los tres pasos para configurarla. | EN: The three set-up steps.
export const PASOS = `<ol class="dp-pasos">
  <li>Instala en tu celular una aplicación autenticadora: Google Authenticator, Microsoft Authenticator u otra.</li>
  <li>Ábrela, toca «Agregar» y escanea este código QR.</li>
  <li>Escribe aquí el código de 6 dígitos que te muestra.</li></ol>`;

// El QR lo dibuja el servidor (SVG propio, sin datos de fuera). | EN: The QR is drawn by the server (own SVG).
export const htmlQr = d => `<div class="dp-qr">
    <div class="dp-qr-img" role="img" aria-label="Código QR para la aplicación autenticadora">${d.qr}</div>
    <div class="dp-qr-txt"><p class="muted">¿No puedes escanearlo? Escribe esta clave en la aplicación:</p>
      <p class="dp-clave"><code id="dp-secreto">${esc(d.secreto)}</code></p>
      <p class="dp-qr-acc"><button class="btn sm" type="button" data-dp-copiar-clave>Copiar la clave</button>
        <a class="btn sm" href="${esc(d.enlace)}" data-dp-abrir>Abrir en la aplicación</a></p>
      <p class="hint">«Abrir en la aplicación» sirve si estás en el celular.</p></div></div>`;

// Campo del código. respaldo: también acepta un código de respaldo. | EN: Code input; respaldo: backup codes too.
export const campoCodigo = (id, etiqueta = 'Código de 6 dígitos') => `<div class="field"><label for="${id}">${etiqueta}</label>
    <input class="input dp-input" id="${id}" inputmode="numeric" autocomplete="one-time-code" maxlength="9" spellcheck="false" autocapitalize="off" required></div>`;

export const htmlCodigos = codigos => `<ol class="dp-codigos">${codigos.map(c => `<li><code>${esc(c)}</code></li>`).join('')}</ol>
  <p class="dp-codigos-acc"><button class="btn sm" type="button" data-dp-copiar>Copiar</button><button class="btn sm" type="button" data-dp-descargar>Descargar</button></p>`;

// Un botón dice «Copiado» un momento (en el ingreso no hay avisos flotantes). | EN: The button says «Copied» briefly.
const avisarEn = (b, texto) => { const antes = b.textContent; b.textContent = texto; setTimeout(() => { b.textContent = antes; }, 2000); };

export function enlazarQr(root) {
  root.querySelector('[data-dp-copiar-clave]')?.addEventListener('click', async e => {
    if (await copiar(root.querySelector('#dp-secreto').textContent.replace(/\s/g, ''), 'Clave copiada')) avisarEn(e.currentTarget, 'Copiada ✓');
  });
}

export function enlazarCodigos(root, codigos, email) {
  const texto = ['Códigos de respaldo de la verificación en dos pasos', `Cuenta: ${email}`,
    `Generados: ${new Date().toLocaleString('es-CO', { dateStyle: 'long', timeStyle: 'short' })}`,
    'Cada código sirve una sola vez. Guárdalos en un lugar seguro; los anteriores dejan de servir.', '',
    ...codigos.map((c, i) => `${String(i + 1).padStart(2, ' ')}. ${c}`), ''].join('\n');
  root.querySelector('[data-dp-copiar]').addEventListener('click', async e => { if (await copiar(texto, 'Códigos copiados')) avisarEn(e.currentTarget, 'Copiados ✓'); });
  root.querySelector('[data-dp-descargar]').addEventListener('click', () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([texto], { type: 'text/plain;charset=utf-8' }));
    a.download = 'codigos-de-respaldo.txt'; document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  });
}

// Error en una ventana; el campo queda marcado y con el foco. | EN: Shows an error in a dialog and marks the field.
const fallo = (f, ex, campo) => {
  const err = f.querySelector('.form-error'); err.textContent = ex.message; err.hidden = false;
  if (campo) { campo.setAttribute('aria-invalid', 'true'); campo.select?.(); campo.focus(); }
};
const ocupado = (b, si, texto) => { b.disabled = si; b.innerHTML = si ? `<span class="spinner"></span> ${esc(texto)}` : esc(texto); };

// Los códigos recién generados: la ventana solo se cierra al confirmar que se guardaron.
// EN: Freshly generated codes: the dialog closes only after confirming they were saved.
export function mostrarCodigos(codigos, email, { titulo = 'Guarda tus códigos de respaldo' } = {}) {
  return new Promise(listo => {
    const d = dialogo(`<h2>${esc(titulo)}</h2>
      <p class="muted">Si pierdes el celular, entra con uno de estos códigos. Cada uno sirve una sola vez y no se vuelven a mostrar: cópialos o descárgalos y guárdalos en un lugar seguro.</p>
      ${htmlCodigos(codigos)}
      <label class="check dp-guarde"><input type="checkbox" id="dp-guarde" data-sin-aviso> Ya guardé mis códigos</label>
      <div class="dlg-actions"><button class="btn primary" type="button" id="dp-listo" disabled>Listo</button></div>`, { cerrable: false, clase: 'dlg-dp' });
    enlazarCodigos(d, codigos, email);
    d.querySelector('#dp-guarde').addEventListener('change', e => { d.querySelector('#dp-listo').disabled = !e.target.checked; });
    d.querySelector('#dp-listo').addEventListener('click', () => { d.close(true); listo(); });
  });
}

// Mi perfil: activarla (QR, primer código y códigos de respaldo). Devuelve el estado nuevo o null si se canceló.
// EN: My profile: turn it on (QR, first code, backup codes). Returns the new state or null if cancelled.
export async function abrirActivar(email) {
  const datos = await api('/mis-dos-pasos/iniciar', { method: 'POST' });
  return new Promise(listo => {
    const d = dialogo(`<h2>Activar la verificación en dos pasos</h2>${PASOS}${htmlQr(datos)}
      <form id="dp-f" novalidate><div class="form-error" role="alert" hidden></div>${campoCodigo('dp-codigo')}
        <div class="dlg-actions"><button class="btn" type="button" data-cancel>Cancelar</button><button class="btn primary" type="submit">Activar</button></div></form>`, { clase: 'dlg-dp' });
    enlazarQr(d);
    const f = d.querySelector('#dp-f'), campo = d.querySelector('#dp-codigo');
    d.querySelector('[data-cancel]').onclick = () => d.close();
    let exito = false;
    d.addEventListener('close', () => { if (!exito) listo(null); });
    campo.addEventListener('input', () => campo.removeAttribute('aria-invalid'));
    f.addEventListener('submit', async e => {
      e.preventDefault(); f.querySelector('.form-error').hidden = true;
      if (!/^\d{6}$/.test(campo.value.replace(/\s/g, ''))) return fallo(f, new Error('Escribe los 6 dígitos que muestra la aplicación'), campo);
      const b = e.submitter || f.querySelector('[type=submit]'); ocupado(b, true, 'Activando…');
      try {
        const r = await api('/mis-dos-pasos/activar', { method: 'POST', body: { codigo: campo.value } });
        exito = true; d.close(true);
        await mostrarCodigos(r.codigos, email, { titulo: 'Verificación activada: guarda tus códigos' });
        listo(r);
      } catch (ex) { ocupado(b, false, 'Activar'); fallo(f, ex, campo); }
    });
    campo.focus();
  });
}

// Mi perfil: códigos de respaldo nuevos (pide un código de la aplicación). | EN: New backup codes (needs an app code).
export function abrirCodigosNuevos(email) {
  return new Promise(listo => {
    const d = dialogo(`<h2>Códigos de respaldo nuevos</h2>
      <p class="muted">Se generan 10 códigos nuevos y los que tienes ahora dejan de servir. Para confirmar que eres tú, escribe el código de tu aplicación.</p>
      <form id="dp-f" novalidate><div class="form-error" role="alert" hidden></div>${campoCodigo('dp-codigo', 'Código de la aplicación')}
        <div class="dlg-actions"><button class="btn" type="button" data-cancel>Cancelar</button><button class="btn primary" type="submit">Generar</button></div></form>`, { clase: 'dlg-dp' });
    const f = d.querySelector('#dp-f'), campo = d.querySelector('#dp-codigo');
    d.querySelector('[data-cancel]').onclick = () => d.close();
    let exito = false;
    d.addEventListener('close', () => { if (!exito) listo(null); });
    f.addEventListener('submit', async e => {
      e.preventDefault(); f.querySelector('.form-error').hidden = true;
      if (!/^\d{6}$/.test(campo.value.replace(/\s/g, ''))) return fallo(f, new Error('Escribe los 6 dígitos que muestra la aplicación'), campo);
      const b = e.submitter || f.querySelector('[type=submit]'); ocupado(b, true, 'Generando…');
      try {
        const r = await api('/mis-dos-pasos/codigos', { method: 'POST', body: { codigo: campo.value } });
        exito = true; d.close(true);
        await mostrarCodigos(r.codigos, email, { titulo: 'Tus códigos de respaldo nuevos' });
        listo(r);
      } catch (ex) { ocupado(b, false, 'Generar'); fallo(f, ex, campo); }
    });
    campo.focus();
  });
}

// Mi perfil: desactivarla (pide la contraseña). | EN: My profile: turn it off (needs the password).
export function abrirDesactivar() {
  return new Promise(listo => {
    const d = dialogo(`<h2>¿Desactivar la verificación en dos pasos?</h2>
      <p class="muted">Al entrar ya no se pedirá el código del celular, tus códigos de respaldo dejarán de servir y se olvidarán tus equipos de confianza.</p>
      <form id="dp-f" novalidate><div class="form-error" role="alert" hidden></div>
        <div class="field"><label for="dp-clave">Tu contraseña</label><input class="input" id="dp-clave" type="password" autocomplete="current-password" required></div>
        <div class="dlg-actions"><button class="btn" type="button" data-cancel>Cancelar</button><button class="btn danger-solid" type="submit">Desactivar</button></div></form>`, { clase: 'dlg-dp' });
    ojosClave(d);
    const f = d.querySelector('#dp-f'), campo = d.querySelector('#dp-clave');
    d.querySelector('[data-cancel]').onclick = () => d.close();
    let exito = false;
    d.addEventListener('close', () => { if (!exito) listo(null); });
    f.addEventListener('submit', async e => {
      e.preventDefault(); f.querySelector('.form-error').hidden = true;
      if (!campo.value) return fallo(f, new Error('Escribe tu contraseña'), campo);
      const b = e.submitter || f.querySelector('[type=submit]'); ocupado(b, true, 'Desactivando…');
      try { const r = await api('/mis-dos-pasos/desactivar', { method: 'POST', body: { clave: campo.value } }); exito = true; d.close(true); listo(r); }
      catch (ex) { ocupado(b, false, 'Desactivar'); fallo(f, ex, campo); }
    });
    campo.focus();
  });
}
