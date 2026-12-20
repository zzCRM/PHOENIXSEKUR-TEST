import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import bcrypt from 'bcryptjs';
import express from 'express';
import { assertLocalTestDatabase } from './lib/localDbGuard.js';

const enabled = Boolean(process.env.DATABASE_URL);
const skip = enabled ? false : 'DATABASE_URL absent';

let server;
let base;
let prisma;
let signToken;
const companyA = `c5a-${randomUUID().slice(0, 8)}`;
const companyB = `c5b-${randomUUID().slice(0, 8)}`;
const tokens = {};
const ids = {};
const password = 'Lot5LocalTest!';

async function api(method, path, { token, body } = {}) {
  const response = await fetch(`${base}${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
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
  const { default: mobileRoutes } = await import('./routes/mobile.js');
  const { default: clockingRoutes } = await import('./routes/clocking.js');
  const { default: roundRoutes } = await import('./routes/rounds.js');
  const { default: logbookRoutes } = await import('./routes/logbook.js');
  const { default: entityRoutes } = await import('./routes/entities.js');
  const app = express();
  app.use(express.json());
  app.use(authMiddleware);
  app.use('/api/mobile', mobileRoutes);
  app.use('/api/clocking', clockingRoutes);
  app.use('/api/rounds', roundRoutes);
  app.use('/api/logbook', logbookRoutes);
  app.use('/api/entities', entityRoutes);
  await new Promise((resolve) => { server = app.listen(0, resolve); });
  base = `http://127.0.0.1:${server.address().port}`;

  await prisma.company.createMany({ data: [{ id: companyA }, { id: companyB }], skipDuplicates: true });
  const passwordHash = await bcrypt.hash(password, 10);
  ids.userA = `user-agent-a5-${companyA}`;
  ids.userB = `user-agent-b5-${companyB}`;
  ids.adminA = `user-admin-a5-${companyA}`;
  await prisma.user.create({ data: { id: ids.userA, email: `agent-a-${companyA}@lot5.test`, passwordHash, role: 'agent', companyId: companyA } });
  await prisma.user.create({ data: { id: ids.userB, email: `agent-b-${companyB}@lot5.test`, passwordHash, role: 'agent', companyId: companyB } });
  await prisma.user.create({ data: { id: ids.adminA, email: `admin-a-${companyA}@lot5.test`, passwordHash, role: 'admin', companyId: companyA } });

  ids.agentA = `${companyA}-agent`;
  ids.siteA = `${companyA}-site`;
  ids.siteB = `${companyB}-site`;
  await prisma.agent.create({ data: { id: ids.agentA, companyId: companyA, data: { email: `agent-a-${companyA}@lot5.test`, status: 'actif', site_ids: [ids.siteA], user_id: ids.userA } } });
  await prisma.agent.create({ data: { id: `${companyB}-agent`, companyId: companyB, data: { email: `agent-b-${companyB}@lot5.test`, status: 'actif', user_id: ids.userB } } });
  await prisma.agentUserLink.create({ data: { id: randomUUID(), companyId: companyA, userId: ids.userA, agentId: ids.agentA, linkedBy: ids.adminA } });
  await prisma.agentUserLink.create({ data: { id: randomUUID(), companyId: companyB, userId: ids.userB, agentId: `${companyB}-agent`, linkedBy: ids.userB } });
  await prisma.site.create({ data: { id: ids.siteA, companyId: companyA, data: { name: 'Site A', agent_ids: [ids.agentA], latitude: 48.8566, longitude: 2.3522, geofence_radius: 200 } } });
  await prisma.site.create({ data: { id: ids.siteB, companyId: companyB, data: { name: 'Site B' } } });
  await prisma.pointeau.create({ data: { id: `${companyA}-pt1`, companyId: companyA, siteId: ids.siteA, status: 'actif', tagKey: '04aaaa01', data: { name: 'P1' } } });
  await prisma.sitePolicy.create({
    data: {
      id: `${companyA}-policy`,
      companyId: companyA,
      siteId: ids.siteA,
      payload: { prise_de_service: { vacationRequired: false, lateThresholdMinutes: 1440, gpsTrackingEnabled: true, gpsDuringPause: false } },
    },
  });
  tokens.adminA = signToken({ id: ids.adminA, email: `admin-a-${companyA}@lot5.test`, role: 'admin', companyId: companyA, tokenVersion: 0 });
});

