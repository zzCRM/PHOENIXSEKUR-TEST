import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import express from 'express';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { assertLocalTestDatabase } from './lib/localDbGuard.js';
import { hashQrToken } from './lib/proofQr.js';
import { UPLOAD_DIR } from './lib/upload.js';

const enabled = Boolean(process.env.DATABASE_URL);
const skip = enabled ? false : 'DATABASE_URL absent';

let server;
let base;
let prisma;
let signToken;
const companyA = `c4a-${randomUUID().slice(0, 8)}`;
const companyB = `c4b-${randomUUID().slice(0, 8)}`;
const tokens = {};
const ids = {};

async function api(method, path, { token, body } = {}) {
  const response = await fetch(`${base}${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const type = response.headers.get('content-type') || '';
  if (type.includes('sheet') || type.includes('pdf')) {
    const buffer = Buffer.from(await response.arrayBuffer());
    return { status: response.status, buffer, type };
  }
  const json = await response.json().catch(() => ({}));
  return { status: response.status, body: json };
}

function key() {
  return randomUUID();
}

before(async () => {
  if (!enabled) return;
  assertLocalTestDatabase();
  ({ prisma } = await import('./lib/prisma.js'));
  ({ signToken } = await import('./middleware/auth.js'));
  const { authMiddleware } = await import('./middleware/auth.js');
  const { default: logbookRoutes } = await import('./routes/logbook.js');
  const { default: roundRoutes } = await import('./routes/rounds.js');
  const { default: clockingRoutes } = await import('./routes/clocking.js');
  const { default: entityRoutes } = await import('./routes/entities.js');
  const app = express();
  app.use(express.json());
  app.use(authMiddleware);
  app.use('/api/logbook', logbookRoutes);
  app.use('/api/rounds', roundRoutes);
  app.use('/api/clocking', clockingRoutes);
  app.use('/api/entities', entityRoutes);
  await new Promise((resolve) => { server = app.listen(0, resolve); });
  base = `http://127.0.0.1:${server.address().port}`;

  tokens.agentA = signToken({ id: 'user-agent-a4', email: 'agent-a@lot4.test', role: 'agent', companyId: companyA });
  tokens.adminA = signToken({ id: 'user-admin-a4', email: 'admin-a@lot4.test', role: 'admin', companyId: companyA });
  tokens.adminB = signToken({ id: 'user-admin-b4', email: 'admin-b@lot4.test', role: 'admin', companyId: companyB });
  tokens.agentB = signToken({ id: 'user-agent-b4', email: 'agent-b@lot4.test', role: 'agent', companyId: companyB });
  tokens.clientA = signToken({ id: 'user-client-a4', email: 'client-a@lot4.test', role: 'client', companyId: companyA });

  await prisma.company.createMany({ data: [{ id: companyA }, { id: companyB }], skipDuplicates: true });
  ids.agentA = `${companyA}-agent`;
  ids.siteA = `${companyA}-site`;
  ids.siteB = `${companyB}-site`;
  await prisma.agent.create({ data: { id: ids.agentA, companyId: companyA, data: { email: 'agent-a@lot4.test', status: 'actif', site_ids: [ids.siteA], user_id: 'user-agent-a4' } } });
  await prisma.agent.create({ data: { id: `${companyB}-agent`, companyId: companyB, data: { email: 'agent-b@lot4.test', status: 'actif', user_id: 'user-agent-b4' } } });
  await prisma.site.create({ data: { id: ids.siteA, companyId: companyA, data: { name: 'Site A', agent_ids: [ids.agentA], latitude: 48.8566, longitude: 2.3522, geofence_radius: 200 } } });
  await prisma.site.create({ data: { id: ids.siteB, companyId: companyB, data: { name: 'Site B' } } });
  await prisma.pointeau.create({ data: { id: `${companyA}-pt1`, companyId: companyA, siteId: ids.siteA, status: 'actif', tagKey: '04aaaa01', data: { name: 'P1' } } });
  await prisma.pointeau.create({ data: { id: `${companyA}-pt2`, companyId: companyA, siteId: ids.siteA, status: 'actif', tagKey: '04aaaa02', data: { name: 'P2' } } });
  await prisma.pointeau.create({ data: { id: `${companyA}-pt-off`, companyId: companyA, siteId: ids.siteA, status: 'inactif', tagKey: '04aaaa03', data: { name: 'Off' } } });
  ids.siteA2 = `${companyA}-site2`;
  await prisma.site.create({ data: { id: ids.siteA2, companyId: companyA, data: { name: 'Site A2' } } });
  await prisma.pointeau.create({ data: { id: `${companyA}-pt-other-site`, companyId: companyA, siteId: ids.siteA2, status: 'actif', tagKey: '04aaaa04', data: { name: 'Autre site' } } });
  await prisma.pointeau.create({ data: { id: `${companyB}-pt1`, companyId: companyB, siteId: ids.siteB, status: 'actif', tagKey: '04bbbb01', data: { name: 'B1' } } });
  await prisma.sitePolicy.create({
    data: { id: `${companyA}-policy`, companyId: companyA, siteId: ids.siteA, payload: { prise_de_service: { vacationRequired: false, lateThresholdMinutes: 1440 } } },
  });
});

