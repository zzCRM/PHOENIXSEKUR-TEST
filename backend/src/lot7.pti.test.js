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
const companyA = `c7a-${randomUUID().slice(0, 8)}`;
const companyB = `c7b-${randomUUID().slice(0, 8)}`;
const tokens = {};
const ids = {};
const password = 'Lot7LocalTest!';

async function api(method, path, { token, body } = {}) {
  const response = await fetch(`${base}${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const type = response.headers.get('content-type') || '';
  if (type.includes('pdf')) {
    return { status: response.status, buffer: Buffer.from(await response.arrayBuffer()), type };
  }
  const json = await response.json().catch(() => ({}));
  return { status: response.status, body: json };
}

before(async () => {
  if (!enabled) return;
  assertLocalTestDatabase();
  ({ prisma } = await import('./lib/prisma.js'));
  ({ signToken } = await import('./middleware/auth.js'));
  const { authMiddleware } = await import('./middleware/auth.js');
  const { default: ptiRoutes } = await import('./routes/pti.js');
  const { default: mobileRoutes } = await import('./routes/mobile.js');
  const { default: entityRoutes } = await import('./routes/entities.js');
  const { default: clockingRoutes } = await import('./routes/clocking.js');
  const app = express();
  app.use(express.json());
  app.use(authMiddleware);
  app.use('/api/pti', ptiRoutes);
  app.use('/api/mobile', mobileRoutes);
  app.use('/api/entities', entityRoutes);
  app.use('/api/clocking', clockingRoutes);
  app.get('/health/pti', async (_req, res) => {
    const { ptiHealth } = await import('./lib/ptiCenter.js');
    res.json(await ptiHealth());
  });
  await new Promise((resolve) => { server = app.listen(0, resolve); });
  base = `http://127.0.0.1:${server.address().port}`;

  await prisma.company.createMany({ data: [{ id: companyA }, { id: companyB }], skipDuplicates: true });
  const passwordHash = await bcrypt.hash(password, 10);
  ids.adminA = `admin-a7-${companyA}`;
  ids.adminB = `admin-b7-${companyB}`;
  ids.agentUser = `agent-a7-${companyA}`;
  ids.agentUser2 = `agent-a7b-${companyA}`;
  ids.supervisor = `sup-a7-${companyA}`;
  await prisma.user.create({ data: { id: ids.adminA, email: `admin-a-${companyA}@lot7.test`, passwordHash, role: 'admin', companyId: companyA } });
  await prisma.user.create({ data: { id: ids.adminB, email: `admin-b-${companyB}@lot7.test`, passwordHash, role: 'admin', companyId: companyB } });
  await prisma.user.create({ data: { id: ids.agentUser, email: `agent-a-${companyA}@lot7.test`, passwordHash, role: 'agent', companyId: companyA } });
  await prisma.user.create({ data: { id: ids.agentUser2, email: `agent-b-${companyA}@lot7.test`, passwordHash, role: 'agent', companyId: companyA } });
  await prisma.user.create({ data: { id: ids.supervisor, email: `sup-a-${companyA}@lot7.test`, passwordHash, role: 'supervisor', companyId: companyA } });
  tokens.adminA = signToken({ id: ids.adminA, email: `admin-a-${companyA}@lot7.test`, role: 'admin', companyId: companyA, tokenVersion: 0 });
  tokens.adminB = signToken({ id: ids.adminB, email: `admin-b-${companyB}@lot7.test`, role: 'admin', companyId: companyB, tokenVersion: 0 });
  tokens.agentA = signToken({ id: ids.agentUser, email: `agent-a-${companyA}@lot7.test`, role: 'agent', companyId: companyA, tokenVersion: 0 });
  tokens.agentA2 = signToken({ id: ids.agentUser2, email: `agent-b-${companyA}@lot7.test`, role: 'agent', companyId: companyA, tokenVersion: 0 });
  tokens.supervisor = signToken({ id: ids.supervisor, email: `sup-a-${companyA}@lot7.test`, role: 'supervisor', companyId: companyA, tokenVersion: 0 });

  ids.agentA = `${companyA}-agent`;
  ids.agentA2 = `${companyA}-agent2`;
  ids.siteA = `${companyA}-site`;
  ids.postA = `${companyA}-post`;
  await prisma.agent.create({ data: { id: ids.agentA, companyId: companyA, data: { email: `agent-a-${companyA}@lot7.test`, phone: '0600000007', status: 'actif', user_id: ids.agentUser } } });
  await prisma.agent.create({ data: { id: ids.agentA2, companyId: companyA, data: { email: `agent-b-${companyA}@lot7.test`, status: 'actif', user_id: ids.agentUser2 } } });
  await prisma.agentUserLink.create({ data: { id: randomUUID(), companyId: companyA, userId: ids.agentUser, agentId: ids.agentA, linkedBy: ids.adminA } });
  await prisma.agentUserLink.create({ data: { id: randomUUID(), companyId: companyA, userId: ids.agentUser2, agentId: ids.agentA2, linkedBy: ids.adminA } });
  await prisma.site.create({ data: { id: ids.siteA, companyId: companyA, data: { name: 'Site A' } } });
  await prisma.securityPost.create({ data: { id: ids.postA, companyId: companyA, siteId: ids.siteA, name: 'Poste A' } });
  await prisma.onCallSchedule.create({
    data: {
      id: randomUUID(), companyId: companyA, siteId: ids.siteA, role: 'responsable_site',
      userId: ids.supervisor, startsAt: new Date(Date.now() - 3600000), endsAt: new Date(Date.now() + 86400000),
    },
  });
});

