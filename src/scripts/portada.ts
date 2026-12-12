// La portada índice en el navegador: rellena las respuestas, las casillas, la fecha y el trayecto,
// lleva las favoritas (★ y aviso con Deshacer), el modo noche («Ver hoy») y los estados de los
// datos (cargando, sin conexión, datos viejos, fuente caída). La lógica está en src/lib/portada.ts;
// lo que se ve antes de pintar lo decide public/favoritas.js.
import { nowInZone } from '../lib/commute';
import { offlineStatus } from '../lib/offline';
import { DEFAULT_ZONE } from '../lib/zones';
import { GRUPOS, abiertas, type Herramienta } from '../lib/herramientas';
import {
  conHora,
  esNoche,
  estadoHerramienta,
  fechaCorta,
  fechaLarga,
  manana,
  textoCasilla,
  textoTrayecto,
  TEXTO_ESTADO,
  zonasNecesarias,
  type Estado,
  type PorZona,
} from '../lib/portada';
import { iniciarFavoritas } from './favoritas';
import { cargarPrevision, contextoGuardado, esProbador } from './hoy';

const TZ = DEFAULT_ZONE.timezone;
const REFRESCO_MS = 15 * 60 * 1000;
const REINTENTO_MS = 60 * 1000;
const VIEJOS_MS = 60 * 60 * 1000;

