import test from 'node:test';
import assert from 'node:assert/strict';
import { resolvePostSettings } from './policyResolve.js';

test('les paramètres du poste priment sur ceux du site', () => {
  const { resolved, source } = resolvePostSettings(
    { horaires: 'site', effectifs: 1 },
    { horaires: 'poste' },
  );
  assert.equal(resolved.horaires, 'poste');
  assert.equal(source.horaires, 'post');
  assert.equal(resolved.effectifs, 1);
  assert.equal(source.effectifs, 'site');
  assert.equal(source.rondes, 'unset');
});