after(async () => {
  if (!enabled) return;
  const companies = [companyA, companyB];
  const { cleanupLot4CompanyRows } = await import('./lib/lot4TestCleanup.js');
  await cleanupLot4CompanyRows(prisma, companies);
  await prisma.mainCourante.deleteMany({ where: { companyId: { in: companies } } });
  await prisma.serviceSession.deleteMany({ where: { companyId: { in: companies } } });
  await prisma.pointeau.deleteMany({ where: { companyId: { in: companies } } });
  await prisma.sitePolicy.deleteMany({ where: { companyId: { in: companies } } });
  await prisma.siteQrCredential.deleteMany({ where: { companyId: { in: companies } } });
  await prisma.site.deleteMany({ where: { companyId: { in: companies } } });
  await prisma.agent.deleteMany({ where: { companyId: { in: companies } } });
  await prisma.company.deleteMany({ where: { id: { in: companies } } });
  if (server) await new Promise((resolve) => server.close(resolve));
  await prisma.$disconnect();
});

async function openSession() {
  const started = await api('POST', '/api/clocking/start', {
    token: tokens.agentA,
    body: { site_id: ids.siteA, idempotency_key: key() },
  });
  assert.equal(started.status, 201);
  return started.body.id;
}

async function closeSession(id) {
  const ended = await api('POST', `/api/clocking/${id}/end`, { token: tokens.agentA, body: { idempotency_key: key() } });
  assert.equal(ended.status, 200);
}

test('main courante manuelle, automatique, déduplication et append-only', { skip }, async () => {
  const created = await api('POST', '/api/logbook/events', {
    token: tokens.agentA,
    body: { description: 'Observation', site_id: ids.siteA, client_event_id: 'evt-1', client_visible: true },
  });
  assert.equal(created.status, 201);
  assert.equal(created.body.origin, 'manuel');
  assert.equal(created.body.author_user_id, 'user-agent-a4');
  const again = await api('POST', '/api/logbook/events', {
    token: tokens.agentA,
    body: { description: 'Observation', site_id: ids.siteA, client_event_id: 'evt-1' },
  });
  assert.equal(again.body.id, created.body.id);

  const sessionId = await openSession();
  const events = await api('GET', '/api/logbook/events', { token: tokens.adminA });
  assert.ok(events.body.some((row) => row.category === 'debut_service' && row.session_id === sessionId));
  const replayStart = await api('POST', '/api/clocking/start', {
    token: tokens.agentA,
    body: { site_id: ids.siteA, idempotency_key: key() },
  });
  assert.equal(replayStart.status, 409);
  const autos = (await api('GET', '/api/logbook/events', { token: tokens.adminA })).body.filter((row) => row.category === 'debut_service' && row.session_id === sessionId);
  assert.equal(autos.length, 1);

  const update = await api('PUT', `/api/entities/MainCourante/${created.body.id}`, { token: tokens.adminA, body: { content: 'modifié' } });
  assert.equal(update.status, 403);
  const del = await api('DELETE', `/api/entities/MainCourante/${created.body.id}`, { token: tokens.adminA });
  assert.equal(del.status, 403);
  await assert.rejects(() => prisma.mainCouranteEvent.update({ where: { id: created.body.id }, data: { description: 'pirate' } }));

  const forbidden = await api('POST', `/api/logbook/events/${created.body.id}/correct`, {
    token: tokens.agentA,
    body: { reason: 'non', description: 'x' },
  });
  assert.equal(forbidden.status, 403);
  const corrected = await api('POST', `/api/logbook/events/${created.body.id}/correct`, {
    token: tokens.adminA,
    body: { reason: 'Précision', description: 'Observation corrigée' },
  });
  assert.equal(corrected.status, 200);
  const original = await prisma.mainCouranteEvent.findUnique({ where: { id: created.body.id } });
  assert.equal(original.description, 'Observation');

  const foreign = await api('GET', '/api/logbook/events', { token: tokens.adminB });
  assert.equal(foreign.body.length, 0);
  const client = await api('GET', '/api/logbook/events', { token: tokens.clientA });
  assert.ok(client.body.every((row) => row.client_visible === true));
  const xlsx = await api('GET', '/api/logbook/export.xlsx', { token: tokens.adminA });
  assert.equal(xlsx.status, 200);
  assert.ok(xlsx.buffer.length > 20);
  await closeSession(sessionId);
});

