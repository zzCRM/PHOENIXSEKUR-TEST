import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import express from 'express';
import { assertLocalTestDatabase } from './lib/localDbGuard.js';
import { UPLOAD_DIR } from './lib/upload.js';

const enabled = Boolean(process.env.DATABASE_URL);
const skip = enabled ? false : 'DATABASE_URL absent';

let server;
let base;
let prisma;
let signToken;
const companyA = `c3a-${randomUUID().slice(0, 8)}`;
const companyB = `c3b-${randomUUID().slice(0, 8)}`;
const tokens = {};
const ids = {};

async function api(method, path, { token, body } = {}) {
  const response = await fetch(`${base}${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = await response.json().catch(() => ({}));
  return { status: response.status, body: json };
}

function parisStamp(offsetMinutes = 0) {
  const date = new Date(Date.now() + offsetMinutes * 60 * 1000);
  const bag = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Paris',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(date).map((part) => [part.type, part.value]));
  return { date: `${bag.year}-${bag.month}-${bag.day}`, time: `${bag.hour}:${bag.minute}` };
}

async function challenge(token, extra = {}) {
  return api('POST', '/api/clocking/challenge', {
    token,
    body: { site_id: ids.siteA, mission_id: ids.missionOk, post_id: ids.postA, operation: 'start', ...extra },
  });
}

function jpegBytes() {
  return Buffer.from([0xff, 0xd8, 0xff, 0xd9, 0x00, 0x01, 0x02, 0x03]);
}

before(async () => {
  if (!enabled) return;
  assertLocalTestDatabase();
  ({ prisma } = await import('./lib/prisma.js'));
  ({ signToken } = await import('./middleware/auth.js'));
  const { authMiddleware } = await import('./middleware/auth.js');
  const { default: clockingRoutes } = await import('./routes/clocking.js');
  const { default: entityRoutes } = await import('./routes/entities.js');
  const app = express();
  app.use(express.json());
  app.use(authMiddleware);
  app.use('/api/clocking', clockingRoutes);
  app.use('/api/entities', entityRoutes);
  await new Promise((resolve) => { server = app.listen(0, resolve); });
  base = `http://127.0.0.1:${server.address().port}`;

  tokens.agentA = signToken({ id: 'user-agent-a3', email: 'agent-a@lot3.test', role: 'agent', companyId: companyA });
  tokens.adminA = signToken({ id: 'user-admin-a3', email: 'admin-a@lot3.test', role: 'admin', companyId: companyA });
  tokens.adminB = signToken({ id: 'user-admin-b3', email: 'admin-b@lot3.test', role: 'admin', companyId: companyB });
  tokens.agentB = signToken({ id: 'user-agent-b3', email: 'agent-b@lot3.test', role: 'agent', companyId: companyB });
  tokens.supervisorNoGps = signToken({ id: 'user-sup-a3', email: 'sup-a@lot3.test', role: 'supervisor', companyId: companyA });

  await prisma.company.createMany({ data: [{ id: companyA }, { id: companyB }], skipDuplicates: true });
  ids.agentA = `${companyA}-agent`;
  ids.siteA = `${companyA}-site`;
  ids.siteB = `${companyB}-site`;
  ids.postA = `${companyA}-post`;
  const windowStart = parisStamp(-20);
  const windowEnd = parisStamp(180);
  await prisma.agent.create({ data: { id: ids.agentA, companyId: companyA, data: { email: 'agent-a@lot3.test', status: 'actif', site_ids: [ids.siteA], user_id: 'user-agent-a3' } } });
  await prisma.agent.create({ data: { id: `${companyB}-agent`, companyId: companyB, data: { email: 'agent-b@lot3.test', status: 'actif', site_ids: [ids.siteB], user_id: 'user-agent-b3' } } });
  await prisma.agent.create({ data: { id: `${companyA}-sup`, companyId: companyA, data: { email: 'sup-a@lot3.test', status: 'actif', user_id: 'user-sup-a3' } } });
  await prisma.site.create({
    data: {
      id: ids.siteA,
      companyId: companyA,
      data: { name: 'Site A', agent_ids: [ids.agentA], latitude: 48.8566, longitude: 2.3522, geofence_radius: 200, nfc_tag_id: '04AABBCC' },
    },
  });
  await prisma.site.create({ data: { id: ids.siteB, companyId: companyB, data: { name: 'Site B', agent_ids: [`${companyB}-agent`], nfc_tag_id: '04DDEEFF' } } });
  await prisma.securityPost.create({ data: { id: ids.postA, companyId: companyA, siteId: ids.siteA, name: 'Poste A' } });
  await prisma.pointeau.create({
    data: { id: `${companyA}-pt`, companyId: companyA, siteId: ids.siteA, status: 'actif', tagKey: '04aabbcc', data: {} },
  });
  ids.missionOk = `${companyA}-mission`;
  await prisma.mission.create({
    data: { id: ids.missionOk, companyId: companyA, data: { site_id: ids.siteA, agent_id: ids.agentA, date: windowStart.date, start_time: windowStart.time, end_time: windowEnd.time } },
  });
  await prisma.sitePolicy.create({
    data: {
      id: `${companyA}-policy`,
      companyId: companyA,
      siteId: ids.siteA,
      payload: { prise_de_service: { vacationRequired: true, lateThresholdMinutes: 1440, gpsRequired: true, geofenceRequired: true, gpsMaxAccuracyM: 50, gpsMaxAgeSeconds: 120 } },
    },
  });
});

