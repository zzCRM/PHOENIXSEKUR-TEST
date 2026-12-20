import test from 'node:test';
import assert from 'node:assert/strict';
import { assertNoPlaintextToken, getSecure, setSecure } from './secureStore.js';

test('un jeton n’est pas écrit en clair dans localStorage', async () => {
  globalThis.localStorage = {
    store: {},
    getItem(key) { return this.store[key] || null; },
    setItem(key, value) { this.store[key] = value; },
  };
  await setSecure('phoenix_mobile_token', 'secret-token');
  assert.equal(await getSecure('phoenix_mobile_token'), 'secret-token');
  assert.equal(assertNoPlaintextToken(), true);
});
