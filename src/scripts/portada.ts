// La portada en el navegador: pide la previsión de tu zona (y la de tu trayecto) y pinta el titular,
// el paisaje, los carteles y las filas; lleva el selector de zona y los estados de los datos
// (cargando, sin conexión, datos viejos, fuente caída). La lógica está en src/lib/escena.ts y
// src/lib/portada.ts; los colores de antes de pintar, en public/portada.js.
import { nowInZone } from '../lib/commute';
import { DEFAULT_ZONE, horarioDe, zoneById, type Zone } from '../lib/zones';
import { disfraz, escena, momento, type Cartel, type Escena } from '../lib/escena';
import { fechaDeHoy } from '../lib/navidad';
import { offlineStatus } from '../lib/offline';
import { conHora, fechaPortada, filasPortada, partirMedidas, textoTrayecto, zonasNecesarias, type PorZona } from '../lib/portada';
import { sol } from '../lib/sol';
import { elegirCiudad, elegirTrayecto } from '../lib/manda';
import { paisajeDe } from '../lib/zone-choice';
import { MI_TRAYECTO } from './ciudad-cabecera';
import { POLLITO, TIEMPO } from './dibujos';
import { iniciarBuscador } from './buscador';
import { iniciarHoja } from './hoja';
import { proxima, titulo, hora } from '../lib/quedadas';
import { mias } from '../lib/quedadas-web';

/** Tu próxima quedada para su fila: «Montseny, sábado 27 a las 9:30» */
function textoQuedada(ahora: string): string | null {
  const m = proxima(mias(), ahora);
  return m ? `${titulo(m.q, ahora.slice(0, 10))} a las ${hora(m.q.salida)}` : null;
}
import { cargarPrevision, contextoGuardado, sensibilidadGuardada } from './hoy';
import { claveTrayecto, nombreViaje, pedirProvincia, traficoTrayecto, type TraficoProvincia } from '../lib/trafico';
import { leerRonda, RONDA_KEY, sinRonda, titularConRonda, traficoRonda } from '../lib/ronda';

const REFRESCO_MS = 15 * 60 * 1000;
const REINTENTO_MS = 60 * 1000;
const TRAFICO_MS = 5 * 60 * 1000;
const VIEJOS_MS = 60 * 60 * 1000;
/** En iPad y PC, el pollito asoma una vez, un momento después de cargar */
const POLLITO_MS = 700;

/** Filas que están siempre: mientras carga, con su hueco (las demás, según el día) */
const SIEMPRE = ['lluvia', 'ida-y-vuelta', 'trafico', 'ropa', 'gasolina', 'ruta', 'quedadas'];