after(async () => {
  if (!enabled) return;
  const companies = [companyA, companyB];
  const { cleanupLot4CompanyRows } = await import('./lib/lot4TestCleanup.js');
  await prisma.pushReceipt.deleteMany({ where: { companyId: { in: companies } } });
  await prisma.pushRegistration.deleteMany({ where: { companyId: { in: companies } } });
  await prisma.mobileSession.deleteMany({ where: { companyId: { in: companies } } });
  await prisma.mobileDevice.deleteMany({ where: { companyId: { in: companies } } });
  await cleanupLot4CompanyRows(prisma, companies);
  await prisma.serviceGpsPoint.deleteMany({ where: { companyId: { in: companies } } });
  await prisma.servicePause.deleteMany({ where: { companyId: { in: companies } } });
  await prisma.serviceProof.deleteMany({ where: { companyId: { in: companies } } });
  await prisma.clockingIdempotency.deleteMany({ where: { companyId: { in: companies } } });
  await prisma.serviceSession.deleteMany({ where: { companyId: { in: companies } } });
  await prisma.agentUserLink.deleteMany({ where: { companyId: { in: companies } } });
  await prisma.pointeau.deleteMany({ where: { companyId: { in: companies } } });
  await prisma.sitePolicy.deleteMany({ where: { companyId: { in: companies } } });
  await prisma.site.deleteMany({ where: { companyId: { in: companies } } });
  await prisma.agent.deleteMany({ where: { companyId: { in: companies } } });
  await prisma.user.deleteMany({ where: { companyId: { in: companies } } });
  await prisma.company.deleteMany({ where: { id: { in: companies } } });
  if (server) await new Promise((resolve) => server.close(resolve));
  await prisma.$disconnect();
});

test('authentification mobile, stockage de session et refus hors rôle', { skip }, async () => {
  const denied = await api('POST', '/api/mobile/login', {
    body: { email: `admin-a-${companyA}@lot5.test`, password, platform: 'android' },
  });
  assert.equal(denied.status, 403);
  assert.equal(denied.body.code, 'role_mobile_refuse');

  const bad = await api('POST', '/api/mobile/login', {
    body: { email: `agent-a-${companyA}@lot5.test`, password: 'wrong', platform: 'android' },
  });
  assert.equal(bad.status, 401);

  const login = await api('POST', '/api/mobile/login', {
    body: { email: `agent-a-${companyA}@lot5.test`, password, platform: 'android', device_label: 'Pixel test' },
  });
  assert.equal(login.status, 200);
  assert.ok(login.body.access_token);
  assert.ok(login.body.session_id);
  tokens.agentA = login.body.access_token;
  ids.deviceA = login.body.device_id;
  ids.sessionMobile = login.body.session_id;

  const boot = await api('GET', '/api/mobile/bootstrap', { token: tokens.agentA });
  assert.equal(boot.status, 200);
  assert.equal(boot.body.agent.id, ids.agentA);
  assert.equal(boot.body.server_authority, true);
});

