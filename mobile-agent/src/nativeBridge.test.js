import test from 'node:test';
import assert from 'node:assert/strict';
import { assertTestApi, trackingLimitations } from './nativeBridge.js';

test('une URL de production est refusée', () => {
  assert.throws(() => assertTestApi('https://app.phoenixsekur.com'), /production/);
  assert.doesNotThrow(() => assertTestApi('http://127.0.0.1:3015'));
});

test('le suivi après arrêt forcé n’est pas présenté comme garanti', () => {
  assert.match(trackingLimitations().forcedStop, /pas garanti/);
});
