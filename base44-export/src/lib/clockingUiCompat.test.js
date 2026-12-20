import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

function read(rel) {
  return readFileSync(join(root, rel), 'utf8');
}

test('les écrans de prise de service appellent le moteur clocking', () => {
  const start = read('components/agent/PriseDeServiceNFC.jsx');
  const current = read('components/agent/ServiceEnCours.jsx');
  const end = read('components/agent/FinDeServicePhoto.jsx');
  const space = read('pages/EspaceAgent.jsx');
  assert.match(start, /clockingApi\.start/);
  assert.match(current, /clockingApi\.pauseStart/);
  assert.match(current, /clockingApi\.pauseEnd/);
  assert.match(end, /clockingApi\.end/);
  assert.doesNotMatch(start, /PriseDeService\.create/);
  assert.doesNotMatch(current, /PriseDeService\.update/);
  assert.doesNotMatch(end, /PriseDeService\.update/);
  assert.match(space, /Demande en attente/);
  assert.match(space, /Service refusé/);
  assert.match(start, /clockingApi\.challenge/);
  assert.match(end, /clockingApi\.challenge/);
  assert.match(current, /clockingApi\.extend/);
  assert.match(current, /clockingApi\.lastPosition/);
  assert.match(start, /enqueueOfflineRequest/);
  assert.doesNotMatch(start, /Vous êtes dans le périmètre autorisé/);
  assert.doesNotMatch(space, /full\.includes/);
});
