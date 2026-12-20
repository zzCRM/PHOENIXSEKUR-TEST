import test from 'node:test';
import assert from 'node:assert/strict';
import { QUEUE_STATES, enqueue, flush, readQueue } from './offlineQueue.js';

const store = new Map();
globalThis.localStorage = {
  getItem: (key) => (store.has(key) ? store.get(key) : null),
  setItem: (key, value) => store.set(key, String(value)),
};

test('la file mobile distingue attente, confirmation et refus', async () => {
  store.clear();
  enqueue({ id: 'm1', kind: 'scan' });
  assert.equal(readQueue()[0].status, QUEUE_STATES.pending);
  await flush(async () => ({ server_at: '2026-12-20T12:00:00.000Z' }));
  assert.equal(readQueue()[0].status, QUEUE_STATES.confirmed);
  enqueue({ id: 'm2', kind: 'event' });
  await flush(async () => {
    const err = new Error('Preuve expirée');
    err.status = 403;
    throw err;
  });
  assert.equal(readQueue().find((row) => row.id === 'm2').status, QUEUE_STATES.refused);
});
