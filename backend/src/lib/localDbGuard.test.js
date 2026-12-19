import test from 'node:test';
import assert from 'node:assert/strict';
import { assertLocalTestDatabase } from './localDbGuard.js';

test('une base locale de lot est acceptée', () => {
  const info = assertLocalTestDatabase('postgresql://phoenix:x@localhost:5432/phoenix_lot0');
  assert.equal(info.database, 'phoenix_lot0');
  assert.equal(info.host, 'localhost');
});

test('une base de production ou distante est refusée', () => {
  assert.throws(() => assertLocalTestDatabase('postgresql://phoenix:x@localhost:5432/phoenixsekur'), /réservé|ambigu/);
  assert.throws(() => assertLocalTestDatabase('postgresql://phoenix:x@db.example.com:5432/phoenix_lot0'), /non local/);
  assert.throws(() => assertLocalTestDatabase(''), /absent/);
});
