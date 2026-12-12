// La portada índice en el navegador: rellena las respuestas, las casillas, la fecha y el trayecto,
// lleva las favoritas (★ y aviso con Deshacer), el modo noche («Ver hoy») y los estados de los
// datos (cargando, sin conexión, datos viejos, fuente caída). La lógica está en src/lib/portada.ts;
// lo que se ve antes de pintar lo decide public/favoritas.js.
import { fetchForecast } from '../lib/api';
import { assess } from '../lib/rules';
import { nowInZone } from '../lib/commute';
import { offlineStatus } from '../lib/offline';
import { DEFAULT_ZONE, zoneById } from '../lib/zones';
import { ZONE_KEY } from '../lib/zone-choice';
import { leerTrayecto, guardarTrayecto, type Trayecto } from '../lib/trayecto';
import { GRUPOS, abiertas, herramienta, type Herramienta } from '../lib/herramientas';
import {
  conHora,
  esNoche,
  fechaCorta,
  fechaLarga,
  manana,
  respuestaIdaVuelta,
  respuestaLluvia,
  textoCasilla,
  type PorZona,
  type Respuesta,
} from '../lib/portada';

export const FAVORITAS_KEY = 'dm-favoritas';
const TZ = DEFAULT_ZONE.timezone;
const REFRESCO_MS = 15 * 60 * 1000;
const REINTENTO_MS = 60 * 1000;
const VIEJOS_MS = 60 * 60 * 1000;
const AVISO_MS = 5000;

const BLOQUEADA = 'Solo para probadores por ahora · para todos en la 1.0';
const SIN_DATOS = 'Open-Meteo no responde. Lo volvemos a probar en un minuto.';
const NECESITA_TRAYECTO = 'Necesita tu trayecto';

type Estado =
  | { tipo: 'ok'; respuesta: Respuesta }
  | { tipo: 'cargando' }
  | { tipo: 'sin-datos' }
  | { tipo: 'bloqueada' }
  | { tipo: 'necesita-trayecto' };

const reloj = (hhmm: string) => hhmm.replace(/^0(\d)/, '$1');

