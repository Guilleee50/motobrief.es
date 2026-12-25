/** Pinta «La carretera ahora» en Ruta del finde y en cada quedada (0.50.0). La lógica, en lib/trafico.ts */
import { theClock } from '../lib/offline';
import { el } from '../lib/render';
import type { Ruta } from '../lib/rutas';
import { avisosDe, desdeCuando, fuenteDe, NOMBRE_FUENTE, type Aviso, type Fuente, type Trafico } from '../lib/trafico';

const WEB: Record<Fuente, string> = {
  dgt: 'https://etraffic.dgt.es/etrafficWEB/',
  sct: 'https://cit.transit.gencat.cat/cit/AppJava/views/incidents.xhtml',
};

function fila(a: Aviso, ahora: number): HTMLLIElement {
  const li = el('li', 'ru-aviso');
  li.dataset.nivel = a.nivel;
  li.append(el('p', 'ru-aviso-texto', [a.via, a.texto].filter(Boolean).join(': ')));
  const datos = [a.lugar, desdeCuando(a, ahora)].filter(Boolean).join(' · ');
  if (datos) li.append(el('p', 'ru-aviso-datos', datos));
  return li;
}
function lista(avisos: Aviso[], ahora: number) {
  const ul = el('ul', 'ru-avisos');
  ul.append(...avisos.map((a) => fila(a, ahora)));
  return ul;
}

/** `cargando`: aún no ha contestado; sin datos de ahora, lo dice y manda a la web oficial */
export function pintarCarretera(caja: HTMLElement, trafico: Trafico | null, ruta: Ruta, cargando: boolean, ahora = Date.now()) {
  const abiertas = caja.querySelector('details')?.open ?? false;
  const fuente = fuenteDe(ruta.zona);
  const quien = NOMBRE_FUENTE[fuente];
  const avisos = avisosDe(trafico, ruta, ahora);
  const enlace = el('a', 'int-enlace', `Míralo en la web de ${quien}`);
  enlace.href = WEB[fuente];
  enlace.rel = 'noopener';
  if (!avisos) {
    const p = el('p', 'int-gris', cargando ? 'Mirando la carretera…' : 'Ahora no tenemos datos de cortes ni obras. ');
    if (!cargando) p.append(enlace, '.');
    return void caja.replaceChildren(p);
  }
  const importantes = avisos.filter((a) => a.nivel !== 'obras');
  const obras = avisos.filter((a) => a.nivel === 'obras');
  const partes: HTMLElement[] = [];
  if (importantes.length) partes.push(lista(importantes, ahora));
  else partes.push(el('p', 'ru-aviso-texto', `Sin cortes ni nieve en los avisos de ${quien}.`));
  if (obras.length) {
    const d = el('details', 'ru-obras');
    d.open = abiertas;
    d.append(el('summary', '', `Obras en la ruta (${obras.length})`), lista(obras, ahora));
    partes.push(d);
  }
  const hora = new Intl.DateTimeFormat('es-ES', { timeZone: ruta.timezone, hour: '2-digit', minute: '2-digit' }).format(trafico!.fuentes[fuente]!).replace(/^0(\d)/, '$1');
  const nota = el('p', 'ru-aviso-datos', `Avisos de ${theClock(hora)}. Que no salga nada no garantiza que esté abierta. `);
  nota.append(enlace, '.');
  partes.push(nota);
  caja.replaceChildren(...partes);
}
