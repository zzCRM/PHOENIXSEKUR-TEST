import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync, rmSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import express from 'express';
import { assertLocalTestDatabase } from '../lib/localDbGuard.js';

const enabled = Boolean(process.env.DATABASE_URL);
const skip = enabled ? false : 'DATABASE_URL absent : test d’intégration ignoré';

let server;
let base;
let prisma;
let signToken;
let UPLOAD_DIR;
const companyA = `lot0a-${randomUUID().slice(0, 8)}`;
const companyB = `lot0b-${randomUUID().slice(0, 8)}`;
const tokens = {};
const createdKeys = [];

async function uploadAs(token, filename, contents) {
  const body = new FormData();
  body.append('file', new Blob([contents], { type: 'image/jpeg' }), filename);
  const response = await fetch(`${base}/api/files/upload`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
    body,
  });
  const json = await response.json().catch(() => ({}));
  return { status: response.status, body: json };
}

async function getUpload(path, token) {
  const headers = token ? { Authorization: `Bearer ${token}` } : {};
  const response = await fetch(`${base}${path}`, { headers });
  const contentType = response.headers.get('content-type') || '';
  const payload = contentType.includes('application/json')
    ? await response.json().catch(() => ({}))
    : Buffer.from(await response.arrayBuffer());
  return { status: response.status, payload, contentType };
}

before(async () => {
  if (!enabled) return;
  assertLocalTestDatabase();
  ({ prisma } = await import('../lib/prisma.js'));
  ({ signToken } = await import('../middleware/auth.js'));
  ({ UPLOAD_DIR } = await import('../lib/upload.js'));
  const { authMiddleware } = await import('../middleware/auth.js');
  const { default: fileRoutes, serveUpload } = await import('./files.js');
  const app = express();
  app.use(authMiddleware);
  app.use('/uploads', (req, res, next) => {
    if (!req.user) return res.status(401).json({ error: 'Authentication required' });
    Promise.resolve(serveUpload(req, res)).catch(next);
  });
  app.use('/api/files', fileRoutes);
  await new Promise((resolve) => { server = app.listen(0, resolve); });
  base = `http://127.0.0.1:${server.address().port}`;

  tokens.adminA = signToken({ id: 'admin-a', email: 'admin-a@lot0.test', role: 'admin', companyId: companyA });
  tokens.adminB = signToken({ id: 'admin-b', email: 'admin-b@lot0.test', role: 'admin', companyId: companyB });
  tokens.agentA = signToken({ id: 'agent-a', email: 'agent-a@lot0.test', role: 'agent', companyId: companyA });
});

after(async () => {
  if (!enabled) return;
  await prisma.storedFile.deleteMany({ where: { companyId: { in: [companyA, companyB] } } });
  await prisma.document.deleteMany({ where: { companyId: { in: [companyA, companyB] } } });
  for (const key of createdKeys) {
    const full = join(UPLOAD_DIR, key);
    if (existsSync(full)) rmSync(full, { force: true });
  }
  if (server) await new Promise((resolve) => server.close(resolve));
  await prisma.$disconnect();
});

test('un accès direct sans session est refusé', { skip }, async () => {
  const denied = await getUpload('/uploads/legacy-secret.jpg');
  assert.equal(denied.status, 401);
});

test('un dépôt crée un fichier isolé par société', { skip }, async () => {
  const uploaded = await uploadAs(tokens.adminA, 'preuve.jpg', 'contenu-a');
  assert.equal(uploaded.status, 200);
  assert.match(uploaded.body.file_url, new RegExp(`^/uploads/${companyA}/`));
  createdKeys.push(uploaded.body.file_url.replace('/uploads/', ''));

  const own = await getUpload(uploaded.body.file_url, tokens.adminA);
  assert.equal(own.status, 200);
  assert.equal(own.payload.toString(), 'contenu-a');

  const other = await getUpload(uploaded.body.file_url, tokens.adminB);
  assert.equal(other.status, 403);

  const agent = await getUpload(uploaded.body.file_url, tokens.agentA);
  assert.equal(agent.status, 403);
});

test('une URL historique reste lisible seulement pour la société référencée', { skip }, async () => {
  const legacyName = `legacy-${companyA}.jpg`;
  writeFileSync(join(UPLOAD_DIR, legacyName), 'legacy-a');
  createdKeys.push(legacyName);
  await prisma.document.create({
    data: {
      id: randomUUID(),
      companyId: companyA,
      data: { file_url: `/uploads/${legacyName}`, name: 'legacy' },
    },
  });

  const own = await getUpload(`/uploads/${legacyName}`, tokens.adminA);
  assert.equal(own.status, 200);
  assert.equal(own.payload.toString(), 'legacy-a');

  const other = await getUpload(`/uploads/${legacyName}`, tokens.adminB);
  assert.equal(other.status, 403);
});

test('un fichier historique sans propriétaire n’est pas servi', { skip }, async () => {
  const orphan = `orphan-${companyA}.jpg`;
  writeFileSync(join(UPLOAD_DIR, orphan), 'orphan');
  createdKeys.push(orphan);
  const denied = await getUpload(`/uploads/${orphan}`, tokens.adminA);
  assert.equal(denied.status, 403);
});

test('la traversée de chemin est refusée sur l’URL directe', { skip }, async () => {
  const traversal = await getUpload('/uploads/../package.json', tokens.adminA);
  assert.ok([400, 403, 404].includes(traversal.status));
  const encoded = await getUpload('/uploads/%2e%2e/package.json', tokens.adminA);
  assert.ok([400, 403, 404].includes(encoded.status));
});

test('un agent ne lit pas le document RH d’un autre agent de sa société', { skip }, async () => {
  mkdirSync(join(UPLOAD_DIR, companyA), { recursive: true });
  const key = `${companyA}/rh-${companyA}.pdf`;
  writeFileSync(join(UPLOAD_DIR, key), 'rh-secret');
  createdKeys.push(key);
  await prisma.storedFile.create({
    data: {
      id: randomUUID(),
      companyId: companyA,
      storageKey: key,
      uploadedById: 'admin-a',
      ownerStatus: 'owned',
      mime: 'application/pdf',
    },
  });
  await prisma.document.create({
    data: {
      id: randomUUID(),
      companyId: companyA,
      data: {
        file_url: `/uploads/${key}`,
        target_type: 'agent',
        target_id: 'other-agent',
      },
    },
  });
  const denied = await getUpload(`/uploads/${key}`, tokens.agentA);
  assert.equal(denied.status, 403);
  const allowed = await getUpload(`/uploads/${key}`, tokens.adminA);
  assert.equal(allowed.status, 200);
});
