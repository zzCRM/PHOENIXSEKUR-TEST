import test from 'node:test';
import assert from 'node:assert/strict';
import { enqueueCritical, listCriticalQueue, markCritical, pendingCritical } from './ptiCriticalQueue.js';

test('une alerte de détresse hors connexion reste visible et n’expire pas avec la file ordinaire', () => {
  globalThis.localStorage = {
    store: {},
    getItem(key) { return this.store[key] || null; },
    setItem(key, value) { this.store[key] = value; },
  };
  const row = enqueueCritical({
    id: 'sos-1',
    captured_at: new Date(Date.now() - 48 * 60 * 60 * 1000).toISOString(),
    payload: { type: 'sos' },
  });
  assert.equal(row.status, 'enregistre_localement');
  assert.equal(listCriticalQueue().length, 1);
  assert.equal(pendingCritical().length, 1);
  markCritical('sos-1', 'en_attente');
  assert.equal(listCriticalQueue()[0].received_by_server, false);
  markCritical('sos-1', 'recue_serveur', { received_by_server: true });
  assert.equal(pendingCritical().length, 0);
});