test('révocation de session et de compte', { skip }, async () => {
  const current = await api('GET', '/api/clocking/current', { token: tokens.agentA });
  assert.equal(current.status, 200);

  await prisma.user.update({ where: { id: ids.userA }, data: { isActive: false } });
  const revokedUser = await api('GET', '/api/mobile/bootstrap', { token: tokens.agentA });
  assert.equal(revokedUser.status, 401);
  await prisma.user.update({ where: { id: ids.userA }, data: { isActive: true } });

  const login = await api('POST', '/api/mobile/login', {
    body: { email: `agent-a-${companyA}@lot5.test`, password, platform: 'ios' },
  });
  tokens.agentA = login.body.access_token;
  ids.deviceA = login.body.device_id;
  const logout = await api('POST', '/api/mobile/logout', { token: tokens.agentA, body: {} });
  assert.equal(logout.status, 200);
  const afterLogout = await api('GET', '/api/mobile/bootstrap', { token: tokens.agentA });
  assert.equal(afterLogout.status, 401);

  const again = await api('POST', '/api/mobile/login', {
    body: { email: `agent-a-${companyA}@lot5.test`, password, platform: 'android' },
  });
  tokens.agentA = again.body.access_token;
  ids.deviceA = again.body.device_id;
  const revoke = await api('POST', '/api/mobile/revoke', {
    token: tokens.adminA,
    body: { device_id: ids.deviceA },
  });
  assert.equal(revoke.status, 200);
  const afterRevoke = await api('GET', '/api/mobile/bootstrap', { token: tokens.agentA });
  assert.equal(afterRevoke.status, 401);

  const restored = await api('POST', '/api/mobile/login', {
    body: { email: `agent-a-${companyA}@lot5.test`, password, platform: 'android' },
  });
  tokens.agentA = restored.body.access_token;
  ids.deviceA = restored.body.device_id;
});

test('requireInstructionAck bloque réellement la prise', { skip }, async () => {
  await prisma.sitePolicy.update({
    where: { companyId_siteId: { companyId: companyA, siteId: ids.siteA } },
    data: { payload: { prise_de_service: { vacationRequired: false, lateThresholdMinutes: 1440, gpsTrackingEnabled: true, requireInstructionAck: true } } },
  });
  const instruction = await api('POST', '/api/logbook/instructions', {
    token: tokens.adminA,
    body: { title: 'Consigne site', body: 'Lire avant prise', site_id: ids.siteA, ack_required: true },
  });
  assert.equal(instruction.status, 201);
  const blocked = await api('POST', '/api/clocking/start', {
    token: tokens.agentA,
    body: { site_id: ids.siteA, idempotency_key: key() },
  });
  assert.equal(blocked.body.code, 'consigne_non_lue');
  const ack = await api('POST', `/api/logbook/instructions/${instruction.body.id}/ack`, {
    token: tokens.agentA,
    body: {},
  });
  assert.equal(ack.status, 201);
  const started = await api('POST', '/api/clocking/start', {
    token: tokens.agentA,
    body: { site_id: ids.siteA, idempotency_key: key() },
  });
  assert.equal(started.status, 201);
  ids.service = started.body.id;
});

test('suivi GPS, arrêt hors politique, pause et fin de service', { skip }, async () => {
  const point = await api('POST', `/api/clocking/${ids.service}/positions`, {
    token: tokens.agentA,
    body: { latitude: 48.8566, longitude: 2.3522, accuracy_m: 6, captured_at: new Date().toISOString() },
  });
  assert.equal(point.status, 201);

  const mocked = await api('POST', `/api/clocking/${ids.service}/positions`, {
    token: tokens.agentA,
    body: { latitude: 48.8566, longitude: 2.3522, accuracy_m: 6, mocked: true, captured_at: new Date().toISOString() },
  });
  assert.equal(mocked.status, 201);
  assert.equal(mocked.body.mocked, true);

  await api('POST', `/api/clocking/${ids.service}/pause/start`, { token: tokens.agentA, body: { idempotency_key: key() } });
  const paused = await api('POST', `/api/clocking/${ids.service}/positions`, {
    token: tokens.agentA,
    body: { latitude: 48.8566, longitude: 2.3522, accuracy_m: 6, captured_at: new Date().toISOString() },
  });
  assert.equal(paused.body.code, 'suivi_pause_interdit');
  await api('POST', `/api/clocking/${ids.service}/pause/end`, { token: tokens.agentA, body: { idempotency_key: key() } });

  await api('POST', `/api/clocking/${ids.service}/end`, { token: tokens.agentA, body: { idempotency_key: key() } });
  const afterEnd = await api('POST', `/api/clocking/${ids.service}/positions`, {
    token: tokens.agentA,
    body: { latitude: 48.8566, longitude: 2.3522, accuracy_m: 6, captured_at: new Date().toISOString() },
  });
  assert.equal(afterEnd.body.code, 'suivi_hors_service');
});

