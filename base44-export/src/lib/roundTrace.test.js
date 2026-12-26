import test from 'node:test';
import assert from 'node:assert/strict';
import { checkpointTone, roundProgress, tracedPath } from './roundTrace.js';

test('un point scanné est tracé, un point non scanné reste en attente', () => {
  assert.equal(checkpointTone('valide'), 'done');
  assert.equal(checkpointTone('saute'), 'skipped');
  assert.equal(checkpointTone('en_attente'), 'pending');
});

test('la progression compte les points déjà passés', () => {
  const progress = roundProgress({
    checkpoints: [
      { status: 'valide' },
      { status: 'en_attente' },
      { status: 'saute' },
    ],
  });
  assert.equal(progress.done, 2);
  assert.equal(progress.total, 3);
  assert.equal(progress.label, '2/3');
});

test('le tracé ignore les points sans coordonnées', () => {
  const path = tracedPath({
    path: [
      { checkpoint_id: 'a', latitude: 48.85, longitude: 2.35 },
      { checkpoint_id: 'b', latitude: null, longitude: null },
    ],
  });
  assert.equal(path.length, 1);
  assert.equal(path[0].checkpoint_id, 'a');
});