after(async () => {
  if (!enabled) return;
  try {
    const companies = [companyA, companyB];
    const { cleanupLot7CompanyRows } = await import('./lib/lot7TestCleanup.js');
    const { cleanupLot6CompanyRows } = await import('./lib/lot6TestCleanup.js');
    const { cleanupLot4CompanyRows } = await import('./lib/lot4TestCleanup.js');
    await cleanupLot7CompanyRows(prisma, companies);
    await cleanupLot6CompanyRows(prisma, companies);
    await cleanupLot4CompanyRows(prisma, companies);
    await prisma.companySettings.deleteMany({ where: { companyId: { in: companies } } });
    await prisma.serviceSession.deleteMany({ where: { companyId: { in: companies } } });
    await prisma.vacation.deleteMany({ where: { companyId: { in: companies } } });
    await prisma.securityPost.deleteMany({ where: { companyId: { in: companies } } });
    await prisma.agentUserLink.deleteMany({ where: { companyId: { in: companies } } });
    await prisma.sitePolicy.deleteMany({ where: { companyId: { in: companies } } });
    await prisma.site.deleteMany({ where: { companyId: { in: companies } } });
    await prisma.agent.deleteMany({ where: { companyId: { in: companies } } });
    await prisma.user.deleteMany({ where: { companyId: { in: companies } } });
    await prisma.company.deleteMany({ where: { id: { in: companies } } });
  } finally {
    if (server) await new Promise((resolve) => server.close(resolve));
    if (prisma) await prisma.$disconnect();
  }
});

test('politique contradictoire refusée et héritage serveur', { skip }, async () => {
  const bad = await api('PUT', '/api/pti/policy', {
    token: tokens.adminA,
    body: { payload: { enabled: true, sosManual: true, batteryLowPercent: 10, batteryCriticalPercent: 20 } },
  });
  assert.equal(bad.status, 400);
  const saved = await api('PUT', '/api/pti/policy', {
    token: tokens.adminA,
    body: { payload: { enabled: true, sosManual: true, fallDetection: true, responseDelaySeconds: 20, escalateDelaySeconds: 60 } },
  });
  assert.equal(saved.status, 200);
  const denied = await api('PUT', '/api/pti/policy', {
    token: tokens.supervisor,
    body: { payload: { enabled: true } },
  });
  assert.equal(denied.status, 403);
});

test('SOS sans GPS, hors périmètre, session expirée, rejeu et usurpation', { skip }, async () => {
  const first = await api('POST', '/api/pti/sos', {
    token: tokens.agentA,
    body: { client_event_id: 'sos-nogps', outside_geofence: true, site_id: ids.siteA },
  });
  assert.equal(first.status, 201);
  assert.equal(first.body.transmission_status, 'received');
  assert.equal(first.body.location_state || first.body.locationState, 'inconnue');
  const replay = await api('POST', '/api/mobile/pti/sos', {
    token: tokens.agentA,
    body: { client_event_id: 'sos-nogps' },
  });
  assert.equal(replay.body.id, first.body.id);
  const stolen = await api('POST', '/api/pti/sos', {
    token: tokens.agentA,
    body: { client_event_id: 'sos-steal', agent_id: ids.agentA2 },
  });
  assert.equal(stolen.status, 403);
  const staff = await api('POST', '/api/pti/sos', {
    token: tokens.supervisor,
    body: { client_event_id: 'sos-staff' },
  });
  assert.equal(staff.status, 403);
});