test('suivi refusé si la politique ne l’active pas', { skip }, async () => {
  await prisma.sitePolicy.update({
    where: { companyId_siteId: { companyId: companyA, siteId: ids.siteA } },
    data: { payload: { prise_de_service: { vacationRequired: false, lateThresholdMinutes: 1440, gpsTrackingEnabled: false } } },
  });
  const started = await api('POST', '/api/clocking/start', {
    token: tokens.agentA,
    body: { site_id: ids.siteA, idempotency_key: key() },
  });
  assert.equal(started.status, 201);
  const refused = await api('POST', `/api/clocking/${started.body.id}/positions`, {
    token: tokens.agentA,
    body: { latitude: 48.8566, longitude: 2.3522, accuracy_m: 6, captured_at: new Date().toISOString() },
  });
  assert.equal(refused.body.code, 'suivi_non_autorise');
  await api('POST', `/api/clocking/${started.body.id}/end`, { token: tokens.agentA, body: { idempotency_key: key() } });
});

test('rondes, main courante, CRUD et isolation', { skip }, async () => {
  await prisma.sitePolicy.update({
    where: { companyId_siteId: { companyId: companyA, siteId: ids.siteA } },
    data: { payload: { prise_de_service: { vacationRequired: false, lateThresholdMinutes: 1440, gpsTrackingEnabled: true } } },
  });
  const started = await api('POST', '/api/clocking/start', {
    token: tokens.agentA,
    body: { site_id: ids.siteA, idempotency_key: key() },
  });
  const template = await api('POST', '/api/rounds/templates', {
    token: tokens.adminA,
    body: { name: 'Libre lot5', site_id: ids.siteA, free: true, checkpoints: [{ pointeau_id: `${companyA}-pt1`, name: 'P1', required: true }] },
  });
  assert.equal(template.status, 201);
  const run = await api('POST', '/api/rounds/runs/start', {
    token: tokens.agentA,
    body: { template_id: template.body.id, idempotency_key: key() },
  });
  assert.equal(run.status, 201);
  const checkpointId = run.body.rules.checkpoints[0].id;
  const scanKey = key();
  const scan = await api('POST', `/api/rounds/runs/${run.body.id}/scan`, {
    token: tokens.agentA,
    body: { checkpoint_id: checkpointId, nfc_tag_id: '04AAAA01', nfc_source: 'native', idempotency_key: scanKey },
  });
  assert.equal(scan.status, 201);
  const replay = await api('POST', `/api/rounds/runs/${run.body.id}/scan`, {
    token: tokens.agentA,
    body: { checkpoint_id: checkpointId, nfc_tag_id: '04AAAA01', nfc_source: 'native', idempotency_key: scanKey },
  });
  assert.equal(replay.status, 200);

  const event = await api('POST', '/api/logbook/events', {
    token: tokens.agentA,
    body: { description: 'Note mobile', site_id: ids.siteA, client_event_id: 'lot5-evt-1' },
  });
  assert.equal(event.status, 201);
  const silent = await api('PUT', `/api/entities/MainCourante/${event.body.id}`, {
    token: tokens.adminA,
    body: { content: 'modifié' },
  });
  assert.equal(silent.status, 403);
  const crud = await api('POST', '/api/entities/RondeExecution', { token: tokens.agentA, body: { site_id: ids.siteA } });
  assert.equal(crud.status, 403);

  const loginB = await api('POST', '/api/mobile/login', {
    body: { email: `agent-b-${companyB}@lot5.test`, password, platform: 'android' },
  });
  const foreign = await api('GET', '/api/logbook/events', { token: loginB.body.access_token });
  assert.equal(foreign.status, 200);
  assert.equal((foreign.body || []).some((row) => row.id === event.body.id), false);

  await api('POST', `/api/rounds/runs/${run.body.id}/finish`, { token: tokens.agentA, body: { idempotency_key: key() } });
  await api('POST', `/api/clocking/${started.body.id}/end`, { token: tokens.agentA, body: { idempotency_key: key() } });
});