export function iniciarPortada(): void {
  const html = document.documentElement;
  const $ = <T extends HTMLElement>(sel: string, en: ParentNode = document) => en.querySelector<T>(sel)!;
  const $$ = <T extends HTMLElement>(sel: string) => [...document.querySelectorAll<T>(sel)];

  const { guardado, zonaLluvia, elegida, ...contexto } = contextoGuardado();
  /** El guardado, si es lo que manda (src/lib/manda.ts) */
  let trayecto = contexto.trayecto;
  let zona = zonaLluvia;
  /** Aún no ha elegido ciudad: sale Barcelona y se le ofrece elegir */
  let sinElegir = !elegida;
  const frio = sensibilidadGuardada();
  const ahora = () => conHora(nowInZone(zona.timezone), location.search);

  /** Tu trayecto, con la hora de donde sale; las rutas y las quedadas, con la de la Península */
  const ahoraTrayecto = () => conHora(nowInZone(horarioDe(guardado?.salida ?? zona.id)), location.search);
  const ahoraQuedadas = () => conHora(nowInZone(DEFAULT_ZONE.timezone), location.search);

  // ── Datos ──
  let porZona: PorZona | null = null;
  let falla = false;
  /** La hora de la copia guardada (service worker); null si ha llegado ahora del servidor */
  let guardadaEl: number | null = null;
  /** Cuándo llegó lo que se ve, sea copia o no: hace falta si la red se va con la página abierta */
  let llegoEl = 0;
  let pedidoEl = 0;
  /** Para no pintar una respuesta que llega tarde, de la zona de antes */
  let turno = 0;

  async function cargar() {
    const mio = ++turno;
    pedidoEl = Date.now();
    try {
      const r = await cargarPrevision([...new Set([zona.id, ...zonasNecesarias(guardado, zona)])]);
      if (mio !== turno) return;
      ({ porZona, guardadaEl } = r);
      llegoEl = guardadaEl ?? Date.now();
      falla = false;
    } catch (err) {
      if (mio !== turno) return;
      console.error(err);
      falla = true;
    }
    pintar();
  }

  // Con trayecto, su tráfico: aparte, para que la previsión no lo espere
  let trafico: TraficoProvincia | null = null;
  let traficoPedidoEl = 0;
  const puntas = guardado && [zoneById(guardado.salida)!, zoneById(guardado.llegada)!];
  async function cargarTrafico() {
    if (!puntas || !trayecto) return;
    traficoPedidoEl = Date.now();
    try {
      trafico = await pedirProvincia(claveTrayecto(puntas[0], puntas[1]).prov);
      if (porZona || falla) pintar();
    } catch (err) {
      console.error(err); // sin él, la fila hace la pregunta
    }
  }
  function textoTrafico(): string | null {
    if (!trayecto || !puntas) return null;
    const ya = Date.now();
    const t = traficoTrayecto(trafico, puntas[0], puntas[1], ya);
    let marcada = null;
    try {
      marcada = leerRonda(localStorage.getItem(RONDA_KEY), trayecto);
    } catch {
      // bloqueado
    }
    const deRonda = traficoRonda(trafico, marcada, trayecto, ya, ahoraTrayecto().slice(11, 16));
    const r = titularConRonda(sinRonda(t, deRonda), deRonda, ya);
    // «Atasco en la Ronda, a la vuelta»: es el estado de ahora, y a la portada le falta el detalle
    return r && (r.viaje ? `${r.texto}, ${nombreViaje(r.viaje).toLowerCase()}` : r.texto);
  }

  const ajustarHoja = iniciarHoja();

  // ── Pintar ──
  function hueco(el: HTMLElement) {
    if (el.querySelector('.hueco')) return;
    const s = document.createElement('span');
    s.className = 'hueco';
    s.setAttribute('aria-hidden', 'true');
    el.replaceChildren(s);
  }
  /** Solo si cambia: así el lector de pantalla no repite lo mismo cada minuto */
  function poner(el: HTMLElement, texto: string) {
    if (el.textContent !== texto || el.querySelector('.hueco')) el.textContent = texto;
  }
  /** Como poner(), con cada número y su unidad en un <span>: en el móvil no se separan (portada.css) */
  function ponerFila(el: HTMLElement, texto: string) {
    if (el.textContent === texto && !el.querySelector('.hueco')) return;
    el.replaceChildren(
      ...partirMedidas(texto).map(({ texto: t, medida }) => {
        if (!medida) return t;
        const s = document.createElement('span');
        s.className = 'medida';
        s.textContent = t;
        return s;
      }),
    );
  }
  function ponerDibujo(img: HTMLImageElement, src: string) {
    if (img.getAttribute('src') !== src) img.src = src;
    img.hidden = false;
  }

  function pintarCartel(dia: 'hoy' | 'manana', c: Cartel | null, cargando: boolean) {
    const el = $(`[data-cartel="${dia}"]`);
    el.hidden = !c && !cargando;
    const img = $<HTMLImageElement>('[data-cartel-dibujo]', el);
    const estado = $('[data-cartel-estado]', el);
    const temperatura = $('[data-cartel-temperatura]', el);
    el.classList.toggle('largo', !!c && c.estado.includes(' '));
    if (!c) {
      img.hidden = true;
      hueco(estado);
      temperatura.hidden = true;
      return;
    }
    ponerDibujo(img, TIEMPO[c.dibujo]);
    poner(estado, c.estado);
    temperatura.hidden = !c.temperatura;
    poner($('[data-cartel-grados]', temperatura), c.temperatura ?? '');
  }

  function pintar() {
    const a = ahora();
    const horas = porZona?.get(zona.id);
    let e: Escena | null = null;
    try {
      if (horas) e = escena(horas, zona, a);
    } catch {
      // La copia guardada ya no llega a la hora actual: como si no hubiera
    }
    const cargando = !e && !porZona && !falla;

    html.dataset.escena = e?.paleta ?? momento(a.slice(11, 16), sol(a.slice(0, 10), zona));
    $<HTMLMetaElement>('meta[name="theme-color"]').content = getComputedStyle(html).getPropertyValue('--cielo-arriba').trim();

    const sinRed = !navigator.onLine;
    const titular = $('[data-titular]');
    const cuando = $('[data-cuando]');
    const t = e?.titular ?? (sinRed ? 'Sin conexión' : 'Sin datos');
    const c = e?.cuando ?? (sinRed ? 'ni previsión guardada' : 'por ahora');
    if (cargando) {
      hueco(titular);
      hueco(cuando);
    } else {
      poner(titular, t);
      poner(cuando, c);
    }
    titular.classList.toggle('largo', !cargando && t.includes(' '));
    poner($('[data-estado]'), cargando ? 'Cargando la previsión…' : `${zona.name}: ${t}, ${c}`);

    const astro = $<HTMLImageElement>('[data-astro]');
    if (e) ponerDibujo(astro, TIEMPO[e.dibujo]);
    else astro.hidden = true;
    pintarCartel('hoy', e?.hoy ?? null, cargando);
    pintarCartel('manana', e?.manana ?? null, cargando);

    const filas = cargando ? [] : filasPortada({ ahora: a, ahoraTrayecto: ahoraTrayecto(), porZona, zona, trayecto, guardado, frio, quedada: textoQuedada(ahoraQuedadas()), trafico: textoTrafico() });
    for (const el of $$('[data-fila]')) {
      const f = filas.find((x) => x.id === el.dataset.fila);
      el.hidden = !f && !(cargando && SIEMPRE.includes(el.dataset.fila!));
      if (!f) {
        hueco($('[data-fila-texto]', el));
        continue;
      }
      ponerFila($('[data-fila-texto]', el), f.texto);
      poner($('[data-fila-detalle]', el), f.detalle);
      $<HTMLAnchorElement>('a', el).href = f.ruta;
    }
    pintarDatos(a, !!e, cargando);
    ajustarHoja();
  }

  /** De cuándo es lo que se ve: arriba, en lugar de la fecha (siempre a la vista), y en el panel con más detalle */
  function pintarDatos(a: string, hay: boolean, cargando: boolean) {
    const sinRed = !navigator.onLine;
    const vieja = hay && (sinRed || Date.now() - llegoEl > VIEJOS_MS);
    const deCuando = vieja ? offlineStatus(llegoEl, Date.now(), zona.timezone).replace('Sin conexión · previsión ', '').replace(/(las? )0(\d)/, '$1$2') : '';
    // Con «Mi trayecto» en el botón, de qué ciudad es el tiempo
    let arriba = trayecto ? `${zona.name} · ${fechaPortada(a)}` : fechaPortada(a);
    let titulo = '';
    let texto = '';
    if (vieja) {
      arriba = `${sinRed ? 'Sin conexión · ' : 'Datos '}${deCuando}`;
      titulo = sinRed ? 'Sin conexión.' : `Datos ${deCuando}.`;
      texto = sinRed ? `Lo que ves es ${deCuando}. Se actualiza solo al volver la cobertura.` : 'Open-Meteo no ha respondido desde entonces.';
    } else if (!hay && !cargando) {
      titulo = sinRed ? 'Sin conexión.' : 'No ha llegado la previsión.';
      texto = sinRed ? 'Se carga sola al volver la cobertura.' : 'Lo volvemos a probar en un minuto.';
    }
    poner($('[data-fecha]'), arriba);
    $('[data-aviso-datos]').hidden = !titulo;
    poner($('[data-aviso-titulo]'), titulo);
    poner($('[data-aviso-texto]'), texto);
    $('[data-actualizar]').hidden = sinRed;
  }
  $('[data-actualizar]').addEventListener('click', cargar);

  // ── Selector de zona ──
  const dialogo = $<HTMLDialogElement>('[data-zonas]');
  const buscador = iniciarBuscador($('[data-buscador]', dialogo), elegir);
  function pintarZona() {
    poner($('[data-zona-nombre]'), trayecto ? MI_TRAYECTO : zona.name);
    html.dataset.paisaje = paisajeDe(zona);
    $('[data-elige]').hidden = !sinElegir;
  }
  if (guardado) $('[data-trayecto]').textContent = 'Cambia tu salida, tu llegada o tus horas';
  function abrir() {
    buscador.preparar(sinElegir ? null : zona, undefined, guardado ? { texto: textoTrayecto(guardado), activo: trayecto !== null, elegir: volverAlTrayecto } : undefined);
    dialogo.showModal();
    // Con el dedo, sin foco en el campo: el teclado taparía «Usar mi ubicación» y las sugerencias.
    // Al título y no a «Cerrar»: Safari marcaría el botón como si se usara el teclado
    if (matchMedia('(pointer: fine)').matches) buscador.enfocar();
    else $('#zonas-titulo').focus();
  }
  $('[data-zona]').addEventListener('click', abrir);
  $('[data-elige-boton]').addEventListener('click', abrir);
  $('[data-zonas-cerrar]').addEventListener('click', () => dialogo.close());
  // Tocar fuera (el fondo es el propio <dialog>)
  dialogo.addEventListener('click', (ev) => {
    const r = dialogo.getBoundingClientRect();
    const dentro = ev.clientX >= r.left && ev.clientX <= r.right && ev.clientY >= r.top && ev.clientY <= r.bottom;
    if (ev.target === dialogo && !dentro) dialogo.close();
  });
  const get = (k: string) => localStorage.getItem(k);
  const set = (k: string, v: string) => localStorage.setItem(k, v);
  function elegir(nueva: Zone) {
    cambiar(nueva, null, () => elegirCiudad(get, set, nueva));
  }
  function volverAlTrayecto() {
    cambiar(zoneById(guardado!.salida)!, guardado, () => elegirTrayecto(get, set, guardado!));
    cargarTrafico();
  }
  /** Lo elegido vale en toda la web */
  function cambiar(nueva: Zone, suTrayecto: typeof trayecto, guardar: () => void) {
    dialogo.close();
    try {
      guardar();
    } catch {
      // bloqueado: vale para esta visita
    }
    sinElegir = false;
    trayecto = suTrayecto;
    const misma = nueva.id === zona.id;
    zona = nueva;
    pintarZona();
    if (misma) return pintar();
    // Nunca el titular de la zona de antes con el nombre de la nueva
    if (!porZona?.has(zona.id)) {
      porZona = null;
      guardadaEl = null;
      falla = false;
    }
    pintar();
    cargar();
  }

  // ── Pollito ── (?fecha=AAAA-MM-DD para probar otro disfraz)
  const pollito = POLLITO[disfraz(fechaDeHoy(location.search))];
  const imagenes = $$<HTMLImageElement>('[data-pollito]');
  for (const img of imagenes) {
    img.src = img.dataset.pollito === 'alas' ? pollito.alas : pollito.cuerpo;
    img.hidden = false;
  }
  Promise.allSettled(imagenes.map((img) => img.decode())).then(() =>
    setTimeout(() => html.classList.add('con-pollito'), POLLITO_MS),
  );

  // ── Arranque y refresco ──
  pintarZona();
  pintar();
  cargar();
  cargarTrafico();
  const repasar = () => {
    if (document.hidden) return;
    const espera = falla || guardadaEl !== null || !porZona?.has(zona.id) ? REINTENTO_MS : REFRESCO_MS;
    if (Date.now() - traficoPedidoEl >= TRAFICO_MS) cargarTrafico();
    if (Date.now() - pedidoEl >= espera) cargar();
    else pintar();
  };
  setInterval(repasar, 60_000);
  document.addEventListener('visibilitychange', repasar);
  addEventListener('online', cargar);
  addEventListener('offline', pintar);
}