after(async () => {
  if (!enabled) return;
  const companies = [companyA, companyB];
  const { cleanupLot4CompanyRows } = await import('./lib/lot4TestCleanup.js');
  await cleanupLot4CompanyRows(prisma, companies);
  await prisma.serviceGpsPoint.deleteMany({ where: { companyId: { in: companies } } });
  await prisma.serviceExtension.deleteMany({ where: { companyId: { in: companies } } });
  await prisma.siteQrUsage.deleteMany({ where: { companyId: { in: companies } } });
  await prisma.siteQrCredential.deleteMany({ where: { companyId: { in: companies } } });
  await prisma.siteGeofenceHistory.deleteMany({ where: { companyId: { in: companies } } });
  await prisma.siteGeofence.deleteMany({ where: { companyId: { in: companies } } });
  await prisma.proofChallenge.deleteMany({ where: { companyId: { in: companies } } });
  await prisma.agentUserLink.deleteMany({ where: { companyId: { in: companies } } });
  await prisma.historicalRegularization.deleteMany({ where: { companyId: { in: companies } } });
  await prisma.clockingIdempotency.deleteMany({ where: { companyId: { in: companies } } });
  await prisma.serviceProof.deleteMany({ where: { companyId: { in: companies } } });
  await prisma.servicePause.deleteMany({ where: { companyId: { in: companies } } });
  await prisma.serviceCorrection.deleteMany({ where: { companyId: { in: companies } } });
  await prisma.serviceSession.deleteMany({ where: { companyId: { in: companies } } });
  await prisma.priseDeService.deleteMany({ where: { companyId: { in: companies } } });
  await prisma.pointeau.deleteMany({ where: { companyId: { in: companies } } });
  await prisma.sitePolicy.deleteMany({ where: { companyId: { in: companies } } });
  await prisma.securityPost.deleteMany({ where: { companyId: { in: companies } } });
  await prisma.mission.deleteMany({ where: { companyId: { in: companies } } });
  await prisma.site.deleteMany({ where: { companyId: { in: companies } } });
  await prisma.agent.deleteMany({ where: { companyId: { in: companies } } });
  await prisma.storedFile.deleteMany({ where: { companyId: { in: companies } } });
  await prisma.company.deleteMany({ where: { id: { in: companies } } });
  if (server) await new Promise((resolve) => server.close(resolve));
  await prisma.$disconnect();
});

function startBody(extra = {}) {
  return {
    site_id: ids.siteA,
    mission_id: ids.missionOk,
    post_id: ids.postA,
    idempotency_key: randomUUID(),
    latitude: 48.8566,
    longitude: 2.3522,
    accuracy_m: 8,
    captured_at: new Date().toISOString(),
    ...extra,
  };
}

async function closeOpen() {
  const current = await prisma.serviceSession.findFirst({ where: { companyId: companyA, agentId: ids.agentA, status: { in: ['open', 'paused', 'pending', 'derogation_pending'] } } });
  if (current) {
    await prisma.serviceSession.update({ where: { id: current.id }, data: { status: 'closed', closedAt: new Date() } });
  }
}

test('GPS intérieur confirmé, extérieur et imprécis refusés', { skip }, async () => {
  const issued = await challenge(tokens.agentA);
  const inside = await api('POST', '/api/clocking/start', {
    token: tokens.agentA,
    body: startBody({ challenge_id: issued.body.challenge_id, nonce: issued.body.nonce }),
  });
  assert.equal(inside.status, 201);
  ids.session = inside.body.id;
  await closeOpen();

  const issuedOut = await challenge(tokens.agentA);
  const outside = await api('POST', '/api/clocking/start', {
    token: tokens.agentA,
    body: startBody({ latitude: 48.8666, challenge_id: issuedOut.body.challenge_id, nonce: issuedOut.body.nonce }),
  });
  assert.equal(outside.body.code, 'hors_perimetre');

  const issuedBad = await challenge(tokens.agentA);
  const imprecise = await api('POST', '/api/clocking/start', {
    token: tokens.agentA,
    body: startBody({ accuracy_m: 120, challenge_id: issuedBad.body.challenge_id, nonce: issuedBad.body.nonce }),
  });
  assert.equal(imprecise.body.code, 'preuve_gps_imprecise');
});

test('position obsolète, coordonnées invalides et incertitude refusées', { skip }, async () => {
  const staleChallenge = await challenge(tokens.agentA);
  const stale = await api('POST', '/api/clocking/start', {
    token: tokens.agentA,
    body: startBody({
      captured_at: new Date(Date.now() - 10 * 60 * 1000).toISOString(),
      challenge_id: staleChallenge.body.challenge_id,
      nonce: staleChallenge.body.nonce,
    }),
  });
  assert.equal(stale.body.code, 'preuve_gps_obsolete');

  const invalidChallenge = await challenge(tokens.agentA);
  const invalid = await api('POST', '/api/clocking/start', {
    token: tokens.agentA,
    body: startBody({ latitude: 120, challenge_id: invalidChallenge.body.challenge_id, nonce: invalidChallenge.body.nonce }),
  });
  assert.equal(invalid.body.code, 'preuve_gps_invalide');

  const uncertainChallenge = await challenge(tokens.agentA);
  const uncertain = await api('POST', '/api/clocking/start', {
    token: tokens.agentA,
    body: startBody({
      latitude: 48.8583,
      accuracy_m: 40,
      challenge_id: uncertainChallenge.body.challenge_id,
      nonce: uncertainChallenge.body.nonce,
    }),
  });
  assert.equal(uncertain.body.code, 'preuve_gps_incertaine');
});