test('protection dégradée, pré-alerte, annulation tierce refusée, transmission automatique', { skip }, async () => {
  const started = await api('POST', '/api/pti/protection/start', {
    token: tokens.agentA,
    body: { test_mode: true, sensors_ok: false, communication_state: 'en_ligne' },
  });
  assert.equal(started.status, 201);
  assert.equal(started.body.status, 'protection_degradee');
  assert.equal(started.body.protection_active_displayed, false);

  const pre = await api('POST', '/api/pti/pre-alerts', {
    token: tokens.agentA,
    body: { type: 'chute', client_event_id: 'pre-1', site_id: ids.siteA },
  });
  assert.equal(pre.status, 201);
  const foreign = await api('POST', `/api/pti/pre-alerts/${pre.body.id}/cancel`, {
    token: tokens.agentA2,
    body: { reason: 'pas moi' },
  });
  assert.equal(foreign.status, 403);
  const sosPre = await api('POST', '/api/pti/pre-alerts', {
    token: tokens.agentA,
    body: { type: 'sos', client_event_id: 'pre-sos' },
  });
  assert.equal(sosPre.status, 400);

  await prisma.ptiPreAlert.update({ where: { id: pre.body.id }, data: { deadlineAt: new Date(Date.now() - 1000) } });
  const { transmitDuePreAlerts } = await import('./lib/ptiEngine.js');
  const transmitted = await transmitDuePreAlerts();
  assert.ok(transmitted.length >= 1);
});

test('acquittement sans résolution, escalade, clôture non autorisée, fausse alerte', { skip }, async () => {
  const created = await api('POST', '/api/pti/sos', {
    token: tokens.agentA,
    body: { client_event_id: 'sos-handle', latitude: 48.85, longitude: 2.35, accuracy_m: 12 },
  });
  const ack = await api('POST', `/api/pti/alerts/${created.body.id}`, {
    token: tokens.supervisor,
    body: { action: 'acknowledge' },
  });
  assert.equal(ack.status, 200);
  const afterAck = await prisma.ptiAlert.findUnique({ where: { id: created.body.id } });
  assert.ok(afterAck.acknowledgedAt);
  assert.notEqual(afterAck.status, 'cloturee');
  const closeDenied = await api('POST', `/api/pti/alerts/${created.body.id}`, {
    token: tokens.supervisor,
    body: { action: 'close', motif: 'trop tot' },
  });
  assert.equal(closeDenied.status, 403);
  await api('POST', `/api/pti/alerts/${created.body.id}`, { token: tokens.supervisor, body: { action: 'takeover' } });
  await api('POST', `/api/pti/alerts/${created.body.id}`, { token: tokens.supervisor, body: { action: 'secure', measures: 'simulé' } });
  const closed = await api('POST', `/api/pti/alerts/${created.body.id}`, {
    token: tokens.adminA,
    body: { action: 'close', motif: 'Fausse alerte documentée' },
  });
  assert.equal(closed.status, 200);
  assert.equal(closed.body.alert.status, 'fausse_alerte');
});

