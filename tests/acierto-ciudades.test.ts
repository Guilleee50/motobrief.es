import { test } from 'node:test';
import assert from 'node:assert/strict';
import datos from '../src/data/acierto-ciudades.json' with { type: 'json' };
import { STATIONS } from '../api/acierto.ts';
import { fraseAcierto, medidaDe, POCOS_DIAS } from '../src/lib/acierto.ts';
import { ZONES, zoneById } from '../src/lib/zones.ts';

const medidas = Object.entries(datos.ciudades);

test('acierto por ciudad: cada una existe, está a 10 km o menos de su estación y las cuentas cuadran', () => {
  assert.ok(medidas.length > 100);
  for (const [id, m] of medidas) {
    assert.ok(zoneById(id), id);
    assert.ok(m.fuente === 'AEMET' || (m.fuente === 'Meteocat' && id in STATIONS), id);
    assert.ok(m.km === null ? m.fuente === 'Meteocat' : m.km <= 10, id);
    assert.ok(m.dias >= 300 && m.dias <= 365, id);
    assert.ok(m.avisados <= m.lluvia && m.lluvia <= m.dias && m.enSeco <= m.avisosLluvia, id);
  }
});

test('acierto por ciudad: la frase dice lo medido, si hay pocos días y si no se ha medido', () => {
  for (const z of ZONES) {
    const m = medidaDe(z.id);
    const frase = fraseAcierto(z.id);
    if (!m) assert.match(frase, /aún no hemos medido/, z.id);
    else if (m.lluvia < POCOS_DIAS) assert.match(frase, /pocos para saber/, z.id);
    else assert.ok(frase.startsWith(`En un año avisó en ${m.avisados} de los ${m.lluvia} días con lluvia.`), z.id);
  }
  assert.match(fraseAcierto('barcelona'), /^En un año avisó en \d+ de los \d+ días con lluvia\.$/);
  assert.match(fraseAcierto('marte'), /aún no hemos medido/);
});