test('polygone invalide refusé à l’enregistrement', { skip }, async () => {
  const result = await api('POST', `/api/clocking/sites/${ids.siteA}/geofence`, {
    token: tokens.adminA,
    body: { kind: 'polygon', polygon: [{ lat: 0, lng: 0 }, { lat: 1, lng: 1 }, { lat: 0, lng: 1 }, { lat: 1, lng: 0 }] },
  });
  assert.equal(result.status, 400);
});

test('NFC valide, manuel, autre site et pointeau désactivé', { skip }, async () => {
  await prisma.sitePolicy.update({
    where: { companyId_siteId: { companyId: companyA, siteId: ids.siteA } },
    data: { payload: { prise_de_service: { vacationRequired: true, lateThresholdMinutes: 1440, nfcRequired: true } } },
  });
  const okChallenge = await challenge(tokens.agentA);
  const ok = await api('POST', '/api/clocking/start', {
    token: tokens.agentA,
    body: startBody({ nfc_tag_id: '04AABBCC', nfc_source: 'browser_declared', challenge_id: okChallenge.body.challenge_id, nonce: okChallenge.body.nonce }),
  });
  assert.equal(ok.status, 201);
  await closeOpen();

  const manualChallenge = await challenge(tokens.agentA);
  const manual = await api('POST', '/api/clocking/start', {
    token: tokens.agentA,
    body: startBody({ nfc_tag_id: '04AABBCC', nfc_source: 'manual', challenge_id: manualChallenge.body.challenge_id, nonce: manualChallenge.body.nonce }),
  });
  assert.equal(manual.body.code, 'preuve_nfc_manuelle');

  const siteA2 = `${companyA}-site-nfc`;
  await prisma.site.create({ data: { id: siteA2, companyId: companyA, data: { name: 'Site NFC 2', agent_ids: [ids.agentA] } } });
  await prisma.pointeau.create({
    data: { id: `${companyA}-pt2`, companyId: companyA, siteId: siteA2, status: 'actif', tagKey: '04ddeeff', data: {} },
  });
  const otherChallenge = await challenge(tokens.agentA);
  const other = await api('POST', '/api/clocking/start', {
    token: tokens.agentA,
    body: startBody({ nfc_tag_id: '04DDEEFF', nfc_source: 'browser_declared', challenge_id: otherChallenge.body.challenge_id, nonce: otherChallenge.body.nonce }),
  });
  assert.equal(other.body.code, 'preuve_nfc_autre_site');

  await prisma.pointeau.update({ where: { id: `${companyA}-pt` }, data: { status: 'inactif' } });
  const inactiveChallenge = await challenge(tokens.agentA);
  const inactive = await api('POST', '/api/clocking/start', {
    token: tokens.agentA,
    body: startBody({ nfc_tag_id: '04AABBCC', nfc_source: 'browser_declared', challenge_id: inactiveChallenge.body.challenge_id, nonce: inactiveChallenge.body.nonce }),
  });
  assert.equal(inactive.body.code, 'preuve_nfc_inactif');
  await prisma.pointeau.update({ where: { id: `${companyA}-pt` }, data: { status: 'actif' } });

  const replayOkChallenge = await challenge(tokens.agentA);
  const replayOk = await api('POST', '/api/clocking/start', {
    token: tokens.agentA,
    body: startBody({ nfc_tag_id: '04AABBCC', nfc_source: 'browser_declared', challenge_id: replayOkChallenge.body.challenge_id, nonce: replayOkChallenge.body.nonce }),
  });
  assert.equal(replayOk.status, 201);
  await closeOpen();
  const nfcReplay = await api('POST', '/api/clocking/start', {
    token: tokens.agentA,
    body: startBody({
      nfc_tag_id: '04AABBCC',
      nfc_source: 'browser_declared',
      challenge_id: replayOkChallenge.body.challenge_id,
      nonce: replayOkChallenge.body.nonce,
      idempotency_key: randomUUID(),
    }),
  });
  assert.equal(nfcReplay.body.code, 'challenge_rejoue');
});