export function iniciarPortada(): void {
  const ls = (() => {
    try {
      return localStorage;
    } catch {
      return null;
    }
  })();
  const get = (k: string) => ls?.getItem(k) ?? null;
  const set = (k: string, v: string) => ls?.setItem(k, v);
  const html = document.documentElement;
  const $ = <T extends HTMLElement>(sel: string) => document.querySelector<T>(sel)!;
  const $$ = <T extends HTMLElement>(sel: string) => [...document.querySelectorAll<T>(sel)];

  const ahora = () => conHora(nowInZone(TZ), location.search);

  // ── Trayecto y zona ──
  const leido = leerTrayecto(get);
  if (leido.trayecto && leido.migrado && ls) guardarTrayecto(set, leido.trayecto);
  const trayecto: Trayecto | null = leido.trayecto;
  const zonaLluvia = zoneById(get(ZONE_KEY)) ?? DEFAULT_ZONE;
  const nombre = (id: string) => zoneById(id)?.name ?? id;
  $$('[data-zona-lluvia]').forEach((el) => (el.textContent = zonaLluvia.name));
  if (trayecto) {
    const ruta = trayecto.salida === trayecto.llegada ? nombre(trayecto.salida) : `${nombre(trayecto.salida)} → ${nombre(trayecto.llegada)}`;
    $('[data-trayecto-texto]').textContent = `${ruta} · ${reloj(trayecto.ida)} y ${reloj(trayecto.vuelta)}`;
  }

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

  const zonasQueHacen = () => [...new Set(trayecto ? [trayecto.salida, trayecto.llegada] : [zonaLluvia.id])];

  async function cargar() {
    pedidoEl = Date.now();
    try {
      const resultados = await Promise.all(
        zonasQueHacen().map(async (id) => {
          const z = zoneById(id)!;
          const { forecast, savedAt } = await fetchForecast(z);
          return { id, horas: assess(forecast.hours, z.gusts), savedAt };
        }),
      );
      porZona = new Map(resultados.map((r) => [r.id, r.horas]));
      const guardadas = resultados.map((r) => r.savedAt).filter((s): s is number => s !== null);
      guardadaEl = guardadas.length ? Math.min(...guardadas) : null;
      falla = false;
    } catch (err) {
      console.error(err);
      falla = true;
    }
    pintar();
  }

  async function comprobarProbador() {
    if (!abiertas().some((h) => h.estado === 'probadores')) return;
    try {
      const res = await fetch('/api/beta/yo', { cache: 'no-store' });
      probador = res.ok;
    } catch {
      probador = false;
    }
    pintar();
  }

  function estadoDe(h: Herramienta): Estado {
    if (h.estado === 'probadores') {
      if (probador === null) return { tipo: 'cargando' };
      if (!probador) return { tipo: 'bloqueada' };
      if (!trayecto) return { tipo: 'necesita-trayecto' };
    }
    if (falla && !porZona) return { tipo: 'sin-datos' };
    if (!porZona) return { tipo: 'cargando' };
    try {
      const comun = { ahora: ahora(), porZona, manana: esManana() };
      if (h.id === 'lluvia') return { tipo: 'ok', respuesta: respuestaLluvia({ ...comun, zonaLluvia, trayecto }) };
      if (h.id === 'ida-y-vuelta' && trayecto) return { tipo: 'ok', respuesta: respuestaIdaVuelta({ ...comun, trayecto }) };
    } catch (err) {
      // La previsión no llega a la hora actual (vieja de más) u otra rareza: como si no hubiera
      console.error(err);
      return { tipo: 'sin-datos' };
    }
    return { tipo: 'cargando' };
  }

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
            e.tipo === 'ok' ? e.respuesta.texto : e.tipo === 'bloqueada' ? BLOQUEADA : e.tipo === 'necesita-trayecto' ? NECESITA_TRAYECTO : SIN_DATOS;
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
  function favoritas(): string[] {
    try {
      const v = JSON.parse(get(FAVORITAS_KEY) ?? '[]');
      return Array.isArray(v) ? v.filter((id) => typeof id === 'string' && herramienta(id)) : [];
    } catch {
      return [];
    }
  }
  function aplicarFavoritas(lista: string[]) {
    for (const h of abiertas()) html.classList.toggle(`fav-${h.id}`, lista.includes(h.id));
    html.classList.toggle('con-favoritas', lista.length > 0);
    html.classList.toggle('primera-visita', !trayecto && lista.length === 0);
    $$<HTMLButtonElement>('[data-favorita]').forEach((b) => b.setAttribute('aria-pressed', String(lista.includes(b.dataset.favorita!))));
  }
  function cambiarFavorita(id: string, poner: boolean) {
    const lista = favoritas().filter((x) => x !== id);
    if (poner) lista.push(id);
    // En el orden del registro: el de la portada
    const ordenada = abiertas().map((h) => h.id).filter((x) => lista.includes(x));
    set(FAVORITAS_KEY, JSON.stringify(ordenada));
    aplicarFavoritas(ordenada);
  }
  aplicarFavoritas(favoritas());

  const aviso = $('[data-aviso]');
  const avisoTexto = $('[data-aviso-texto]');
  const deshacer = $<HTMLButtonElement>('[data-aviso-deshacer]');
  let avisoTimer = 0;
  let quitada: string | null = null;
  function avisar(texto: string, conDeshacer: boolean) {
    clearTimeout(avisoTimer);
    avisoTexto.textContent = texto;
    deshacer.hidden = !conDeshacer;
    aviso.classList.add('visible');
    avisoTimer = window.setTimeout(() => {
      aviso.classList.remove('visible');
      avisoTexto.textContent = '';
      deshacer.hidden = true;
    }, AVISO_MS);
  }
  /** La ★ visible de esa herramienta en su grupo (la pulsada puede haberse escondido) */
  function estrellaVisible(id: string): HTMLButtonElement | undefined {
    return $$<HTMLButtonElement>(`[data-fila="${id}"] [data-favorita], [data-fila-favorita="${id}"] [data-favorita]`).find(
      (b) => b.offsetParent !== null,
    );
  }
  document.addEventListener('click', (e) => {
    const boton = (e.target as Element).closest<HTMLButtonElement>('[data-favorita]');
    if (!boton) return;
    const id = boton.dataset.favorita!;
    const poner = boton.getAttribute('aria-pressed') !== 'true';
    cambiarFavorita(id, poner);
    quitada = poner ? null : id;
    avisar(poner ? 'Añadida a tus favoritas' : 'Quitada de tus favoritas', !poner);
    if (boton.offsetParent === null) estrellaVisible(id)?.focus();
  });
  deshacer.addEventListener('click', () => {
    if (!quitada) return;
    const id = quitada;
    quitada = null;
    cambiarFavorita(id, true);
    avisar('Añadida a tus favoritas', false);
    estrellaVisible(id)?.focus();
  });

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
