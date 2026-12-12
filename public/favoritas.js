// Portada (0.21.0): clases en <html> ANTES de pintar, para que las favoritas, «Pon tu trayecto»
// y el modo noche salgan ya bien y nada salte al cargar. Script propio y no en línea (la CSP no
// deja scripts incrustados); va en <head> sin defer. El CSS de cada herramienta está en
// /favoritas.css (src/pages/favoritas.css.ts) y lo demás en global.css.
//
// - fav-<id> por cada favorita (localStorage dm-favoritas: lista de ids) y con-favoritas.
// - sin-trayecto si no hay «Tu trayecto» (dm-trayecto o, antes de migrarlo, mb-ida-vuelta; ver
//   src/lib/trayecto.ts); primera-visita si además no hay favoritas.
// - noche: ya pasó el último trayecto de hoy (sin trayecto, las 20:00), hora de Madrid.
//   Misma regla que esNoche() en src/lib/portada.ts (tests/portada.test.ts prueba las dos).
//   ?hora=HH:MM para probar otra hora.
(function () {
  var clases = [];
  function json(v) {
    try {
      return JSON.parse(v);
    } catch (e) {
      return null;
    }
  }
  var hhmm = /^([01]\d|2[0-3]):[0-5]\d$/;
  function min(h) {
    return Number(h.slice(0, 2)) * 60 + Number(h.slice(3, 5));
  }
  try {
    var ls = window.localStorage;
    var favs = json(ls.getItem('dm-favoritas'));
    var n = 0;
    if (Array.isArray(favs)) {
      for (var i = 0; i < favs.length; i++) {
        if (typeof favs[i] === 'string' && /^[a-z][a-z-]{0,39}$/.test(favs[i])) {
          clases.push('fav-' + favs[i]);
          n++;
        }
      }
    }
    if (n) clases.push('con-favoritas');

    var guardado = ls.getItem('dm-trayecto');
    var t = null;
    if (guardado !== null) {
      var nuevo = json(guardado);
      if (nuevo && hhmm.test(nuevo.ida) && hhmm.test(nuevo.vuelta) && typeof nuevo.minutos === 'number') {
        t = { ida: nuevo.ida, vuelta: nuevo.vuelta, minutos: nuevo.minutos };
      }
    } else {
      var viejo = json(ls.getItem('mb-ida-vuelta'));
      if (viejo && hhmm.test(viejo.ida) && hhmm.test(viejo.vuelta) && typeof viejo.minutes === 'number') {
        t = { ida: viejo.ida, vuelta: viejo.vuelta, minutos: viejo.minutes };
      }
    }
    if (!t) clases.push('sin-trayecto');
    if (!t && !n) clases.push('primera-visita');

    var prueba = new URLSearchParams(location.search).get('hora');
    var ahora =
      prueba && hhmm.test(prueba)
        ? prueba
        : new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Madrid', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date());
    var fin = t ? Math.max(min(t.ida), min(t.vuelta)) + t.minutos : min('20:00');
    if (min(ahora) >= fin) clases.push('noche');
  } catch (e) {
    // localStorage bloqueado (algún modo privado): como en la primera visita
    clases.push('sin-trayecto', 'primera-visita');
  }
  document.documentElement.className += ' ' + clases.join(' ');
})();