test('QR valide, révoqué, expiré, autre site et challenge rejoué', { skip }, async () => {
  await prisma.sitePolicy.update({
    where: { companyId_siteId: { companyId: companyA, siteId: ids.siteA } },
    data: { payload: { prise_de_service: { vacationRequired: true, lateThresholdMinutes: 1440, qrRequired: true } } },
  });
  const issued = await api('POST', `/api/clocking/sites/${ids.siteA}/qr`, { token: tokens.adminA, body: { kind: 'static' } });
  assert.equal(issued.status, 201);
  const okChallenge = await challenge(tokens.agentA);
  const ok = await api('POST', '/api/clocking/start', {
    token: tokens.agentA,
    body: startBody({ qr_code: issued.body.token, challenge_id: okChallenge.body.challenge_id, nonce: okChallenge.body.nonce }),
  });
  assert.equal(ok.status, 201);
  await closeOpen();
  const replay = await api('POST', '/api/clocking/start', {
    token: tokens.agentA,
    body: startBody({ qr_code: issued.body.token, challenge_id: okChallenge.body.challenge_id, nonce: okChallenge.body.nonce, idempotency_key: randomUUID() }),
  });
  assert.equal(replay.body.code, 'challenge_rejoue');

  await api('POST', `/api/clocking/qr/${issued.body.id}/revoke`, { token: tokens.adminA, body: {} });
  const revokedChallenge = await challenge(tokens.agentA);
  const revoked = await api('POST', '/api/clocking/start', {
    token: tokens.agentA,
    body: startBody({ qr_code: issued.body.token, challenge_id: revokedChallenge.body.challenge_id, nonce: revokedChallenge.body.nonce }),
  });
  assert.equal(revoked.body.code, 'preuve_qr_revoque');

  const dynamic = await api('POST', `/api/clocking/sites/${ids.siteA}/qr`, { token: tokens.adminA, body: { kind: 'dynamic', ttl_seconds: 1 } });
  await prisma.siteQrCredential.update({ where: { id: dynamic.body.id }, data: { expiresAt: new Date(Date.now() - 1000) } });
  const expiredChallenge = await challenge(tokens.agentA);
  const expired = await api('POST', '/api/clocking/start', {
    token: tokens.agentA,
    body: startBody({ qr_code: dynamic.body.token, challenge_id: expiredChallenge.body.challenge_id, nonce: expiredChallenge.body.nonce }),
  });
  assert.equal(expired.body.code, 'preuve_qr_expire');

  const foreign = await api('POST', `/api/clocking/sites/${ids.siteB}/qr`, { token: tokens.adminB, body: { kind: 'static' } });
  const foreignChallenge = await challenge(tokens.agentA);
  const otherSite = await api('POST', '/api/clocking/start', {
    token: tokens.agentA,
    body: startBody({ qr_code: foreign.body.token, challenge_id: foreignChallenge.body.challenge_id, nonce: foreignChallenge.body.nonce }),
  });
  assert.equal(otherSite.body.code, 'preuve_qr_invalide');
});

test('photo valide, autre agent, réutilisée et non conforme', { skip }, async () => {
  await prisma.sitePolicy.update({
    where: { companyId_siteId: { companyId: companyA, siteId: ids.siteA } },
    data: { payload: { prise_de_service: { vacationRequired: true, lateThresholdMinutes: 1440, photoRequired: true } } },
  });
  const dir = join(UPLOAD_DIR, companyA);
  mkdirSync(dir, { recursive: true });
  const key = `${companyA}/preuve-${randomUUID()}.jpg`;
  writeFileSync(join(UPLOAD_DIR, key), jpegBytes());
  await prisma.storedFile.create({
    data: { id: randomUUID(), companyId: companyA, storageKey: key, mime: 'image/jpeg', uploadedById: 'user-agent-a3', ownerStatus: 'owned' },
  });
  const okChallenge = await challenge(tokens.agentA);
  const ok = await api('POST', '/api/clocking/start', {
    token: tokens.agentA,
    body: startBody({ photo_url: `/uploads/${key}`, challenge_id: okChallenge.body.challenge_id, nonce: okChallenge.body.nonce }),
  });
  assert.equal(ok.status, 201);
  await closeOpen();

  const reuseChallenge = await challenge(tokens.agentA);
  const reused = await api('POST', '/api/clocking/start', {
    token: tokens.agentA,
    body: startBody({ photo_url: `/uploads/${key}`, challenge_id: reuseChallenge.body.challenge_id, nonce: reuseChallenge.body.nonce }),
  });
  assert.equal(reused.body.code, 'preuve_photo_reutilisee');

  const otherKey = `${companyA}/autre-${randomUUID()}.jpg`;
  writeFileSync(join(UPLOAD_DIR, otherKey), jpegBytes());
  await prisma.storedFile.create({
    data: { id: randomUUID(), companyId: companyA, storageKey: otherKey, mime: 'image/jpeg', uploadedById: 'someone-else', ownerStatus: 'owned' },
  });
  const otherChallenge = await challenge(tokens.agentA);
  const other = await api('POST', '/api/clocking/start', {
    token: tokens.agentA,
    body: startBody({ photo_url: `/uploads/${otherKey}`, challenge_id: otherChallenge.body.challenge_id, nonce: otherChallenge.body.nonce }),
  });
  assert.equal(other.status, 403);

  const badKey = `${companyA}/bad-${randomUUID()}.jpg`;
  writeFileSync(join(UPLOAD_DIR, badKey), Buffer.from('not-an-image'));
  await prisma.storedFile.create({
    data: { id: randomUUID(), companyId: companyA, storageKey: badKey, mime: 'image/jpeg', uploadedById: 'user-agent-a3', ownerStatus: 'owned' },
  });
  const badChallenge = await challenge(tokens.agentA);
  const bad = await api('POST', '/api/clocking/start', {
    token: tokens.agentA,
    body: startBody({ photo_url: `/uploads/${badKey}`, challenge_id: badChallenge.body.challenge_id, nonce: badChallenge.body.nonce }),
  });
  assert.equal(bad.body.code, 'preuve_photo_non_conforme');
});

