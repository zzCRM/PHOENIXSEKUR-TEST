import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluateSchedule, plannedWindow, zonedLocalToUtc } from './clockingTime.js';

test('une vacation de nuit traverse minuit', () => {
  const window = plannedWindow({ date: '2026-12-19', startTime: '22:00', endTime: '06:00' });
  assert.ok(window.end.getTime() > window.start.getTime());
  assert.equal(window.end.getTime() - window.start.getTime(), 8 * 60 * 60 * 1000);
});

test('le passage à l’heure d’été reste calculable', () => {
  const before = zonedLocalToUtc('2026-03-29', '01:30');
  const after = zonedLocalToUtc('2026-03-29', '03:30');
  assert.ok(before instanceof Date);
  assert.ok(after instanceof Date);
  assert.ok(after.getTime() > before.getTime());
});

test('une prise trop anticipée est refusée', () => {
  const window = plannedWindow({ date: '2026-12-19', startTime: '08:00', endTime: '16:00' });
  const result = evaluateSchedule({
    window,
    now: new Date(window.start.getTime() - 60 * 60 * 1000),
    earlyToleranceMinutes: 0,
  });
  assert.equal(result.ok, false);
  assert.equal(result.code, 'prise_trop_anticipee');
});
