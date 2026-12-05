// Nombre sencillo del equipo desde el que se hizo algo («Chrome en Windows»), a partir del agente del navegador.
// Solo es orientativo (el agente lo puede cambiar quien quiera): sirve para que la persona reconozca si fue ella.
const NAVEGADORES = [[/Edg\//, 'Edge'], [/OPR\/|Opera/, 'Opera'], [/Firefox\//, 'Firefox'], [/Chrome\//, 'Chrome'], [/Safari\//, 'Safari']];
const SISTEMAS = [[/Windows/, 'Windows'], [/Android/, 'Android'], [/iPhone|iPad|iOS/, 'iPhone o iPad'], [/Mac OS X|Macintosh/, 'Mac'], [/Linux/, 'Linux']];

function equipo(agente) {
  const a = String(agente || '');
  const nav = NAVEGADORES.find(([re]) => re.test(a))?.[1], so = SISTEMAS.find(([re]) => re.test(a))?.[1];
  if (nav && so) return `${nav} en ${so}`;
  return nav || so || 'un equipo desconocido';
}
module.exports = { equipo };
