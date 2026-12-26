// Genera src/data/minutos-trayectos.json: cuántos minutos hay por carretera, sin tráfico, entre cada par de ciudades que
// admite Tu trayecto (0.52.0), para proponer «Lo que tardas». Del OSRM propio (motobrief-carretera); los que van por mar
// no salen. Repetirlo al cambiar una ciudad:
//
//   docker run --rm --network motobrief_carretera -v "$PWD":/app:ro -w /app node:24-alpine \
//     node tools/generar-minutos.ts > /tmp/minutos.json && cp /tmp/minutos.json src/data/minutos-trayectos.json
import { cabeTrayecto } from '../src/lib/commute.ts';
import { ZONES } from '../src/lib/zones.ts';

const OSRM = process.env.OSRM ?? 'http://motobrief-carretera:5000';
const out: Record<string, number> = {};
for (const [i, a] of ZONES.entries()) {
  for (const b of ZONES.slice(i + 1)) {
    if (!cabeTrayecto(a.id, b.id)) continue;
    const res = await fetch(`${OSRM}/route/v1/driving/${a.lon},${a.lat};${b.lon},${b.lat}?overview=false&steps=true`);
    const ruta = ((await res.json()) as { routes?: { duration: number; legs: { steps: { mode: string }[] }[] }[] }).routes?.[0];
    if (!ruta) throw new Error(`Sin ruta de ${a.id} a ${b.id}`);
    if (ruta.legs.some((l) => l.steps.some((s) => s.mode === 'ferry'))) continue;
    out[`${a.id}_${b.id}`] = Math.round(ruta.duration / 60);
  }
}
console.log(JSON.stringify(out));
