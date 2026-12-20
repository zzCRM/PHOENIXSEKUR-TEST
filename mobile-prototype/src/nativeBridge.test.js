import test from 'node:test';
import assert from 'node:assert/strict';
import { loginTest } from './nativeBridge.js';

test('la connexion de test refuse une URL de production', async () => {
  await assert.rejects(
    () => loginTest({
      apiUrl: 'https://app.phoenixsekur.com',
      email: 'test@example.local',
      password: 'unused',
    }),
    /production/,
  );
});