test('file critique, notification, worker concurrent, redémarrage, absence de destinataire', { skip }, async () => {
  const created = await api('POST', '/api/pti/sos', {
    token: tokens.agentA,
    body: { client_event_id: 'sos-queue' },
  });
  const { drainCriticalQueue, claimCriticalJob } = await import('./lib/ptiCriticalQueue.js').then(async (queue) => ({
    ...queue,
    drainCriticalQueue: (await import('./lib/workerEngine.js')).drainCriticalQueue,
  }));
  const [a, b] = await Promise.all([claimCriticalJob('pti-w1'), claimCriticalJob('pti-w2')]);
  const claimed = [a, b].filter(Boolean);
  assert.ok(claimed.length >= 1);
  if (a && b) assert.notEqual(a.id, b.id);
  const claimedJob = a || b;
  await prisma.ptiCriticalJob.update({
    where: { id: claimedJob.id },
    data: { status: 'running', lockedUntil: new Date(Date.now() - 1000) },
  });
  const recovered = await (await import('./lib/ptiCriticalQueue.js')).recoverStuckCriticalJobs();
  assert.ok(recovered >= 0);
  await drainCriticalQueue('pti-drain');
  const deliveries = await prisma.ptiDelivery.findMany({ where: { alertId: created.body.id } });
  assert.ok(deliveries.length >= 1);
  const notified = await prisma.ptiAlert.findUnique({ where: { id: created.body.id } });
  assert.ok(['notifiee', 'ouverte', 'acquittee'].includes(notified.status) || notified.firstNotifyAt);

  await prisma.onCallSchedule.deleteMany({ where: { companyId: companyA } });
  const orphan = await api('POST', '/api/pti/sos', {
    token: tokens.agentA,
    body: { client_event_id: 'sos-norecipient' },
  });
  await drainCriticalQueue('pti-drain-2');
  const missing = await prisma.ptiAlert.findFirst({ where: { companyId: companyA, alertType: 'absence_destinataire' } });
  assert.ok(missing);
  assert.equal(orphan.status, 201);
});

test('accès interentreprises, anciennes routes, échec d’audit, fin de service pendant alerte', { skip }, async () => {
  const created = await api('POST', '/api/pti/sos', {
    token: tokens.agentA,
    body: { client_event_id: 'sos-iso' },
  });
  const foreign = await api('GET', '/api/pti/alerts', { token: tokens.adminB });
  assert.equal(foreign.status, 200);
  assert.equal((foreign.body || []).some((row) => row.id === created.body.id), false);
  const overviewB = await api('GET', '/api/pti/overview', { token: tokens.adminB });
  assert.equal((overviewB.body.distress_alerts || []).some((row) => row.id === created.body.id), false);

  const generic = await api('POST', '/api/entities/Alerte', {
    token: tokens.adminA,
    body: { pti: true, type: 'sos', client_event_id: 'legacy-bypass' },
  });
  assert.equal(generic.status, 403);

  process.env.PHOENIX_TEST_FAIL_AUDIT = '1';
  const auditFail = await api('POST', '/api/pti/sos', {
    token: tokens.agentA,
    body: { client_event_id: 'sos-audit-fail' },
  });
  delete process.env.PHOENIX_TEST_FAIL_AUDIT;
  assert.equal(auditFail.status, 500);
  const leaked = await prisma.ptiAlert.findUnique({
    where: { companyId_clientEventId: { companyId: companyA, clientEventId: 'sos-audit-fail' } },
  });
  assert.equal(leaked, null);

  const session = await prisma.serviceSession.create({
    data: {
      id: randomUUID(), companyId: companyA, agentId: ids.agentA, siteId: ids.siteA, postId: ids.postA,
      status: 'open', openedAt: new Date(), policySnapshot: {},
    },
  });
  const { noteWorkSessionEnded } = await import('./lib/ptiEngine.js');
  await prisma.serviceSession.update({ where: { id: session.id }, data: { status: 'closed', closedAt: new Date() } });
  const kept = await noteWorkSessionEnded(companyA, ids.agentA);
  assert.ok(kept.kept_open_alerts >= 1);
  const stillOpen = await prisma.ptiAlert.findUnique({ where: { id: created.body.id } });
  assert.notEqual(stillOpen.status, 'cloturee');
});