test('incidents : ouverture, affectation, statut, clôture et historique', { skip }, async () => {
  const event = await api('POST', '/api/logbook/events', {
    token: tokens.adminA,
    body: { description: 'Incident porte', category: 'incident', site_id: ids.siteA },
  });
  const opened = await api('POST', '/api/logbook/incidents', {
    token: tokens.adminA,
    body: { event_id: event.body.id, severity: 'majeur' },
  });
  assert.equal(opened.status, 201);
  const denied = await api('POST', `/api/logbook/incidents/${opened.body.id}/assign`, {
    token: tokens.agentA,
    body: { owner_user_id: 'user-admin-a4' },
  });
  assert.equal(denied.status, 403);
  const assigned = await api('POST', `/api/logbook/incidents/${opened.body.id}/assign`, {
    token: tokens.adminA,
    body: { owner_user_id: 'user-admin-a4' },
  });
  assert.equal(assigned.status, 200);
  for (const status of ['pris_en_charge', 'en_cours', 'resolu', 'cloture']) {
    const changed = await api('POST', `/api/logbook/incidents/${opened.body.id}/status`, {
      token: tokens.adminA,
      body: { status, comment: status },
    });
    assert.equal(changed.status, 200);
  }
  const detail = await api('GET', `/api/logbook/incidents/${opened.body.id}`, { token: tokens.adminA });
  assert.equal(detail.body.status, 'cloture');
  assert.ok(detail.body.actions.length >= 5);
  const original = await prisma.mainCouranteEvent.findUnique({ where: { id: event.body.id } });
  assert.equal(original.description, 'Incident porte');
});

test('consignes : version, expiration, accusé serveur et usurpation', { skip }, async () => {
  const created = await api('POST', '/api/logbook/instructions', {
    token: tokens.adminA,
    body: { title: 'Consigne', body: 'Lire', site_id: ids.siteA, ack_required: true, kind: 'permanente' },
  });
  assert.equal(created.status, 201);
  const version = await api('POST', `/api/logbook/instructions/${created.body.id}/versions`, {
    token: tokens.adminA,
    body: { title: 'Consigne v2', body: 'Relire' },
  });
  assert.equal(version.status, 201);
  const usurped = await api('POST', `/api/logbook/instructions/${created.body.id}/ack`, {
    token: tokens.agentA,
    body: { agent_id: 'autre-agent' },
  });
  assert.equal(usurped.status, 403);
  const ack = await api('POST', `/api/logbook/instructions/${created.body.id}/ack`, {
    token: tokens.agentA,
    body: {},
  });
  assert.equal(ack.status, 201);
  const expired = await api('POST', '/api/logbook/instructions', {
    token: tokens.adminA,
    body: { title: 'Expiree', body: 'x', expires_at: new Date(Date.now() - 1000).toISOString() },
  });
  const expiredAck = await api('POST', `/api/logbook/instructions/${expired.body.id}/ack`, { token: tokens.agentA, body: {} });
  assert.equal(expiredAck.status, 409);
});

