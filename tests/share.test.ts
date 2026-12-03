import { test } from 'node:test';
import assert from 'node:assert/strict';
import { shareText } from '../src/lib/share.ts';
import { installHint, installSnoozed, INSTALL_SNOOZE_MS } from '../src/lib/install.ts';

test('compartir: pregunta, hora y la respuesta de la pantalla', () => {
  const v = { headline: 'Seco hasta las 18 h', detail: 'Lluvia de 18 a 21 h. Lleva el traje de agua.' };
  assert.equal(
    shareText(v, 'Barcelona', '08:15'),
    '¿Llueve para ir en moto en Barcelona? A las 08:15: Seco hasta las 18 h. Lluvia de 18 a 21 h. Lleva el traje de agua.',
  );
});

const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1';
const MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15';
const ANDROID = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36';

test('instalar: instrucciones en iPhone y iPad, no en Mac, Android ni si ya está instalada', () => {
  assert.equal(installHint({ userAgent: IPHONE, maxTouchPoints: 5, standalone: false }), 'ios');
  assert.equal(installHint({ userAgent: MAC, maxTouchPoints: 5, standalone: false }), 'ios', 'iPad (se presenta como Mac)');
  assert.equal(installHint({ userAgent: MAC, maxTouchPoints: 0, standalone: false }), null);
  assert.equal(installHint({ userAgent: ANDROID, maxTouchPoints: 5, standalone: false }), null, 'Android: lo dice el navegador');
  assert.equal(installHint({ userAgent: IPHONE, maxTouchPoints: 5, standalone: true }), null);
});

test('instalar: «Ahora no» lo esconde 30 días', () => {
  const now = Date.parse('2026-12-03T10:00:00Z');
  assert.equal(installSnoozed(null, now), false);
  assert.equal(installSnoozed(String(now - 1000), now), true);
  assert.equal(installSnoozed(String(now - INSTALL_SNOOZE_MS - 1), now), false);
  assert.equal(installSnoozed('basura', now), false);
});
