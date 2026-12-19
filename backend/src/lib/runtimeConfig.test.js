import test from 'node:test';
import assert from 'node:assert/strict';
import { assertRuntimeConfig, getJwtSecret, isProductionRuntime, jwtSecretProblem } from './runtimeConfig.js';

test('la production est détectée par NODE_ENV ou par le domaine', () => {
  assert.equal(isProductionRuntime({ NODE_ENV: 'production' }), true);
  assert.equal(isProductionRuntime({ DOMAIN: 'app.phoenixsekur.com' }), true);
  assert.equal(isProductionRuntime({ NODE_ENV: 'development' }), false);
});

test('le secret de développement est refusé en production', () => {
  assert.equal(jwtSecretProblem('dev-secret-change-me', { production: true }), 'JWT_SECRET de développement refusé');
  assert.equal(jwtSecretProblem('', { production: true }), 'JWT_SECRET absent');
  assert.equal(jwtSecretProblem('court', { production: true }), 'JWT_SECRET trop court pour la production');
  assert.equal(jwtSecretProblem('a'.repeat(32), { production: true }), 'JWT_SECRET trop faible pour la production');
  assert.equal(jwtSecretProblem('a'.repeat(31) + 'b', { production: true }), null);
  assert.equal(jwtSecretProblem('dev-secret-change-me', { production: false }), null);
});

test('getJwtSecret refuse la production sans secret robuste', () => {
  assert.throws(() => getJwtSecret({ NODE_ENV: 'production' }), /JWT_SECRET absent/);
  assert.throws(() => getJwtSecret({ NODE_ENV: 'production', JWT_SECRET: 'dev-secret-change-me' }), /développement/);
  assert.equal(
    getJwtSecret({ NODE_ENV: 'production', JWT_SECRET: 'lot0-test-secret-value-32chars!!' }),
    'lot0-test-secret-value-32chars!!',
  );
});

test('hors production, le repli de développement reste possible', () => {
  assert.equal(getJwtSecret({ NODE_ENV: 'test' }), 'dev-secret-change-me');
  assert.doesNotThrow(() => assertRuntimeConfig({ NODE_ENV: 'test', JWT_SECRET: 'dev-secret-change-me' }));
});