test('combinaisons AND/OR, preuve manquante, mode libre et CRUD', { skip }, async () => {
  await prisma.sitePolicy.update({
    where: { companyId_siteId: { companyId: companyA, siteId: ids.siteA } },
    data: { payload: { prise_de_service: { vacationRequired: true, lateThresholdMinutes: 1440, gpsRequired: true, nfcRequired: true, geofenceRequired: true, proofLogic: 'AND' } } },
  });
  const missingChallenge = await challenge(tokens.agentA);
  const missing = await api('POST', '/api/clocking/start', {
    token: tokens.agentA,
    body: startBody({ challenge_id: missingChallenge.body.challenge_id, nonce: missingChallenge.body.nonce }),
  });
  assert.equal(missing.status, 403);

  const okChallenge = await challenge(tokens.agentA);
  const ok = await api('POST', '/api/clocking/start', {
    token: tokens.agentA,
    body: startBody({ nfc_tag_id: '04AABBCC', nfc_source: 'browser_declared', challenge_id: okChallenge.body.challenge_id, nonce: okChallenge.body.nonce }),
  });
  assert.equal(ok.status, 201);
  ids.session = ok.body.id;

  const crud = await api('POST', '/api/entities/PriseDeService', { token: tokens.agentA, body: { site_id: ids.siteA } });
  assert.equal(crud.status, 403);

  const pause = await api('POST', `/api/clocking/${ids.session}/pause/start`, { token: tokens.agentA, body: { idempotency_key: randomUUID() } });
  assert.equal(pause.status, 200);
  await api('POST', `/api/clocking/${ids.session}/pause/end`, { token: tokens.agentA, body: { idempotency_key: randomUUID() } });
  const ended = await api('POST', `/api/clocking/${ids.session}/end`, { token: tokens.agentA, body: { idempotency_key: randomUUID() } });
  assert.equal(ended.status, 200);
});

test('suivi GPS pendant service, hors service, pause, différé et consultation', { skip }, async () => {
  await prisma.sitePolicy.update({
    where: { companyId_siteId: { companyId: companyA, siteId: ids.siteA } },
    data: { payload: { prise_de_service: { vacationRequired: true, lateThresholdMinutes: 1440, gpsTrackingEnabled: true, gpsDuringPause: false } } },
  });
  const started = await api('POST', '/api/clocking/start', { token: tokens.agentA, body: startBody() });
  assert.equal(started.status, 201);
  ids.session = started.body.id;
  const point = await api('POST', `/api/clocking/${ids.session}/positions`, {
    token: tokens.agentA,
    body: { latitude: 48.8566, longitude: 2.3522, accuracy_m: 6, captured_at: new Date().toISOString() },
  });
  assert.equal(point.status, 201);

  await api('POST', `/api/clocking/${ids.session}/pause/start`, { token: tokens.agentA, body: { idempotency_key: randomUUID() } });
  const duringPause = await api('POST', `/api/clocking/${ids.session}/positions`, {
    token: tokens.agentA,
    body: { latitude: 48.8566, longitude: 2.3522, accuracy_m: 6, captured_at: new Date().toISOString() },
  });
  assert.equal(duringPause.body.code, 'suivi_pause_interdit');
  await api('POST', `/api/clocking/${ids.session}/pause/end`, { token: tokens.agentA, body: { idempotency_key: randomUUID() } });

  const denied = await api('GET', `/api/clocking/${ids.session}/positions/last`, { token: tokens.supervisorNoGps });
  assert.equal(denied.status, 403);
  const allowed = await api('GET', `/api/clocking/${ids.session}/positions/last`, { token: tokens.adminA });
  assert.equal(allowed.status, 200);
  assert.equal(allowed.body.latitude, 48.8566);

  const capturedDuring = new Date().toISOString();
  await api('POST', `/api/clocking/${ids.session}/end`, { token: tokens.agentA, body: { idempotency_key: randomUUID() } });
  const delayed = await api('POST', `/api/clocking/${ids.session}/positions`, {
    token: tokens.agentA,
    body: { latitude: 48.8567, longitude: 2.3522, accuracy_m: 6, captured_at: capturedDuring },
  });
  assert.equal(delayed.status, 201);
  assert.equal(delayed.body.delayed, true);

  const outside = await api('POST', `/api/clocking/${ids.session}/positions`, {
    token: tokens.agentA,
    body: { latitude: 48.8567, longitude: 2.3522, accuracy_m: 6, captured_at: new Date(Date.now() + 60_000).toISOString() },
  });
  assert.equal(outside.body.code, 'suivi_hors_service');
});

