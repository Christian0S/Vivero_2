// Los mismos filtros en todas las pantallas con listas, como listas desplegables (combo box):
//   - Estado: Activos (por defecto) / Inactivos (n) / Todos (o en femenino: Activas…);
//   - Categoría: Todas (por defecto) o una categoría.
// El nombre va ARRIBA de cada lista. Cada pantalla recuerda su elección mientras dure la sesión del navegador
// (sessionStorage).
import { esc } from './ui.js';

const leer = pantalla => { try { return JSON.parse(sessionStorage.getItem(`filtros:${pantalla}`)) || {}; } catch { return {}; } };
/* Sin almacenamiento: no se recuerda. | EN: No storage: not remembered. */
const guardar = (pantalla, v) => { try { sessionStorage.setItem(`filtros:${pantalla}`, JSON.stringify({ ...leer(pantalla), ...v })); } catch { } };
const ESTADOS = ['activos', 'inactivos', 'todos'];
const campo = (id, etiqueta, opciones) => `<div class="filtro"><label for="${id}">${etiqueta}</label><select class="input" id="${id}">${opciones}</select></div>`;

// coincide(activo): si un registro con ese «activo» entra en el estado elegido. contar(n): pone «Inactivos (n)».
// etiquetas: para nombrar distinto los estados (Repositorios: Activos / Eliminados / Todos).
export function filtroEstado(caja, { pantalla, femenino = false, etiquetas = null, alCambiar }) {
  const t = etiquetas || (femenino ? ['Activas', 'Inactivas', 'Todas'] : ['Activos', 'Inactivos', 'Todos']);
  let v = ESTADOS.includes(leer(pantalla).estado) ? leer(pantalla).estado : 'activos';
  const id = `filtro-estado-${pantalla}`;
  caja.innerHTML = campo(id, 'Estado', ESTADOS.map((x, i) => `<option value="${x}" ${x === v ? 'selected' : ''}>${t[i]}</option>`).join(''));
  const sel = caja.querySelector('select');
  sel.addEventListener('change', () => { v = sel.value; guardar(pantalla, { estado: v }); alCambiar?.(v); });
  return {
    valor: () => v,
    poner: x => { if (!ESTADOS.includes(x) || x === v) return; v = sel.value = x; guardar(pantalla, { estado: v }); alCambiar?.(v); },
    coincide: activo => v === 'todos' || (v === 'inactivos') === (activo === false),
    contar: n => { sel.querySelector('[value="inactivos"]').textContent = `${t[1]}${n ? ` (${n})` : ''}`; },
  };
}

// categorias: [{ id, nombre }]; valor(): id elegido o null (= todas); nombre(): su nombre.
// EN: categorias: [{ id, nombre }]; valor(): chosen id or null (= all); nombre(): its name.
export function filtroCategoria(caja, { pantalla, categorias, alCambiar }) {
  const previa = leer(pantalla).categoria;
  let actual = categorias.some(c => c.id === previa) ? previa : null;
  const id = `filtro-cat-${pantalla}`;
  caja.innerHTML = campo(id, 'Categoría', `<option value="">Todas</option>${categorias.map(c =>
    `<option value="${c.id}" ${c.id === actual ? 'selected' : ''}>${esc(c.nombre)}</option>`).join('')}`);
  const sel = caja.querySelector('select');
  sel.addEventListener('change', () => { actual = Number(sel.value) || null; guardar(pantalla, { categoria: actual }); alCambiar?.(actual); });
  return { valor: () => actual, nombre: () => categorias.find(c => c.id === actual)?.nombre ?? null };
}
