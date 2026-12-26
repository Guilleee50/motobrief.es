// El buscador de ciudad (src/components/Buscador.astro): resultados mientras se escribe, Intro para la
// primera y «Usar mi ubicación». La ubicación se compara aquí con la lista de ciudades: no sale del navegador.
import { buscarZonas, detalle, LEJOS_KM, masCercana, sugerencias } from '../lib/buscador';
import type { Zone } from '../lib/zones';

export interface Sugeridas {
  titulo: string;
  zonas: Zone[];
}
/** «Mi trayecto», arriba del todo */
export interface OpcionTrayecto {
  /** «Badalona → Barcelona · 8:00 y 18:30» */
  texto: string;
  activo: boolean;
  elegir: () => void;
}
export interface Buscador {
  /** Vacío y con las sugerencias de la zona de ahora (null: aún no ha elegido) o las que se le den */
  preparar(actual: Zone | null, propias?: Sugeridas, trayecto?: OpcionTrayecto): void;
  enfocar(): void;
}

export function iniciarBuscador(raiz: HTMLElement, elegir: (z: Zone) => void): Buscador {
  const $ = <T extends HTMLElement>(sel: string) => raiz.querySelector<T>(sel)!;
  const campo = $<HTMLInputElement>('input');
  const ubicacion = $<HTMLButtonElement>('[data-bz-ubicacion]');
  const estado = $('[data-bz-estado]');
  const titulo = $('[data-bz-titulo]');
  const lista = $('[data-bz-lista]');
  let actual: Zone | null = null;
  let propias: Sugeridas | undefined;
  let trayecto: OpcionTrayecto | undefined;
  const conTrayecto = $<HTMLButtonElement>('[data-bz-trayecto]');
  conTrayecto.addEventListener('click', () => trayecto?.elegir());

  function filas(zonas: Zone[]) {
    lista.replaceChildren(
      ...zonas.map((z) => {
        const li = document.createElement('li');
        const b = document.createElement('button');
        b.type = 'button';
        b.dataset.zonaId = z.id;
        if (z.id === actual?.id && !trayecto?.activo) b.setAttribute('aria-current', 'true');
        const nombre = document.createElement('span');
        nombre.textContent = z.name;
        b.append(nombre);
        if (detalle(z)) {
          const p = document.createElement('span');
          p.className = 'bz-provincia';
          p.textContent = detalle(z);
          b.append(p);
        }
        b.addEventListener('click', () => elegir(z));
        li.append(b);
        return li;
      }),
    );
  }

  function pintar() {
    const texto = campo.value.trim();
    const zonas = texto ? buscarZonas(texto) : (propias?.zonas ?? sugerencias(actual));
    titulo.textContent = texto ? '' : propias ? propias.titulo : actual ? `Cerca de ${actual.name}` : 'Las más grandes';
    estado.textContent = texto && !zonas.length ? `No está «${texto}». Prueba con la ciudad grande que tengas más cerca o con tu provincia.` : '';
    filas(zonas);
  }

  campo.addEventListener('input', pintar);
  campo.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    const [primera] = buscarZonas(campo.value);
    if (primera) elegir(primera);
  });

  if (!('geolocation' in navigator)) ubicacion.hidden = true;
  ubicacion.addEventListener('click', () => {
    ubicacion.disabled = true;
    estado.textContent = 'Buscando dónde estás…';
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        ubicacion.disabled = false;
        const { zone, km } = masCercana({ lat: coords.latitude, lon: coords.longitude });
        if (km <= LEJOS_KM) {
          estado.textContent = '';
          elegir(zone);
          return;
        }
        campo.value = '';
        titulo.textContent = '';
        estado.textContent = `La ciudad más cercana que tenemos está a ${Math.round(km)} km:`;
        filas([zone]);
      },
      (err) => {
        ubicacion.disabled = false;
        estado.textContent =
          err.code === err.PERMISSION_DENIED
            ? 'El navegador no nos deja ver tu ubicación. Escribe tu ciudad.'
            : 'No hemos podido saber dónde estás. Escribe tu ciudad.';
      },
      { enableHighAccuracy: false, timeout: 10_000, maximumAge: 10 * 60_000 },
    );
  });

  return {
    preparar(z, p, t) {
      actual = z;
      propias = p;
      trayecto = t;
      conTrayecto.hidden = !t;
      $('[data-bz-trayecto-texto]').textContent = t?.texto ?? '';
      if (t?.activo) conTrayecto.setAttribute('aria-current', 'true');
      else conTrayecto.removeAttribute('aria-current');
      campo.value = '';
      pintar();
    },
    enfocar: () => campo.focus(),
  };
}
