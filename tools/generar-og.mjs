// Imagen al compartir el enlace (public/og.png, 1200x630): la portada de verdad, de día, con textos
// que valen cualquier día (sin previsión). La lanza tools/generar-og.sh.
import puppeteer from 'puppeteer-core';

const b = await puppeteer.launch({ executablePath: '/usr/bin/chromium-browser', args: ['--no-sandbox'] });
const p = await b.newPage();
await p.setViewport({ width: 1200, height: 630 });
await p.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }]);
// Un día cualquiera: el pollito sin gorro
await p.goto(`${process.argv[2]}/?hora=13:00&fecha=2027-03-10`, { waitUntil: 'load' });
await new Promise((r) => setTimeout(r, 2500));
await p.evaluate(async () => {
  const $ = (s) => document.querySelector(s);
  document.documentElement.dataset.escena = 'dia';
  for (const s of ['.panel', '.boton-zona', '.fecha']) $(s).style.display = 'none';
  const escena = $('.escena').style;
  escena.setProperty('--ancho', '1200px');
  escena.setProperty('--k', '0.92px');
  escena.setProperty('--letra-cartel', '34px');
  escena.setProperty('--tibidabo', '64%');
  $('.nombre').textContent = 'diademoto.com';
  $('.nombre').style.fontSize = '34px';
  $('.cabecera').style.padding = '30px 56px 0';
  $('.titular-portada').className = 'titular-portada';
  $('.titular-portada').textContent = '¿Llueve hoy?';
  $('.titular-portada').style.cssText = 'font-size: 124px; margin-top: 12px; white-space: nowrap';
  $('.cuando').textContent = 'En moto por Barcelona y alrededores';
  $('.cuando').style.cssText = 'font-size: 36px; max-width: none; margin-top: 14px';
  // Los dibujos, de los que ya usa la web: hoy el del sol y mañana el de lluvia
  const src = (parte) => [...document.images].find((i) => i.src.includes(parte))?.src;
  const sol = src('tiempo-dia');
  if (sol) $('[data-astro]').src = sol;
  for (const [dia, estado] of [['hoy', '¿Seco?'], ['manana', '¿Lluvia?']]) {
    const c = $(`.cartel-${dia}`);
    c.classList.remove('largo');
    c.hidden = false;
    c.querySelector('[data-cartel-dibujo]').hidden = true;
    c.querySelector('.cartel-placa').style.paddingInline = dia === 'hoy' ? '1.4em' : '0.73em';
    c.querySelector('.cartel-estado').textContent = estado;
    c.querySelector('.cartel-temperatura').textContent = '';
  }
  await Promise.all([...document.images].map((i) => i.decode().catch(() => {})));
});
await new Promise((r) => setTimeout(r, 500));
await p.screenshot({ path: '/app/public/og.png' });
await b.close();
