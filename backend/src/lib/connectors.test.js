import test from 'node:test';
import assert from 'node:assert/strict';
import {
  connectorReady,
  createRawApiKey,
  hashApiKey,
  ovhSignature,
  payrollLines,
} from './connectors.js';

test('une clé API est hachée et préfixée', () => {
  const created = createRawApiKey();
  assert.equal(created.raw.startsWith('psk_'), true);
  assert.equal(created.prefix, created.raw.slice(0, 12));
  assert.equal(created.keyHash, hashApiKey(created.raw));
  assert.notEqual(created.keyHash, created.raw);
});

test('la signature OVH est stable', () => {
  const signature = ovhSignature({
    applicationSecret: 'secret',
    consumerKey: 'consumer',
    method: 'GET',
    url: 'https://eu.api.ovh.com/1.0/sms/',
    body: '',
    timestamp: '1700000000',
  });
  assert.equal(signature.startsWith('$1$'), true);
  assert.equal(signature, ovhSignature({
    applicationSecret: 'secret',
    consumerKey: 'consumer',
    method: 'GET',
    url: 'https://eu.api.ovh.com/1.0/sms/',
    body: '',
    timestamp: '1700000000',
  }));
});

test('un connecteur sans identifiant n’est pas prêt et n’appelle pas le réseau', async () => {
  let called = false;
  const original = globalThis.fetch;
  globalThis.fetch = async () => {
    called = true;
    throw new Error('réseau interdit');
  };
  try {
    assert.equal(connectorReady('sms', 'ovh', { serviceName: 'sms-1' }, {}), false);
    assert.equal(connectorReady('compta', 'pennylane', {}, {}), false);
    assert.equal(called, false);
  } finally {
    globalThis.fetch = original;
  }
});

test('les heures de paie séparent la nuit et le dimanche', () => {
  const lines = payrollLines([
    { date: '2026-12-20', actual_start: '22:00', actual_end: '06:00', agent_id: 'ag-1', agent_name: 'Alice', site_name: 'Nord' },
    { date: '2026-12-18', actual_start: '08:00', actual_end: '16:00', agent_id: 'ag-1' },
  ], { start: '2026-12-20', end: '2026-12-20' });
  assert.equal(lines.length, 1);
  assert.equal(lines[0].minutes, 480);
  assert.equal(lines[0].night_minutes, 480);
  assert.equal(lines[0].sunday, true);
});
