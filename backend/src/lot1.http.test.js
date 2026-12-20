import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import express from 'express';
import { assertLocalTestDatabase } from './lib/localDbGuard.js';
import { cleanupLot4CompanyRows } from './lib/lot4TestCleanup.js';

const enabled = Boolean(process.env.DATABASE_URL);
const skip = enabled ? false : 'DATABASE_URL absent';

let server;
let base;
let prisma;
let signToken;
const companyA = `h1a-${randomUUID().slice(0, 8)}`;
const companyB = `h1b-${randomUUID().slice(0, 8)}`;
const tokens = {};
let siteA;
let siteB;
let agentFiche;
let mcId;

async function api(method, path, { token, body } = {}) {
  const response = await fetch(`${base}/api/entities${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = await response.json().catch(() => ({}));
  return { status: response.status, body: json };
}

before(async () => {
  if (!enabled) return;
  assertLocalTestDatabase();
  ({ prisma } = await import('./lib/prisma.js'));
  ({ signToken } = await import('./middleware/auth.js'));
  const { authMiddleware } = await import('./middleware/auth.js');
  const { default: entityRoutes } = await import('./routes/entities.js');
  const app = express();
  app.use(express.json());
  app.use(authMiddleware);
  app.use('/api/entities', entityRoutes);
  await new Promise((resolve) => { server = app.listen(0, resolve); });
  base = `http://127.0.0.1:${server.address().port}`;

  tokens.adminA = signToken({ id: 'admin-a', email: 'admin-a@lot1.test', role: 'admin', companyId: companyA });
  tokens.adminB = signToken({ id: 'admin-b', email: 'admin-b@lot1.test', role: 'admin', companyId: companyB });
  tokens.agentA = signToken({ id: 'agent-a', email: 'agent-a@lot1.test', role: 'agent', companyId: companyA });
  tokens.agentOrphan = signToken({ id: 'agent-x', email: 'orphan-agent@lot1.test', role: 'agent', companyId: companyA });
  tokens.supervisorOrphan = signToken({ id: 'sup-x', email: 'orphan-sup@lot1.test', role: 'supervisor', companyId: companyA });
  tokens.clientA = signToken({ id: 'client-a', email: 'client-a@lot1.test', role: 'client', companyId: companyA });
  tokens.agentB = signToken({ id: 'agent-b', email: 'agent-b@lot1.test', role: 'agent', companyId: companyB });
  tokens.supervisorA = signToken({ id: 'sup-a', email: 'sup-a@lot1.test', role: 'supervisor', companyId: companyA });

  const client = await api('POST', '/Client', { token: tokens.adminA, body: { company_name: 'Client A', email: 'client-a@lot1.test', portal_perms: { sites_accessibles: [] } } });
  siteA = (await api('POST', '/Site', { token: tokens.adminA, body: { name: 'Site A', client_id: client.body.id } })).body;
  siteB = (await api('POST', '/Site', { token: tokens.adminA, body: { name: 'Site B', client_id: client.body.id } })).body;
  agentFiche = (await api('POST', '/Agent', { token: tokens.adminA, body: { first_name: 'A', last_name: 'Gent', email: 'agent-a@lot1.test' } })).body;
  await api('PUT', `/Site/${siteA.id}`, { token: tokens.adminA, body: { agent_ids: [agentFiche.id] } });
  await api('PUT', `/Client/${client.body.id}`, { token: tokens.adminA, body: { portal_perms: { sites_accessibles: [siteA.id] } } });
  await api('POST', '/Agent', { token: tokens.adminA, body: { first_name: 'Sup', last_name: 'A', email: 'sup-a@lot1.test', role_ids: ['role-no-gps'] } });
  await api('POST', '/CompanySettings', {
    token: tokens.adminA,
    body: {
      id: `roles-acces-${companyA}`,
      kind: 'roles_acces',
      roles: [{ id: 'role-no-gps', status: 'actif', perimetre: 'entreprise', grants: { 'planning.consulter': true, 'sites.consulter': true } }],
    },
  });
  const agentB = await api('POST', '/Agent', { token: tokens.adminB, body: { first_name: 'B', last_name: 'Gent', email: 'agent-b@lot1.test' } });
  const siteCompanyB = await api('POST', '/Site', { token: tokens.adminB, body: { name: 'Site société B' } });
  tokens.siteCompanyB = siteCompanyB.body.id;
  tokens.agentBFiche = agentB.body.id;
  await prisma.company.createMany({ data: [{ id: companyA }, { id: companyB }], skipDuplicates: true });
});

after(async () => {
  if (!enabled) return;
  if (prisma.serviceSession) await prisma.serviceSession.deleteMany({ where: { companyId: { in: [companyA, companyB] } } });
  await cleanupLot4CompanyRows(prisma, [companyA, companyB]);
  for (const model of ['mainCourante', 'mission', 'site', 'client', 'agent', 'auditLog', 'serviceCorrection', 'geolocation', 'companySettings']) {
    if (prisma[model]) await prisma[model].deleteMany({ where: { companyId: { in: [companyA, companyB] } } });
  }
  await prisma.company.deleteMany({ where: { id: { in: [companyA, companyB] } } });
  if (server) await new Promise((resolve) => server.close(resolve));
  await prisma.$disconnect();
});