test('prolongation, expiration pending, dérogation et audit', { skip }, async () => {
  await prisma.sitePolicy.update({
    where: { companyId_siteId: { companyId: companyA, siteId: ids.siteA } },
    data: { payload: { prise_de_service: { vacationRequired: true, lateThresholdMinutes: 1440, offlinePendingAllowed: true, pendingTtlMinutes: 30, derogationAllowed: true } } },
  });
  const pending = await api('POST', '/api/clocking/start', { token: tokens.agentA, body: startBody({ offline: true }) });
  assert.equal(pending.body.status, 'pending');
  assert.equal(pending.body.confirmed, false);
  await prisma.serviceSession.update({ where: { id: pending.body.id }, data: { pendingExpiresAt: new Date(Date.now() - 1000) } });
  const current = await api('GET', '/api/clocking/current', { token: tokens.agentA });
  assert.equal(current.body, null);
  const expired = await prisma.serviceSession.findUnique({ where: { id: pending.body.id } });
  assert.equal(expired.status, 'refused');

  const started = await api('POST', '/api/clocking/start', { token: tokens.agentA, body: startBody() });
  const extended = await api('POST', `/api/clocking/${started.body.id}/extend`, {
    token: tokens.agentA,
    body: { reason: 'Vacation prolongée', planned_end_at: new Date(Date.now() + 3600_000).toISOString(), idempotency_key: randomUUID() },
  });
  assert.equal(extended.status, 200);

  process.env.PHOENIX_TEST_FAIL_AUDIT = '1';
  const failed = await api('POST', `/api/clocking/${started.body.id}/extend`, {
    token: tokens.agentA,
    body: { reason: 'Encore', planned_end_at: new Date(Date.now() + 7200_000).toISOString(), idempotency_key: randomUUID() },
  });
  delete process.env.PHOENIX_TEST_FAIL_AUDIT;
  assert.equal(failed.status, 500);
  await api('POST', `/api/clocking/${started.body.id}/end`, { token: tokens.agentA, body: { idempotency_key: randomUUID() } });
});

test('accès interentreprises et régularisation historique', { skip }, async () => {
  const foreign = await api('POST', `/api/clocking/sites/${ids.siteA}/qr`, { token: tokens.adminB, body: { kind: 'static' } });
  assert.equal(foreign.status, 403);
  const priseId = `${companyA}-hist`;
  await prisma.priseDeService.create({
    data: { id: priseId, companyId: companyA, data: { agent_id: ids.agentA, site_id: ids.siteA, status: 'en_service' } },
  });
  const blocked = await api('POST', '/api/clocking/start', { token: tokens.agentA, body: startBody() });
  assert.equal(blocked.body.code, 'service_historique_ouvert');
  const regularized = await api('POST', `/api/clocking/historical/${priseId}/regularize`, {
    token: tokens.adminA,
    body: { reason: 'Ancien service clos administrativement' },
  });
  assert.equal(regularized.status, 200);
});

test('GPS limite, NFC autre société, QR autre site, photo autre société et expirée', { skip }, async () => {
  await prisma.sitePolicy.update({
    where: { companyId_siteId: { companyId: companyA, siteId: ids.siteA } },
    data: { payload: { prise_de_service: { vacationRequired: true, lateThresholdMinutes: 1440, gpsRequired: true, geofenceRequired: true, gpsRadiusM: 0.2, gpsMaxAccuracyM: 5 } } },
  });
  const boundaryChallenge = await challenge(tokens.agentA);
  const boundary = await api('POST', '/api/clocking/start', {
    token: tokens.agentA,
    body: startBody({ accuracy_m: 1, challenge_id: boundaryChallenge.body.challenge_id, nonce: boundaryChallenge.body.nonce }),
  });
  assert.equal(boundary.body.code, 'preuve_gps_incertaine');

  await prisma.sitePolicy.update({
    where: { companyId_siteId: { companyId: companyA, siteId: ids.siteA } },
    data: { payload: { prise_de_service: { vacationRequired: true, lateThresholdMinutes: 1440, nfcRequired: true } } },
  });
  await prisma.pointeau.create({
    data: { id: `${companyB}-pt`, companyId: companyB, siteId: ids.siteB, status: 'actif', tagKey: '04ffffff', data: {} },
  });
  const foreignNfcChallenge = await challenge(tokens.agentA);
  const foreignNfc = await api('POST', '/api/clocking/start', {
    token: tokens.agentA,
    body: startBody({ nfc_tag_id: '04FFFFFF', nfc_source: 'browser_declared', challenge_id: foreignNfcChallenge.body.challenge_id, nonce: foreignNfcChallenge.body.nonce }),
  });
  assert.equal(foreignNfc.status, 403);

  const siteA2 = `${companyA}-site2`;
  await prisma.site.create({ data: { id: siteA2, companyId: companyA, data: { name: 'Site A2', agent_ids: [ids.agentA] } } });
  const otherQr = await api('POST', `/api/clocking/sites/${siteA2}/qr`, { token: tokens.adminA, body: { kind: 'static' } });
  await prisma.sitePolicy.update({
    where: { companyId_siteId: { companyId: companyA, siteId: ids.siteA } },
    data: { payload: { prise_de_service: { vacationRequired: true, lateThresholdMinutes: 1440, qrRequired: true } } },
  });
  const otherQrChallenge = await challenge(tokens.agentA);
  const otherQrStart = await api('POST', '/api/clocking/start', {
    token: tokens.agentA,
    body: startBody({ qr_code: otherQr.body.token, challenge_id: otherQrChallenge.body.challenge_id, nonce: otherQrChallenge.body.nonce }),
  });
  assert.equal(otherQrStart.body.code, 'preuve_qr_autre_site');

  await prisma.sitePolicy.update({
    where: { companyId_siteId: { companyId: companyA, siteId: ids.siteA } },
    data: { payload: { prise_de_service: { vacationRequired: true, lateThresholdMinutes: 1440, photoRequired: true } } },
  });
  const foreignKey = `${companyB}/preuve-${randomUUID()}.jpg`;
  mkdirSync(join(UPLOAD_DIR, companyB), { recursive: true });
  writeFileSync(join(UPLOAD_DIR, foreignKey), jpegBytes());
  await prisma.storedFile.create({
    data: { id: randomUUID(), companyId: companyB, storageKey: foreignKey, mime: 'image/jpeg', uploadedById: 'user-agent-b3', ownerStatus: 'owned' },
  });
  const foreignPhotoChallenge = await challenge(tokens.agentA);
  const foreignPhoto = await api('POST', '/api/clocking/start', {
    token: tokens.agentA,
    body: startBody({ photo_url: `/uploads/${foreignKey}`, challenge_id: foreignPhotoChallenge.body.challenge_id, nonce: foreignPhotoChallenge.body.nonce }),
  });
  assert.equal(foreignPhoto.status, 403);

  const staleKey = `${companyA}/stale-${randomUUID()}.jpg`;
  writeFileSync(join(UPLOAD_DIR, staleKey), jpegBytes());
  await prisma.storedFile.create({
    data: {
      id: randomUUID(),
      companyId: companyA,
      storageKey: staleKey,
      mime: 'image/jpeg',
      uploadedById: 'user-agent-a3',
      ownerStatus: 'owned',
      createdAt: new Date(Date.now() - 20 * 60 * 1000),
    },
  });
  const stalePhotoChallenge = await challenge(tokens.agentA);
  const stalePhoto = await api('POST', '/api/clocking/start', {
    token: tokens.agentA,
    body: startBody({ photo_url: `/uploads/${staleKey}`, challenge_id: stalePhotoChallenge.body.challenge_id, nonce: stalePhotoChallenge.body.nonce }),
  });
  assert.equal(stalePhoto.body.code, 'preuve_photo_obsolete');
});