test('rondes : libre, ordre, preuves, incomplète, concurrence et CRUD', { skip }, async () => {
  const sessionId = await openSession();
  const free = await api('POST', '/api/rounds/runs/start', {
    token: tokens.agentA,
    body: { free: true, type: 'libre', site_id: ids.siteA, idempotency_key: key() },
  });
  assert.equal(free.status, 201);
  const finishedFree = await api('POST', `/api/rounds/runs/${free.body.id}/finish`, {
    token: tokens.agentA,
    body: { idempotency_key: key() },
  });
  assert.equal(finishedFree.body.status, 'terminee');

  const template = await api('POST', '/api/rounds/templates', {
    token: tokens.adminA,
    body: {
      name: 'Ronde A',
      site_id: ids.siteA,
      planned: true,
      mandatory: true,
      ordered: true,
      directed: true,
      nfc_required: true,
      checkpoints: [
        { pointeau_id: `${companyA}-pt1`, name: 'P1', required: true, sequence: 1 },
        { pointeau_id: `${companyA}-pt2`, name: 'P2', required: true, sequence: 2 },
        { pointeau_id: `${companyA}-pt-off`, name: 'Off', required: false, sequence: 3 },
      ],
    },
  });
  assert.equal(template.status, 201);
  await api('POST', '/api/rounds/assignments', {
    token: tokens.adminA,
    body: { template_id: template.body.id, agent_id: ids.agentA },
  });

  const startKey = key();
  const started = await api('POST', '/api/rounds/runs/start', {
    token: tokens.agentA,
    body: { template_id: template.body.id, site_id: ids.siteA, idempotency_key: startKey },
  });
  assert.equal(started.status, 201);
  const replay = await api('POST', '/api/rounds/runs/start', {
    token: tokens.agentA,
    body: { template_id: template.body.id, site_id: ids.siteA, idempotency_key: startKey },
  });
  assert.equal(replay.status, 200);
  assert.equal(replay.body.id, started.body.id);

  const concurrent = await Promise.all([
    api('POST', '/api/rounds/runs/start', { token: tokens.agentA, body: { template_id: template.body.id, idempotency_key: key() } }),
    api('POST', '/api/rounds/runs/start', { token: tokens.agentA, body: { template_id: template.body.id, idempotency_key: key() } }),
  ]);
  assert.equal(concurrent.filter((row) => row.status === 201).length, 0);

  const checkpoints = started.body.rules.checkpoints;
  const wrongOrder = await api('POST', `/api/rounds/runs/${started.body.id}/scan`, {
    token: tokens.agentA,
    body: { checkpoint_id: checkpoints[1].id, nfc_tag_id: '04AAAA02', nfc_source: 'browser_declared', idempotency_key: key() },
  });
  assert.equal(wrongOrder.body.code, 'sens_impose');

  const scanKey = key();
  const scan1 = await api('POST', `/api/rounds/runs/${started.body.id}/scan`, {
    token: tokens.agentA,
    body: { checkpoint_id: checkpoints[0].id, nfc_tag_id: '04AAAA01', nfc_source: 'browser_declared', idempotency_key: scanKey },
  });
  assert.equal(scan1.status, 201);
  const scanReplay = await api('POST', `/api/rounds/runs/${started.body.id}/scan`, {
    token: tokens.agentA,
    body: { checkpoint_id: checkpoints[0].id, nfc_tag_id: '04AAAA01', nfc_source: 'browser_declared', idempotency_key: scanKey },
  });
  assert.equal(scanReplay.status, 200);
  assert.equal(scanReplay.body.id, scan1.body.id);
  const doubleScan = await Promise.all([
    api('POST', `/api/rounds/runs/${started.body.id}/scan`, { token: tokens.agentA, body: { checkpoint_id: checkpoints[1].id, nfc_tag_id: '04AAAA02', nfc_source: 'browser_declared', idempotency_key: key() } }),
    api('POST', `/api/rounds/runs/${started.body.id}/scan`, { token: tokens.agentA, body: { checkpoint_id: checkpoints[1].id, nfc_tag_id: '04AAAA02', nfc_source: 'browser_declared', idempotency_key: key() } }),
  ]);
  assert.equal(doubleScan.filter((row) => row.status === 201).length, 1);

  await api('POST', `/api/rounds/templates/${template.body.id}/versions`, {
    token: tokens.adminA,
    body: { ordered: false, checkpoints: [{ pointeau_id: `${companyA}-pt1`, name: 'Nouveau', required: true }] },
  });
  const still = await prisma.roundRun.findUnique({ where: { id: started.body.id } });
  assert.equal(still.templateVersion, 1);

  const incomplete = await api('POST', `/api/rounds/runs/${started.body.id}/finish`, {
    token: tokens.agentA,
    body: { idempotency_key: key() },
  });
  assert.equal(incomplete.body.status, 'terminee');
  assert.equal(incomplete.body.complete, true);

  const crud = await api('POST', '/api/entities/RondeExecution', { token: tokens.agentA, body: { site_id: ids.siteA } });
  assert.equal(crud.status, 403);

  const foreign = await api('POST', '/api/rounds/runs/start', {
    token: tokens.agentB,
    body: { template_id: template.body.id, idempotency_key: key() },
  });
  assert.equal(foreign.status, 404);

  await closeSession(sessionId);
});

