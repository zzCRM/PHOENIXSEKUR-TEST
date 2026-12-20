import test from 'node:test';
import assert from 'node:assert/strict';
import { QUEUE_STATES, enqueueJournalItem, flushJournalQueue, markJournalItem, readJournalQueue } from './journalOfflineQueue.js';

const store = new Map();
globalThis.localStorage = {
  getItem: (key) => (store.has(key) ? store.get(key) : null),
  setItem: (key, value) => store.set(key, String(value)),
};

test('la file distingue local, attente, confirmation et refus', async () => {
  store.clear();
  enqueueJournalItem({ client_event_id: 'a1', kind: 'scan' });
  assert.equal(readJournalQueue()[0].status, QUEUE_STATES.pending);
  markJournalItem('a1', QUEUE_STATES.local);
  assert.equal(readJournalQueue()[0].status, QUEUE_STATES.local);
  await flushJournalQueue(async () => ({ server_at: '2026-12-20T12:00:00.000Z' }));
  assert.equal(readJournalQueue()[0].status, QUEUE_STATES.confirmed);
  enqueueJournalItem({ client_event_id: 'a2', kind: 'event' });
  await flushJournalQueue(async () => {
    const err = new Error('Preuve expirée');
    err.status = 403;
    throw err;
  });
  assert.equal(readJournalQueue().find((row) => row.client_event_id === 'a2').status, QUEUE_STATES.refused);
});
