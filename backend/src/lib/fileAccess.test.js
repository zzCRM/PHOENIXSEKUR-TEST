import test from 'node:test';
import assert from 'node:assert/strict';
import { authorizeFileRead, sanitizeUploadPath } from './fileAccess.js';

const adminA = { sub: 'ua', role: 'admin', companyId: 'co-a' };
const adminB = { sub: 'ub', role: 'admin', companyId: 'co-b' };
const agentA = { sub: 'uagent', role: 'agent', companyId: 'co-a' };

test('un chemin de fichier refuse la traversée et les noms dangereux', () => {
  assert.equal(sanitizeUploadPath('../secret.txt'), null);
  assert.equal(sanitizeUploadPath('/uploads/../../etc/passwd'), null);
  assert.equal(sanitizeUploadPath('co-a/../../x.jpg'), null);
  assert.equal(sanitizeUploadPath('co-a/ok.jpg')?.storageKey, 'co-a/ok.jpg');
  assert.equal(sanitizeUploadPath('/uploads/legacy.jpg')?.storageKey, 'legacy.jpg');
});

test('un fichier d’une autre société est refusé', async () => {
  const stored = { companyId: 'co-a', ownerStatus: 'owned', storageKey: 'co-a/a.jpg', uploadedById: 'ua' };
  const denied = await authorizeFileRead(adminB, stored, []);
  assert.equal(denied.ok, false);
  assert.equal(denied.status, 403);
  const allowed = await authorizeFileRead(adminA, stored, []);
  assert.equal(allowed.ok, true);
});

test('un fichier sans propriétaire identifié n’est pas servi', async () => {
  const stored = { companyId: null, ownerStatus: 'unowned', storageKey: 'orphan.jpg' };
  const denied = await authorizeFileRead(adminA, stored, []);
  assert.equal(denied.ok, false);
  assert.equal(denied.status, 403);
});

test('un agent ne lit pas un fichier de sa société sans droit métier ni dépôt personnel', async () => {
  const stored = { companyId: 'co-a', ownerStatus: 'owned', storageKey: 'co-a/rh.pdf', uploadedById: 'other' };
  const denied = await authorizeFileRead(agentA, stored, []);
  assert.equal(denied.ok, false);
});

test('un agent lit le fichier qu’il vient de déposer', async () => {
  const stored = { companyId: 'co-a', ownerStatus: 'owned', storageKey: 'co-a/selfie.jpg', uploadedById: 'uagent' };
  const allowed = await authorizeFileRead(agentA, stored, []);
  assert.equal(allowed.ok, true);
});