test('agent sans fiche : accès métier refusé', { skip }, async () => {
  const list = await api('GET', '/Site', { token: tokens.agentOrphan });
  assert.equal(list.status, 200);
  assert.equal(list.body.length, 0);
});

test('superviseur sans fiche : accès métier refusé', { skip }, async () => {
  const list = await api('GET', '/Site', { token: tokens.supervisorOrphan });
  assert.equal(list.status, 200);
  assert.equal(list.body.length, 0);
});

test('admin B ne lit pas les sites de A', { skip }, async () => {
  const list = await api('GET', '/Site', { token: tokens.adminB });
  assert.equal(list.body.some((row) => row.id === siteA.id || row.id === siteB.id), false);
  const foreign = await api('GET', `/Site/${siteA.id}`, { token: tokens.adminB });
  assert.equal(foreign.status, 404);
});

test('client : site non autorisé refusé', { skip }, async () => {
  const allowed = await api('GET', `/Site/${siteA.id}`, { token: tokens.clientA });
  const denied = await api('GET', `/Site/${siteB.id}`, { token: tokens.clientA });
  assert.equal(allowed.status, 200);
  assert.equal(denied.status, 404);
});

test('main courante : lecture sans écriture, correction conserve l’original', { skip }, async () => {
  const created = await api('POST', '/MainCourante', {
    token: tokens.agentA,
    body: { site_id: siteA.id, agent_id: agentFiche.id, content: 'Original', event_type: 'note' },
  });
  assert.equal(created.status, 201);
  mcId = created.body.id;

  const update = await api('PUT', `/MainCourante/${mcId}`, { token: tokens.adminA, body: { content: 'Modifié' } });
  assert.equal(update.status, 403);
  const del = await api('DELETE', `/MainCourante/${mcId}`, { token: tokens.adminA });
  assert.equal(del.status, 403);

  const correction = await api('POST', '/MainCourante', {
    token: tokens.adminA,
    body: { correction_of: mcId, motif: 'Erreur de saisie', content: 'Texte corrigé', site_id: siteA.id },
  });
  assert.equal(correction.status, 201);
  const original = await api('GET', `/MainCourante/${mcId}`, { token: tokens.adminA });
  assert.equal(original.body.content, 'Original');
});

test('agent société A : lecture d’un site société B refusée', { skip }, async () => {
  const denied = await api('GET', `/Site/${tokens.siteCompanyB}`, { token: tokens.agentA });
  assert.equal(denied.status, 404);
  const list = await api('GET', '/Site', { token: tokens.agentA });
  assert.equal(list.body.some((row) => row.id === tokens.siteCompanyB), false);
});

test('un agent ne corrige pas l’événement d’un collègue et ne supprime pas', { skip }, async () => {
  const colleague = await api('POST', '/Agent', { token: tokens.adminA, body: { first_name: 'Col', last_name: 'Legue', email: 'collegue@lot1.test' } });
  const event = await api('POST', '/MainCourante', {
    token: tokens.adminA,
    body: { site_id: siteA.id, agent_id: colleague.body.id, content: 'Collègue', event_type: 'note' },
  });
  assert.equal(event.status, 201);
  const correction = await api('POST', '/MainCourante', {
    token: tokens.agentA,
    body: { correction_of: event.body.id, motif: 'Tentative', content: 'Non', site_id: siteA.id },
  });
  assert.equal(correction.status, 403);
  const del = await api('DELETE', `/MainCourante/${event.body.id}`, { token: tokens.agentA });
  assert.equal(del.status, 403);
  const original = await api('GET', `/MainCourante/${event.body.id}`, { token: tokens.adminA });
  assert.equal(original.body.content, 'Collègue');
});

test('superviseur sans droit GPS : lecture des positions refusée', { skip }, async () => {
  await prisma.serviceSession.create({
    data: {
      id: `lot1-gps-${companyA}`,
      companyId: companyA,
      agentId: agentFiche.id,
      siteId: siteA.id,
      status: 'open',
    },
  });
  const outside = await api('POST', '/Geolocation', {
    token: tokens.adminA,
    body: { agent_id: 'agent-hors-service', latitude: 48.8, longitude: 2.3 },
  });
  assert.equal(outside.status, 403);
  await api('POST', '/Geolocation', {
    token: tokens.adminA,
    body: { agent_id: agentFiche.id, service_id: `lot1-gps-${companyA}`, latitude: 48.8, longitude: 2.3 },
  });
  const list = await api('GET', '/Geolocation', { token: tokens.supervisorA });
  assert.equal(list.status, 200);
  assert.equal(list.body.length, 0);
});

test('affectation avec agent inexistant refusée', { skip }, async () => {
  const mission = await api('POST', '/Mission', {
    token: tokens.adminA,
    body: { title: 'Vacation', site_id: siteA.id, agent_id: 'agent-inexistant' },
  });
  assert.equal(mission.status, 400);
});
