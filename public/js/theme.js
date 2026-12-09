// Tema claro u oscuro; se carga en <head> (sin «defer») para pintar el tema correcto desde el inicio.
// EN: Light or dark theme; loaded in <head> (no «defer») to paint the right theme from the start.
(function () {
  var html = document.documentElement, KEY = 'tema', saved = null;
  try { saved = localStorage.getItem(KEY); } catch (e) {}
  html.setAttribute('data-tema', saved === 'dark' ? 'dark' : 'light');   // Claro por defecto. | EN: Light by default.
  document.addEventListener('click', function (e) {
    var b = e.target.closest && e.target.closest('[data-tema-toggle]');
    if (!b) return;
    var next = html.getAttribute('data-tema') === 'dark' ? 'light' : 'dark';
    html.setAttribute('data-tema', next);
    try { localStorage.setItem(KEY, next); } catch (e2) {}
  });
})();