test('rondes : NFC révoqué, GPS hors zone, durée, aléatoire et audit', { skip }, async () => {
  const sessionId = await openSession();
  const template = await api('POST', '/api/rounds/templates', {
    token: tokens.adminA,
    body: {
      name: 'Contrôles',
      site_id: ids.siteA,
      nfc_required: true,
      gps_required: true,
      min_duration_seconds: 30,
      max_duration_seconds: 3600,
      random: true,
      checkpoints: [{ pointeau_id: `${companyA}-pt-off`, name: 'Off', required: true, sequence: 1 }],
    },
  });
  const started = await api('POST', '/api/rounds/runs/start', {
    token: tokens.agentA,
    body: { template_id: template.body.id, idempotency_key: key() },
  });
  assert.equal(started.status, 201);
  assert.match(started.body.rules.randomNotice, /imprévisible/);
  const revoked = await api('POST', `/api/rounds/runs/${started.body.id}/scan`, {
    token: tokens.agentA,
    body: { checkpoint_id: started.body.rules.checkpoints[0].id, nfc_tag_id: '04AAAA03', nfc_source: 'browser_declared', idempotency_key: key() },
  });
  assert.equal(revoked.body.code, 'pointeau_revoque');
  await api('POST', `/api/rounds/runs/${started.body.id}/abandon`, {
    token: tokens.agentA,
    body: { reason: 'Pointeau révoqué', idempotency_key: key() },
  });

  const gpsTemplate = await api('POST', '/api/rounds/templates', {
    token: tokens.adminA,
    body: {
      name: 'GPS',
      site_id: ids.siteA,
      gps_required: true,
      min_duration_seconds: 20,
      checkpoints: [{ pointeau_id: `${companyA}-pt1`, name: 'P1', required: true }],
    },
  });
  const gpsRun = await api('POST', '/api/rounds/runs/start', {
    token: tokens.agentA,
    body: { template_id: gpsTemplate.body.id, idempotency_key: key() },
  });
  const outside = await api('POST', `/api/rounds/runs/${gpsRun.body.id}/scan`, {
    token: tokens.agentA,
    body: {
      checkpoint_id: gpsRun.body.rules.checkpoints[0].id,
      latitude: 48.8666,
      longitude: 2.3522,
      accuracy_m: 5,
      captured_at: new Date().toISOString(),
      idempotency_key: key(),
    },
  });
  assert.equal(outside.status, 403);
  const short = await api('POST', `/api/rounds/runs/${gpsRun.body.id}/finish`, {
    token: tokens.agentA,
    body: { idempotency_key: key() },
  });
  assert.equal(short.body.code, 'ronde_trop_courte');

  const delayed = await api('POST', `/api/rounds/runs/${gpsRun.body.id}/scan`, {
    token: tokens.agentA,
    body: {
      checkpoint_id: gpsRun.body.rules.checkpoints[0].id,
      latitude: 48.8566,
      longitude: 2.3522,
      accuracy_m: 5,
      captured_at: new Date(Date.now() - 10 * 60 * 1000).toISOString(),
      offline: true,
      idempotency_key: key(),
    },
  });
  assert.equal(delayed.status, 403);
  await api('POST', `/api/rounds/runs/${gpsRun.body.id}/abandon`, {
    token: tokens.agentA,
    body: { reason: 'Fin de test', idempotency_key: key() },
  });

  process.env.PHOENIX_TEST_FAIL_AUDIT = '1';
  const auditFail = await api('POST', '/api/rounds/runs/start', {
    token: tokens.agentA,
    body: { free: true, idempotency_key: key() },
  });
  delete process.env.PHOENIX_TEST_FAIL_AUDIT;
  assert.equal(auditFail.status, 500);
  await closeSession(sessionId);
});

