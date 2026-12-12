// Parte común de las herramientas (layouts/Herramienta.astro): la ★ de favorita y, con la misma
// lógica que la portada, la «Atención» de las vecinas del grupo y cuántas la piden. La respuesta
// de cada herramienta la pinta su página con ponerRespuesta().
import { nowInZone } from '../lib/commute';
import { DEFAULT_ZONE } from '../lib/zones';
import { abiertas, type NumGrupo } from '../lib/herramientas';
import { conHora, esNoche, estadoHerramienta, zonasNecesarias, type PorZona } from '../lib/portada';
import { iniciarFavoritas } from './favoritas';
import { cargarPrevision, contextoGuardado, esProbador } from './hoy';

const $ = <T extends HTMLElement>(sel: string) => document.querySelector<T>(sel)!;

/** «Atención» y «Previsión de las 7:45» de la tarjeta de respuesta */
export function ponerRespuesta(p: { atencion: boolean; hora: string }): void {
  $('[data-respuesta-atencion]').hidden = !p.atencion;
  $('[data-respuesta-hora]').textContent = p.hora;
  // Sin etiqueta ni hora (sin trayecto, error), la fila no ocupa sitio
  $('[data-respuesta-arriba]').hidden = !p.atencion && !p.hora;
}

export function iniciarHerramienta(): void {
  iniciarFavoritas();
  vecinas().catch((err) => console.error(err));
}

async function vecinas() {
  const raiz = $('[data-herramienta]');
  const grupo = Number(raiz.dataset.grupo) as NumGrupo;
  const delGrupo = abiertas(grupo);
  const { trayecto, zonaLluvia } = contextoGuardado();
  const necesitaProbador = delGrupo.some((h) => h.estado === 'probadores');
  let porZona: PorZona | null = null;
  const [probador] = await Promise.all([
    necesitaProbador ? esProbador() : Promise.resolve(false),
    cargarPrevision(zonasNecesarias(trayecto, zonaLluvia)).then(
      (r) => (porZona = r.porZona),
      () => null, // sin datos: las vecinas se quedan sin etiqueta
    ),
  ]);
  const ahora = conHora(nowInZone(DEFAULT_ZONE.timezone), location.search);
  const manana = esNoche(ahora, trayecto);
  let cuantas = 0;
  for (const h of delGrupo) {
    const e = estadoHerramienta(h, { ahora, porZona, falla: !porZona, probador, trayecto, zonaLluvia, manana });
    const atencion = e.tipo === 'ok' && e.respuesta.atencion;
    if (atencion) cuantas++;
    const enlace = document.querySelector<HTMLAnchorElement>(`[data-vecina="${h.id}"]`);
    if (!enlace) continue;
    enlace.querySelector<HTMLElement>('[data-atencion]')!.hidden = !atencion;
    if (e.tipo === 'bloqueada' && enlace.dataset.rutaPublica) enlace.href = enlace.dataset.rutaPublica;
  }
  $('[data-grupo-cuenta]').textContent = cuantas ? `· ${cuantas} con atención` : '';
  raiz.querySelector('[data-testigo]')!.classList.toggle('encendido', cuantas > 0);
}