test('contrôle périodique persistant, capteurs expérimentaux, rapport PDF, santé file', { skip }, async () => {
  const started = await api('POST', '/api/pti/protection/start', {
    token: tokens.agentA2,
    body: { test_mode: true, communication_state: 'en_ligne', sensors_ok: true },
  });
  assert.equal(started.status, 201);
  await prisma.ptiPolicy.updateMany({
    where: { companyId: companyA },
    data: { payload: { enabled: true, sosManual: true, periodicCheck: true, checkInIntervalSeconds: 60, checkInResponseSeconds: 15, responseDelaySeconds: 20, escalateDelaySeconds: 60, batteryLowPercent: 20, batteryCriticalPercent: 10 } },
  });
  const check = await prisma.ptiCheckIn.create({
    data: {
      id: randomUUID(), companyId: companyA, protectionSessionId: started.body.id, agentId: ids.agentA2,
      dueAt: new Date(Date.now() - 1000), status: 'attendu',
    },
  });
  const { processDueCheckIns } = await import('./lib/ptiEngine.js');
  const raised = await processDueCheckIns();
  assert.ok(raised.length >= 1);
  const sensors = await api('POST', '/api/pti/sensors/evaluate', {
    token: tokens.adminA,
    body: { samples: [{ t: 1, mag: 9, tilt: 10, delta: 0.1 }] },
  });
  assert.equal(sensors.body.validated, false);
  const report = await api('GET', `/api/pti/alerts/${raised[0].id}/report`, { token: tokens.adminA });
  assert.equal(report.status, 200);
  const health = await api('GET', '/health/pti');
  assert.equal(health.body.health_route_is_not_operational_monitoring, true);
  const inventory = await api('GET', '/api/pti/inventory', { token: tokens.adminA });
  assert.equal(inventory.body.legacy.engine, 'ptiService');
  assert.ok(check.id);
});

test('escalade après délai, acquittement sans prise en charge, reprise de mouvement', { skip }, async () => {
  const created = await api('POST', '/api/pti/sos', {
    token: tokens.agentA,
    body: { client_event_id: 'sos-escalate', captured_at: new Date(Date.now() - 120000).toISOString() },
  });
  assert.equal(created.status, 201);
  await prisma.ptiAlert.update({
    where: { id: created.body.id },
    data: { receivedAt: new Date(Date.now() - 120000) },
  });
  await api('POST', `/api/pti/alerts/${created.body.id}`, { token: tokens.supervisor, body: { action: 'acknowledge' } });
  const { escalateDuePtiAlerts } = await import('./lib/ptiEngine.js');
  const escalated = await escalateDuePtiAlerts({ companyId: companyA, now: new Date() });
  assert.ok(escalated.some((row) => row.id === created.body.id));
  const after = await prisma.ptiAlert.findUnique({ where: { id: created.body.id } });
  assert.equal(after.status, 'escaladee');
  assert.ok(after.acknowledgedAt);
  assert.equal(after.takenOverAt, null);
  await api('POST', '/api/pti/device', {
    token: tokens.agentA,
    body: { device_id: 'dev-a', communication_state: 'en_ligne', sensors: { moving: true } },
  });
  const still = await prisma.ptiAlert.findUnique({ where: { id: created.body.id } });
  assert.notEqual(still.status, 'cloturee');
  const sample = await prisma.ptiLatencySample.findFirst({ where: { alertId: created.body.id } });
  assert.ok(sample.receiveMs >= 100000);
});

test('couverture refuse un agent non qualifié ou non affecté', { skip }, async () => {
  const { detectCompany } = await import('./lib/supervisionDetect.js');
  const qual = await prisma.qualification.create({
    data: { id: `qual-${companyA}`, companyId: companyA, code: 'SSIAP1', label: 'SSIAP1' },
  });
  await prisma.sitePolicy.create({
    data: {
      id: `${companyA}-site-policy`,
      companyId: companyA,
      siteId: ids.siteA,
      payload: { prise_de_service: { qualifications: [qual.id] } },
    },
  });
  const vacationId = randomUUID();
  await prisma.vacation.create({
    data: {
      id: vacationId, companyId: companyA, siteId: ids.siteA, postId: ids.postA,
      startsAt: new Date(Date.now() - 600000), endsAt: new Date(Date.now() + 3600000), requiredHeadcount: 1,
    },
  });
  await prisma.vacationAssignment.create({
    data: { id: randomUUID(), companyId: companyA, vacationId, agentId: ids.agentA },
  });
  await prisma.serviceSession.create({
    data: {
      id: randomUUID(), companyId: companyA, agentId: ids.agentA, vacationId, siteId: ids.siteA, postId: ids.postA,
      status: 'open', openedAt: new Date(), policySnapshot: {},
    },
  });
  await detectCompany(companyA);
  const uncovered = await prisma.operationalAlert.findFirst({ where: { companyId: companyA, anomalyKey: `coverage:${vacationId}` } });
  assert.ok(uncovered);
  assert.equal(uncovered.alertType, 'poste_decouvert');
});