test('OR ne contourne pas un GPS impératif et le QR expiré est refusé', { skip }, async () => {
  await prisma.sitePolicy.update({
    where: { companyId_siteId: { companyId: companyA, siteId: ids.siteA } },
    data: { payload: { prise_de_service: { vacationRequired: false, gpsRequired: true, geofenceRequired: true, nfcRequired: true, proofLogic: 'OR', blockOutsideGeofence: true } } },
  });
  const challenge = await api('POST', '/api/clocking/challenge', {
    token: tokens.agentA,
    body: { site_id: ids.siteA, operation: 'start' },
  });
  const nfcOnly = await api('POST', '/api/clocking/start', {
    token: tokens.agentA,
    body: {
      site_id: ids.siteA,
      nfc_tag_id: '04AAAA01',
      nfc_source: 'browser_declared',
      challenge_id: challenge.body.challenge_id,
      nonce: challenge.body.nonce,
      idempotency_key: key(),
    },
  });
  assert.equal(nfcOnly.status, 403);
  await prisma.sitePolicy.update({
    where: { companyId_siteId: { companyId: companyA, siteId: ids.siteA } },
    data: { payload: { prise_de_service: { vacationRequired: false, lateThresholdMinutes: 1440 } } },
  });
});

test('rondes : incomplète, facultatif, site, société, QR, rejeu, durée et sens', { skip }, async () => {
  const sessionId = await openSession();
  const incompleteTemplate = await api('POST', '/api/rounds/templates', {
    token: tokens.adminA,
    body: {
      name: 'Incomplete',
      site_id: ids.siteA,
      nfc_required: true,
      ordered: true,
      directed: true,
      direction: 'forward',
      checkpoints: [
        { pointeau_id: `${companyA}-pt1`, name: 'P1', required: true, sequence: 1 },
        { pointeau_id: `${companyA}-pt2`, name: 'P2', required: true, sequence: 2 },
        { pointeau_id: `${companyA}-pt-off`, name: 'Facultatif', required: false, sequence: 3 },
      ],
    },
  });
  const incompleteRun = await api('POST', '/api/rounds/runs/start', {
    token: tokens.agentA,
    body: { template_id: incompleteTemplate.body.id, idempotency_key: key() },
  });
  assert.equal(incompleteRun.status, 201);
  const reverseFirst = await api('POST', `/api/rounds/runs/${incompleteRun.body.id}/scan`, {
    token: tokens.agentA,
    body: { checkpoint_id: incompleteRun.body.rules.checkpoints[1].id, nfc_tag_id: '04AAAA02', nfc_source: 'browser_declared', idempotency_key: key() },
  });
  assert.equal(reverseFirst.body.code, 'sens_impose');
  await api('POST', `/api/rounds/runs/${incompleteRun.body.id}/scan`, {
    token: tokens.agentA,
    body: { checkpoint_id: incompleteRun.body.rules.checkpoints[0].id, nfc_tag_id: '04AAAA01', nfc_source: 'browser_declared', idempotency_key: key() },
  });
  const unfinished = await api('POST', `/api/rounds/runs/${incompleteRun.body.id}/finish`, {
    token: tokens.agentA,
    body: { idempotency_key: key() },
  });
  assert.equal(unfinished.body.status, 'incomplete');
  assert.equal(unfinished.body.complete, false);

  const optionalTemplate = await api('POST', '/api/rounds/templates', {
    token: tokens.adminA,
    body: {
      name: 'Facultatif',
      site_id: ids.siteA,
      nfc_required: true,
      checkpoints: [
        { pointeau_id: `${companyA}-pt1`, name: 'P1', required: true, sequence: 1 },
        { pointeau_id: `${companyA}-pt2`, name: 'P2', required: false, sequence: 2 },
      ],
    },
  });
  const optionalRun = await api('POST', '/api/rounds/runs/start', {
    token: tokens.agentA,
    body: { template_id: optionalTemplate.body.id, idempotency_key: key() },
  });
  await api('POST', `/api/rounds/runs/${optionalRun.body.id}/scan`, {
    token: tokens.agentA,
    body: { checkpoint_id: optionalRun.body.rules.checkpoints[0].id, nfc_tag_id: '04AAAA01', nfc_source: 'browser_declared', idempotency_key: key() },
  });
  const optionalDone = await api('POST', `/api/rounds/runs/${optionalRun.body.id}/finish`, {
    token: tokens.agentA,
    body: { idempotency_key: key() },
  });
  assert.equal(optionalDone.body.status, 'terminee');

  const foreignSiteTemplate = await api('POST', '/api/rounds/templates', {
    token: tokens.adminA,
    body: {
      name: 'Autre site',
      site_id: ids.siteA,
      nfc_required: true,
      checkpoints: [{ pointeau_id: `${companyA}-pt-other-site`, name: 'Ailleurs', required: true }],
    },
  });
  const foreignSiteRun = await api('POST', '/api/rounds/runs/start', {
    token: tokens.agentA,
    body: { template_id: foreignSiteTemplate.body.id, idempotency_key: key() },
  });
  const otherSite = await api('POST', `/api/rounds/runs/${foreignSiteRun.body.id}/scan`, {
    token: tokens.agentA,
    body: { checkpoint_id: foreignSiteRun.body.rules.checkpoints[0].id, nfc_tag_id: '04AAAA04', nfc_source: 'browser_declared', idempotency_key: key() },
  });
  assert.equal(otherSite.body.code, 'pointeau_autre_site');
  await api('POST', `/api/rounds/runs/${foreignSiteRun.body.id}/abandon`, {
    token: tokens.agentA,
    body: { reason: 'Pointeau autre site', idempotency_key: key() },
  });

  const foreignCompanyTemplate = await api('POST', '/api/rounds/templates', {
    token: tokens.adminA,
    body: {
      name: 'Autre societe',
      site_id: ids.siteA,
      nfc_required: true,
      checkpoints: [{ pointeau_id: `${companyB}-pt1`, name: 'B1', required: true }],
    },
  });
  const foreignCompanyRun = await api('POST', '/api/rounds/runs/start', {
    token: tokens.agentA,
    body: { template_id: foreignCompanyTemplate.body.id, idempotency_key: key() },
  });
  const otherCompany = await api('POST', `/api/rounds/runs/${foreignCompanyRun.body.id}/scan`, {
    token: tokens.agentA,
    body: { checkpoint_id: foreignCompanyRun.body.rules.checkpoints[0].id, nfc_tag_id: '04BBBB01', nfc_source: 'browser_declared', idempotency_key: key() },
  });
  assert.equal(otherCompany.body.code, 'pointeau_autre_societe');
  await api('POST', `/api/rounds/runs/${foreignCompanyRun.body.id}/abandon`, {
    token: tokens.agentA,
    body: { reason: 'Pointeau autre société', idempotency_key: key() },
  });

  await prisma.siteQrCredential.create({
    data: {
      id: randomUUID(),
      companyId: companyA,
      siteId: ids.siteA,
      kind: 'dynamic',
      tokenHash: hashQrToken('expired-lot4'),
      status: 'active',
      expiresAt: new Date(Date.now() - 1000),
      createdBy: 'user-admin-a4',
    },
  });
  const qrTemplate = await api('POST', '/api/rounds/templates', {
    token: tokens.adminA,
    body: {
      name: 'QR',
      site_id: ids.siteA,
      qr_required: true,
      checkpoints: [{ pointeau_id: `${companyA}-pt1`, name: 'P1', required: true }],
    },
  });
  const qrRun = await api('POST', '/api/rounds/runs/start', {
    token: tokens.agentA,
    body: { template_id: qrTemplate.body.id, idempotency_key: key() },
  });
  const expiredQr = await api('POST', `/api/rounds/runs/${qrRun.body.id}/scan`, {
    token: tokens.agentA,
    body: { checkpoint_id: qrRun.body.rules.checkpoints[0].id, nfc_tag_id: '04AAAA01', nfc_source: 'browser_declared', qr_code: 'expired-lot4', idempotency_key: key() },
  });
  assert.equal(expiredQr.body.code, 'preuve_qr_expire');
  await api('POST', `/api/rounds/runs/${qrRun.body.id}/abandon`, {
    token: tokens.agentA,
    body: { reason: 'QR expire', idempotency_key: key() },
  });

  mkdirSync(join(UPLOAD_DIR, companyA), { recursive: true });
  const photoKey = `${companyA}/lot4-replay.jpg`;
  writeFileSync(join(UPLOAD_DIR, photoKey), Buffer.from([0xff, 0xd8, 0xff, 0xd9, 0x11, 0x22, 0x33]));
  const photoTemplate = await api('POST', '/api/rounds/templates', {
    token: tokens.adminA,
    body: {
      name: 'Photo',
      site_id: ids.siteA,
      photo_required: true,
      checkpoints: [
        { pointeau_id: `${companyA}-pt1`, name: 'P1', required: true, sequence: 1 },
        { pointeau_id: `${companyA}-pt2`, name: 'P2', required: true, sequence: 2 },
      ],
    },
  });
  const photoRun = await api('POST', '/api/rounds/runs/start', {
    token: tokens.agentA,
    body: { template_id: photoTemplate.body.id, idempotency_key: key() },
  });
  const photo1 = await api('POST', `/api/rounds/runs/${photoRun.body.id}/scan`, {
    token: tokens.agentA,
    body: { checkpoint_id: photoRun.body.rules.checkpoints[0].id, nfc_tag_id: '04AAAA01', nfc_source: 'browser_declared', photo_file: { storageKey: photoKey }, idempotency_key: key() },
  });
  assert.equal(photo1.status, 201);
  const replayPhoto = await api('POST', `/api/rounds/runs/${photoRun.body.id}/scan`, {
    token: tokens.agentA,
    body: { checkpoint_id: photoRun.body.rules.checkpoints[1].id, nfc_tag_id: '04AAAA02', nfc_source: 'browser_declared', photo_file: { storageKey: photoKey }, idempotency_key: key() },
  });
  assert.equal(replayPhoto.body.code, 'preuve_rejouee');
  await api('POST', `/api/rounds/runs/${photoRun.body.id}/abandon`, {
    token: tokens.agentA,
    body: { reason: 'Photo rejouee', idempotency_key: key() },
  });

  const longTemplate = await api('POST', '/api/rounds/templates', {
    token: tokens.adminA,
    body: {
      name: 'Trop longue',
      site_id: ids.siteA,
      max_duration_seconds: 1,
      checkpoints: [{ pointeau_id: `${companyA}-pt1`, name: 'P1', required: false }],
    },
  });
  const longRun = await api('POST', '/api/rounds/runs/start', {
    token: tokens.agentA,
    body: { template_id: longTemplate.body.id, idempotency_key: key() },
  });
  await new Promise((resolve) => setTimeout(resolve, 1200));
  const tooLong = await api('POST', `/api/rounds/runs/${longRun.body.id}/finish`, {
    token: tokens.agentA,
    body: { idempotency_key: key() },
  });
  assert.equal(tooLong.body.status, 'incomplete');
  assert.equal(tooLong.body.complete, false);

  const planned = await api('POST', '/api/rounds/templates', {
    token: tokens.adminA,
    body: { name: 'Planifiee', site_id: ids.siteA, planned: true, checkpoints: [{ pointeau_id: `${companyA}-pt1`, name: 'P1', required: true }] },
  });
  const unassigned = await api('POST', '/api/rounds/runs/start', {
    token: tokens.agentA,
    body: { template_id: planned.body.id, idempotency_key: key() },
  });
  assert.equal(unassigned.status, 403);
  const schedule = await api('POST', '/api/rounds/schedules', {
    token: tokens.adminA,
    body: { template_id: planned.body.id, site_id: ids.siteA, starts_at: new Date(Date.now() + 3600_000).toISOString() },
  });
  assert.equal(schedule.status, 201);
  assert.equal(schedule.body.status, 'planifiee');
  await closeSession(sessionId);
});
