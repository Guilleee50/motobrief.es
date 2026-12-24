// Portada (0.22.0) y páginas interiores (0.23.0): de día, atardecer o noche ANTES de pintar, para que el paisaje no salga de día
// y cambie al cargar. Script propio y no en línea (la CSP no deja scripts incrustados); va en
// <head>, sin defer. Pone data-escena en <html> (los colores están en paisaje.css) y el color de la
// barra del sistema. La lluvia y la zona de cada uno las pone después src/scripts/portada.ts.
//
// Misma cuenta que momento() y sol() de src/lib/ (tests/portada-js.test.ts compara las dos), con el sol y la
// hora de la zona: la de la página (data-zona en <html>, solo en la de cada ciudad) o la guardada en este
// navegador (dm-zona-sol, src/lib/zone-choice.ts). Si no hay, Barcelona. También elige el paisaje.
// ?hora=HH:MM para probar otra hora.
(function () {
  // Con JavaScript, en el móvil la lista es una hoja que se abre (portada.css, src/scripts/hoja.ts)
  document.documentElement.classList.add('js');
  var COLORES = { dia: '#1b62a6', atardecer: '#3b2a63', noche: '#0e1940' };
  var lat = 41.39, lon = 2.17, tz = 'Europe/Madrid';
  try {
    var zona = document.documentElement.dataset.zona || '';
    if (!zona) {
      var guardada = localStorage.getItem('dm-zona-sol') || '';
      if (guardada.split('|')[0] === localStorage.getItem('motobrief-zona')) zona = guardada;
    }
    var z = zona.split('|');
    if (z.length === 5 && isFinite(z[1]) && isFinite(z[2])) {
      new Intl.DateTimeFormat('en-GB', { timeZone: z[3] }); // si no vale, lanza y se queda Barcelona
      lat = Number(z[1]);
      lon = Number(z[2]);
      tz = z[3];
      document.documentElement.dataset.paisaje = z[4] === 'ciudad' ? 'ciudad' : 'barcelona';
    }
  } catch (err) {
    // localStorage bloqueado: Barcelona
  }
  try {
    var p = {};
    new Intl.DateTimeFormat('en-GB', {
      timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
    })
      .formatToParts(new Date())
      .forEach(function (x) {
        p[x.type] = Number(x.value);
      });
    var ahora = p.hour * 60 + p.minute;
    var prueba = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(new URLSearchParams(location.search).get('hora') || '');
    if (prueba) ahora = Number(prueba[1]) * 60 + Number(prueba[2]);

    var R = Math.PI / 180;
    var mediodia = Date.UTC(p.year, p.month - 1, p.day, 12);
    // Lo que la zona va por delante de UTC ese día a mediodía (minutos)
    var desfase = Number(new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', hourCycle: 'h23' }).format(mediodia)) * 60 - 720;
    var t = (mediodia - Date.UTC(2000, 0, 1, 12)) / 86400000 / 36525;
    var l = 280.46646 + 36000.76983 * t;
    var m = (357.52911 + 35999.05029 * t) * R;
    var e = 0.016708634 - 0.000042037 * t;
    var c = 1.914602 * Math.sin(m) + 0.019993 * Math.sin(2 * m) + 0.000289 * Math.sin(3 * m);
    var o = (23.43929 - 0.0130042 * t) * R;
    var d = Math.asin(Math.sin(o) * Math.sin((l + c - 0.00569 - 0.00478 * Math.sin((125.04 - 1934.136 * t) * R)) * R));
    var y = Math.pow(Math.tan(o / 2), 2);
    l *= R;
    var ec = (4 / R) * (y * Math.sin(2 * l) - 2 * e * Math.sin(m) + 4 * e * y * Math.sin(m) * Math.cos(2 * l) - 0.5 * y * y * Math.sin(4 * l) - 1.25 * e * e * Math.sin(2 * m));
    lat *= R;
    var medio = (Math.acos((Math.sin(-0.833 * R) - Math.sin(lat) * Math.sin(d)) / (Math.cos(lat) * Math.cos(d))) / R) * 4;
    var sur = 720 - 4 * lon - ec + desfase;
    var puesta = Math.round(sur + medio);

    var escena = 'noche';
    if (ahora >= puesta - 45 && ahora < puesta + 30) escena = 'atardecer';
    else if (ahora >= Math.round(sur - medio) && ahora < puesta) escena = 'dia';
    document.documentElement.dataset.escena = escena;
    document.querySelector('meta[name="theme-color"]').content = COLORES[escena];
  } catch (err) {
    // Sin Intl o lo que sea: los colores de día hasta que llegue scripts/portada.ts
  }
})();
