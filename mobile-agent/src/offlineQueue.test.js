import test from 'node:test';
import assert from 'node:assert/strict';
import { enqueue, listQueue, markQueue, dueItems, QUEUE_STATES } from './offlineQueue.js';

test('la file distingue local, attente, confirmation, refus et expiration', () => {
  globalThis.localStorage = {
    store: {},
    getItem(key) { return this.store[key] || null; },
    setItem(key, value) { this.store[key] = value; },
  };
  const row = enqueue({ id: 'evt-1', kind: 'logbook', payload: { description: 'Note' } });
  assert.equal(row.status, 'enregistre_localement');
  markQueue('evt-1', 'en_attente');
  assert.equal(listQueue()[0].status, 'en_attente');
  markQueue('evt-1', 'confirme');
  markQueue('evt-2', 'refuse');
  assert.deepEqual(QUEUE_STATES, ['enregistre_localement', 'en_attente', 'confirme', 'refuse', 'conflit', 'expire']);
  assert.equal(dueItems().length, 0);
});

test('un événement hors connexion expiré reste visible et n’est pas perdu en silence', () => {
  globalThis.localStorage = {
    store: {},
    getItem(key) { return this.store[key] || null; },
    setItem(key, value) { this.store[key] = value; },
  };
  enqueue({
    id: 'old-1',
    kind: 'logbook',
    captured_at: new Date(Date.now() - 25 * 60 * 60 * 1000).toISOString(),
    payload: { description: 'ancienne' },
  });
  const items = listQueue();
  assert.equal(items.length, 1);
  assert.equal(items[0].status, 'expire');
  assert.match(items[0].reason, /expiré/);
});