export function iniciarPortada(): void {
  const html = document.documentElement;
  const $ = <T extends HTMLElement>(sel: string) => document.querySelector<T>(sel)!;
  const $$ = <T extends HTMLElement>(sel: string) => [...document.querySelectorAll<T>(sel)];

  const ahora = () => conHora(nowInZone(TZ), location.search);

  // ── Trayecto y zona ──
  const { trayecto, zonaLluvia } = contextoGuardado();
  $$('[data-zona-lluvia]').forEach((el) => (el.textContent = zonaLluvia.name));
  if (trayecto) $('[data-trayecto-texto]').textContent = textoTrayecto(trayecto);

  // ── Fecha y modo noche ──
  /** null: lo decide la hora; true/false: lo ha elegido con «Ver hoy» / «Ver mañana» */
  let elegido: boolean | null = null;
  const esManana = () => (elegido ?? esNoche(ahora(), trayecto));
  function pintarFecha() {
    const a = ahora();
    $('[data-fecha-corta]').textContent = fechaCorta(a);
    $('[data-fecha-larga]').textContent = fechaLarga(a);
    $$('[data-manana]').forEach((el) => (el.textContent = manana(a)));
    const noche = esNoche(a, trayecto);
    html.classList.toggle('noche', esManana());
    // «Ver hoy» de noche: franja para volver a mañana
    html.classList.toggle('ver-hoy', noche && !esManana());
  }
  $$('[data-ver]').forEach((b) =>
    b.addEventListener('click', () => {
      elegido = b.dataset.ver === 'manana';
      pintarFecha();
      pintar();
      // El foco, al botón de la otra franja (la de este se esconde)
      $<HTMLButtonElement>(`[data-ver="${elegido ? 'hoy' : 'manana'}"]`).focus();
    }),
  );

  // ── Datos ──
  let porZona: PorZona | null = null;
  let falla = false;
  let guardadaEl: number | null = null;
  let probador: boolean | null = null;
  let pedidoEl = 0;

  async function cargar() {
    pedidoEl = Date.now();
    try {
      ({ porZona, guardadaEl } = await cargarPrevision(zonasNecesarias(trayecto, zonaLluvia)));
      falla = false;
    } catch (err) {
      console.error(err);
      falla = true;
    }
    pintar();
  }

  async function comprobarProbador() {
    if (!abiertas().some((h) => h.estado === 'probadores')) return;
    probador = await esProbador();
    pintar();
  }

  const estadoDe = (h: Herramienta): Estado =>
    estadoHerramienta(h, { ahora: ahora(), porZona, falla, probador, trayecto, zonaLluvia, manana: esManana() });

  function pintar() {
    const estados = new Map(abiertas().map((h) => [h.id, estadoDe(h)]));
    for (const h of abiertas()) {
      const e = estados.get(h.id)!;
      for (const pieza of $$(`[data-fila="${h.id}"], [data-tarjeta="${h.id}"]`)) {
        const respuesta = pieza.querySelector<HTMLElement>('[data-respuesta]')!;
        const atencion = pieza.querySelector<HTMLElement>('[data-atencion]');
        pieza.classList.toggle('bloqueada', e.tipo === 'bloqueada');
        pieza.classList.toggle('sin-datos', e.tipo === 'sin-datos' || e.tipo === 'necesita-trayecto');
        if (atencion) atencion.hidden = !(e.tipo === 'ok' && e.respuesta.atencion);
        const enlace = pieza.querySelector<HTMLAnchorElement>('a')!;
        if (h.estado === 'probadores' && h.rutaPublica) enlace.href = e.tipo === 'bloqueada' ? h.rutaPublica : h.ruta!;
        if (e.tipo === 'necesita-trayecto') enlace.href = `/trayecto?volver=${encodeURIComponent(h.ruta!)}`;
        if (e.tipo === 'cargando') {
          if (!respuesta.querySelector('.hueco')) respuesta.innerHTML = '<span class="hueco" aria-hidden="true"></span>';
        } else {
          respuesta.textContent =
            e.tipo === 'ok' ? e.respuesta.texto : TEXTO_ESTADO[e.tipo];
        }
      }
    }
    // Casillas: lo que pide atención, por nombre; si nada, la respuesta de la primera herramienta
    for (const g of GRUPOS) {
      const casilla = document.querySelector<HTMLElement>(`[data-casilla="${g.num}"]`);
      const texto = casilla?.querySelector<HTMLElement>('[data-casilla-texto]');
      if (!casilla || !texto) continue;
      const delGrupo = abiertas(g.num);
      const conAtencion = delGrupo.filter((h) => {
        const e = estados.get(h.id)!;
        return e.tipo === 'ok' && e.respuesta.atencion;
      });
      const primera = estados.get(delGrupo[0].id)!;
      const cargando = delGrupo.every((h) => estados.get(h.id)!.tipo === 'cargando');
      casilla.querySelector('[data-testigo]')!.classList.toggle('encendido', conAtencion.length > 0);
      if (cargando) continue;
      const siNada = primera.tipo === 'ok' ? primera.respuesta.texto : 'Sin datos ahora';
      texto.textContent = textoCasilla(conAtencion.map((h) => h.nombre), siNada);
    }
    pintarDatos();
    const listo = [...estados.values()].every((e) => e.tipo !== 'cargando');
    $('[data-cargando]').textContent = listo ? '' : trayecto ? 'Cargando la previsión de tu trayecto…' : 'Cargando la previsión…';
  }

  // Sin conexión (o la red falla): lo guardado, con su hora. Con red pero copia de más de 1 h: «datos viejos»
  const franja = $('[data-franja-datos]');
  function pintarDatos() {
    const viejo = guardadaEl !== null && Date.now() - guardadaEl > VIEJOS_MS;
    const sinRed = guardadaEl !== null && !navigator.onLine;
    franja.hidden = !(sinRed || viejo);
    if (franja.hidden) return;
    const deCuando = offlineStatus(guardadaEl!, Date.now(), TZ).replace('Sin conexión · previsión ', '');
    franja.classList.toggle('bg-tinta', sinRed);
    franja.classList.toggle('text-fondo', sinRed);
    franja.classList.toggle('border-2', !sinRed);
    franja.classList.toggle('border-tinta', !sinRed);
    $('[data-actualizar]').hidden = sinRed;
    if (sinRed) {
      $('[data-franja-titulo]').textContent = 'Sin conexión';
      $('[data-franja-texto]').textContent = `Lo que ves es ${deCuando}. Se actualiza solo al volver la cobertura.`;
    } else {
      const min = Math.round((Date.now() - guardadaEl!) / 60000);
      const hace = min >= 60 ? `${Math.floor(min / 60)} h${min % 60 ? ` ${min % 60} min` : ''}` : `${min} min`;
      $('[data-franja-titulo]').textContent = `Datos ${deCuando}, hace ${hace}`;
      $('[data-franja-texto]').textContent = 'Open-Meteo no ha respondido desde entonces.';
    }
  }
  $('[data-actualizar]').addEventListener('click', cargar);
  addEventListener('online', cargar);

  // ── Favoritas ──
  iniciarFavoritas((lista) => html.classList.toggle('primera-visita', !trayecto && lista.length === 0));

  // ── Arranque y refresco ──
  pintarFecha();
  pintar();
  cargar();
  comprobarProbador();
  setInterval(() => {
    if (document.hidden) return;
    pintarFecha();
    if (Date.now() - pedidoEl >= (falla ? REINTENTO_MS : REFRESCO_MS)) cargar();
    else pintar();
  }, 60_000);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) return;
    pintarFecha();
    if (Date.now() - pedidoEl >= REFRESCO_MS) cargar();
    else pintar();
  });
}