test('combinaisons GPS+QR, GPS+NFC+photo, OR, mode libre, dérogation, concurrence et audit', { skip }, async () => {
  const issued = await api('POST', `/api/clocking/sites/${ids.siteA}/qr`, { token: tokens.adminA, body: { kind: 'static' } });
  await prisma.sitePolicy.update({
    where: { companyId_siteId: { companyId: companyA, siteId: ids.siteA } },
    data: { payload: { prise_de_service: { vacationRequired: true, lateThresholdMinutes: 1440, gpsRequired: true, qrRequired: true, geofenceRequired: true } } },
  });
  const gpsQrChallenge = await challenge(tokens.agentA);
  const gpsQr = await api('POST', '/api/clocking/start', {
    token: tokens.agentA,
    body: startBody({ qr_code: issued.body.token, challenge_id: gpsQrChallenge.body.challenge_id, nonce: gpsQrChallenge.body.nonce }),
  });
  assert.equal(gpsQr.status, 201);
  await closeOpen();

  const photoKey = `${companyA}/combo-${randomUUID()}.jpg`;
  mkdirSync(join(UPLOAD_DIR, companyA), { recursive: true });
  writeFileSync(join(UPLOAD_DIR, photoKey), Buffer.from([0xff, 0xd8, 0xff, 0xd9, 0x11, 0x22, 0x33]));
  await prisma.storedFile.create({
    data: { id: randomUUID(), companyId: companyA, storageKey: photoKey, mime: 'image/jpeg', uploadedById: 'user-agent-a3', ownerStatus: 'owned' },
  });
  await prisma.sitePolicy.update({
    where: { companyId_siteId: { companyId: companyA, siteId: ids.siteA } },
    data: { payload: { prise_de_service: { vacationRequired: true, lateThresholdMinutes: 1440, gpsRequired: true, nfcRequired: true, photoRequired: true, geofenceRequired: true } } },
  });
  const comboChallenge = await challenge(tokens.agentA);
  const combo = await api('POST', '/api/clocking/start', {
    token: tokens.agentA,
    body: startBody({
      nfc_tag_id: '04AABBCC',
      nfc_source: 'browser_declared',
      photo_url: `/uploads/${photoKey}`,
      challenge_id: comboChallenge.body.challenge_id,
      nonce: comboChallenge.body.nonce,
    }),
  });
  assert.equal(combo.status, 201);
  await closeOpen();

  await prisma.sitePolicy.update({
    where: { companyId_siteId: { companyId: companyA, siteId: ids.siteA } },
    data: { payload: { prise_de_service: { vacationRequired: true, lateThresholdMinutes: 1440, gpsRequired: true, nfcRequired: true, proofLogic: 'OR', geofenceRequired: true } } },
  });
  const orChallenge = await challenge(tokens.agentA);
  const orStart = await api('POST', '/api/clocking/start', {
    token: tokens.agentA,
    body: startBody({ challenge_id: orChallenge.body.challenge_id, nonce: orChallenge.body.nonce }),
  });
  assert.equal(orStart.status, 201);
  await closeOpen();

  await prisma.sitePolicy.update({
    where: { companyId_siteId: { companyId: companyA, siteId: ids.siteA } },
    data: { payload: { prise_de_service: { vacationRequired: true, lateThresholdMinutes: 1440, freeMode: true, gpsRequired: true, geofenceRequired: true, mandatory: { gpsRequired: true } } } },
  });
  const freeChallenge = await challenge(tokens.agentA);
  const freeMissing = await api('POST', '/api/clocking/start', {
    token: tokens.agentA,
    body: startBody({ latitude: undefined, longitude: undefined, challenge_id: freeChallenge.body.challenge_id, nonce: freeChallenge.body.nonce }),
  });
  assert.equal(freeMissing.status, 403);

  await prisma.sitePolicy.update({
    where: { companyId_siteId: { companyId: companyA, siteId: ids.siteA } },
    data: { payload: { prise_de_service: { vacationRequired: true, lateThresholdMinutes: 1440, gpsRequired: true, geofenceRequired: true, derogationAllowed: false } } },
  });
  const refusedChallenge = await challenge(tokens.agentA);
  const refused = await api('POST', '/api/clocking/start', {
    token: tokens.agentA,
    body: startBody({
      latitude: 48.8666,
      request_derogation: true,
      reason: 'Besoin',
      challenge_id: refusedChallenge.body.challenge_id,
      nonce: refusedChallenge.body.nonce,
    }),
  });
  assert.equal(refused.body.code, 'derogation_interdite');

  await prisma.sitePolicy.update({
    where: { companyId_siteId: { companyId: companyA, siteId: ids.siteA } },
    data: { payload: { prise_de_service: { vacationRequired: true, lateThresholdMinutes: 1440, gpsRequired: true, geofenceRequired: true, derogationAllowed: true } } },
  });
  const allowedChallenge = await challenge(tokens.agentA);
  const allowed = await api('POST', '/api/clocking/start', {
    token: tokens.agentA,
    body: startBody({
      latitude: 48.8666,
      request_derogation: true,
      reason: 'Périmètre temporaire',
      challenge_id: allowedChallenge.body.challenge_id,
      nonce: allowedChallenge.body.nonce,
    }),
  });
  assert.equal(allowed.status, 202);
  assert.equal(allowed.body.status, 'derogation_pending');
  await closeOpen();

  await prisma.sitePolicy.update({
    where: { companyId_siteId: { companyId: companyA, siteId: ids.siteA } },
    data: { payload: { prise_de_service: { vacationRequired: true, lateThresholdMinutes: 1440 } } },
  });
  const key = randomUUID();
  const first = await api('POST', '/api/clocking/start', { token: tokens.agentA, body: startBody({ idempotency_key: key }) });
  const second = await api('POST', '/api/clocking/start', { token: tokens.agentA, body: startBody({ idempotency_key: key }) });
  assert.equal(first.status, 201);
  assert.equal(second.body.id, first.body.id);
  await closeOpen();

  const concurrent = await Promise.all([
    api('POST', '/api/clocking/start', { token: tokens.agentA, body: startBody() }),
    api('POST', '/api/clocking/start', { token: tokens.agentA, body: startBody() }),
  ]);
  assert.equal(concurrent.filter((row) => row.status === 201).length, 1);
  await closeOpen();

  process.env.PHOENIX_TEST_FAIL_AUDIT = '1';
  const auditFail = await api('POST', '/api/clocking/start', { token: tokens.agentA, body: startBody() });
  delete process.env.PHOENIX_TEST_FAIL_AUDIT;
  assert.equal(auditFail.status, 500);
  const leftover = await prisma.serviceSession.findFirst({ where: { companyId: companyA, agentId: ids.agentA, status: { in: ['open', 'pending'] } } });
  assert.equal(leftover, null);
});

