import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveSupervisionPolicy, validateSupervisionPolicy } from './supervisionPolicy.js';
import { gpsPresenceState } from './supervisionDetect.js';

test('une politique contradictoire est refusée', () => {
  const result = validateSupervisionPolicy({ lateThresholdMinutes: 40, absenceThresholdMinutes: 10 });
  assert.equal(result.ok, false);
});

test('l’héritage poste puis site puis société est explicite', () => {
  const { resolved, source } = resolveSupervisionPolicy({
    company: { lateThresholdMinutes: 20 },
    site: { lateThresholdMinutes: 10 },
    post: { lateThresholdMinutes: 8 },
  });
  assert.equal(resolved.lateThresholdMinutes, 8);
  assert.equal(source.lateThresholdMinutes, 'post');
});

test('une position obsolète n’est pas présentée comme actuelle', () => {
  const state = gpsPresenceState({
    session: { status: 'open' },
    point: { capturedAt: new Date(Date.now() - 10 * 60 * 1000), latitude: 48.85, longitude: 2.35, accuracyM: 10, status: 'recorded' },
    geofence: { centerLat: 48.85, centerLng: 2.35, radiusM: 200 },
    policy: { gpsStaleSeconds: 180, gpsMinAccuracyM: 80 },
  });
  assert.equal(state.state, 'obsolete');
  assert.equal(state.current, false);
});