test('NFC manuel, idempotence, session expirée et contrat bootstrap', { skip }, async () => {
  const boot = await api('GET', '/api/mobile/bootstrap', { token: tokens.agentA });
  assert.equal(boot.status, 200);
  for (const key of ['user', 'agent', 'planning', 'instructions', 'rounds', 'events', 'proofs', 'tracking', 'server_authority']) {
    assert.equal(Object.hasOwn(boot.body, key), true);
  }
  assert.equal(boot.body.server_authority, true);

  const started = await api('POST', '/api/clocking/start', {
    token: tokens.agentA,
    body: { site_id: ids.siteA, idempotency_key: 'lot5-start-idem' },
  });
  assert.equal(started.status, 201);
  const replay = await api('POST', '/api/clocking/start', {
    token: tokens.agentA,
    body: { site_id: ids.siteA, idempotency_key: 'lot5-start-idem' },
  });
  assert.equal(replay.status, 201);
  assert.equal(replay.body.id, started.body.id);

  const template = await api('POST', '/api/rounds/templates', {
    token: tokens.adminA,
    body: { name: 'NFC manuel lot5', site_id: ids.siteA, free: true, checkpoints: [{ pointeau_id: `${companyA}-pt1`, name: 'P1', required: true }] },
  });
  const run = await api('POST', '/api/rounds/runs/start', {
    token: tokens.agentA,
    body: { template_id: template.body.id, idempotency_key: key() },
  });
  const manual = await api('POST', `/api/rounds/runs/${run.body.id}/scan`, {
    token: tokens.agentA,
    body: { checkpoint_id: run.body.rules.checkpoints[0].id, nfc_tag_id: '04AAAA01', nfc_source: 'manual', idempotency_key: key() },
  });
  assert.equal(manual.status, 403);
  assert.equal(manual.body.code, 'preuve_nfc_manuelle');

  await prisma.mobileSession.updateMany({
    where: { userId: ids.userA, revokedAt: null },
    data: { expiresAt: new Date(Date.now() - 1000) },
  });
  const expired = await api('GET', '/api/mobile/bootstrap', { token: tokens.agentA });
  assert.equal(expired.status, 401);

  const restored = await api('POST', '/api/mobile/login', {
    body: { email: `agent-a-${companyA}@lot5.test`, password, platform: 'android' },
  });
  tokens.agentA = restored.body.access_token;
  ids.deviceA = restored.body.device_id;
  await api('POST', `/api/rounds/runs/${run.body.id}/finish`, { token: tokens.agentA, body: { idempotency_key: key() } });
  await api('POST', `/api/clocking/${started.body.id}/end`, { token: tokens.agentA, body: { idempotency_key: key() } });
});

test('enregistrement push sans certificat de production', { skip }, async () => {
  const registered = await api('POST', '/api/mobile/push/register', {
    token: tokens.agentA,
    body: { device_id: ids.deviceA, platform: 'android', token: 'test-fcm-token-not-production' },
  });
  assert.equal(registered.status, 201);
  assert.equal(registered.body.delivery, 'blocked_without_test_certificates');
  const replay = await api('POST', '/api/mobile/push/register', {
    token: tokens.agentA,
    body: { device_id: ids.deviceA, platform: 'android', token: 'test-fcm-token-not-production' },
  });
  assert.equal(replay.body.replayed, true);
  const receipt = await api('POST', '/api/mobile/push/receipt', {
    token: tokens.agentA,
    body: { registration_id: registered.body.id, kind: 'recue', screen: 'consignes' },
  });
  assert.equal(receipt.status, 201);
  assert.equal(receipt.body.received, true);
  assert.equal(receipt.body.sent, false);
});