test('suivi GPS : sortie, obsolescence et pause autorisée', { skip }, async () => {
  await prisma.sitePolicy.update({
    where: { companyId_siteId: { companyId: companyA, siteId: ids.siteA } },
    data: { payload: { prise_de_service: { vacationRequired: true, lateThresholdMinutes: 1440, gpsTrackingEnabled: true, gpsDuringPause: true, gpsStaleSeconds: 30, gpsRadiusM: 50 } } },
  });
  const started = await api('POST', '/api/clocking/start', { token: tokens.agentA, body: startBody() });
  assert.equal(started.status, 201);
  const exit = await api('POST', `/api/clocking/${started.body.id}/positions`, {
    token: tokens.agentA,
    body: { latitude: 48.8666, longitude: 2.3522, accuracy_m: 6, captured_at: new Date().toISOString() },
  });
  assert.equal(exit.body.exit, true);
  const stale = await api('POST', `/api/clocking/${started.body.id}/positions`, {
    token: tokens.agentA,
    body: { latitude: 48.8566, longitude: 2.3522, accuracy_m: 6, captured_at: new Date(Date.now() - 120_000).toISOString() },
  });
  assert.equal(stale.body.status, 'stale');
  await api('POST', `/api/clocking/${started.body.id}/pause/start`, { token: tokens.agentA, body: { idempotency_key: randomUUID() } });
  const duringPause = await api('POST', `/api/clocking/${started.body.id}/positions`, {
    token: tokens.agentA,
    body: { latitude: 48.8566, longitude: 2.3522, accuracy_m: 6, captured_at: new Date().toISOString() },
  });
  assert.equal(duringPause.status, 201);
  await api('POST', `/api/clocking/${started.body.id}/pause/end`, { token: tokens.agentA, body: { idempotency_key: randomUUID() } });
  await api('POST', `/api/clocking/${started.body.id}/end`, { token: tokens.agentA, body: { idempotency_key: randomUUID() } });
});
