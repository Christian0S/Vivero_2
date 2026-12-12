// Parámetros del sistema (6C): solo valores sueltos (inventario, pedidos, alertas y seguridad), por pestañas. Lo
// demás tiene su pantalla: Empresa, Correo, Unidades de medida y Repositorios.
// EN: System settings (6C): standalone values only, by tabs. The rest has its own screen.
import { panelValores } from '../settings-panel.js';
export const titulo = 'Parámetros';

export const mostrar = (root, contexto) => panelValores(root, contexto, {
  titulo: 'Parámetros', base: '/parametros', memoria: 'parametros-pestana', guardado: 'Parámetros guardados',
  descripcion: 'Valores del sistema por secciones. Los datos de la empresa, el correo y las unidades de medida tienen su propia pantalla.',
});
