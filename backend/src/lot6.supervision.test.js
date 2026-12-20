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
const companyA = `c6a-${randomUUID().slice(0, 8)}`;
const companyB = `c6b-${randomUUID().slice(0, 8)}`;
const tokens = {};
const ids = {};
const password = 'Lot6LocalTest!';

async function api(method, path, { token, body } = {}) {
  const response = await fetch(`${base}${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const type = response.headers.get('content-type') || '';
  if (type.includes('sheet') || type.includes('pdf')) {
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
  const { default: mobileRoutes } = await import('./routes/mobile.js');
  const { default: clockingRoutes } = await import('./routes/clocking.js');
  const { default: supervisionRoutes } = await import('./routes/supervision.js');
  const { default: roundRoutes } = await import('./routes/rounds.js');
  const { default: logbookRoutes } = await import('./routes/logbook.js');
  const app = express();
  app.use(express.json());
  app.use(authMiddleware);
  app.get('/health/worker', async (_req, res) => {
    const { workerHealth } = await import('./lib/workerEngine.js');
    const health = await workerHealth();
    res.status(health.available ? 200 : 503).json(health);
  });
  app.use('/api/mobile', mobileRoutes);
  app.use('/api/clocking', clockingRoutes);
  app.use('/api/supervision', supervisionRoutes);
  app.use('/api/rounds', roundRoutes);
  app.use('/api/logbook', logbookRoutes);
  await new Promise((resolve) => { server = app.listen(0, resolve); });
  base = `http://127.0.0.1:${server.address().port}`;

  await prisma.company.createMany({ data: [{ id: companyA }, { id: companyB }], skipDuplicates: true });
  const passwordHash = await bcrypt.hash(password, 10);
  ids.adminA = `admin-a6-${companyA}`;
  ids.adminB = `admin-b6-${companyB}`;
  ids.agentUser = `agent-a6-${companyA}`;
  ids.supervisor = `sup-a6-${companyA}`;
  await prisma.user.create({ data: { id: ids.adminA, email: `admin-a-${companyA}@lot6.test`, passwordHash, role: 'admin', companyId: companyA } });
  await prisma.user.create({ data: { id: ids.adminB, email: `admin-b-${companyB}@lot6.test`, passwordHash, role: 'admin', companyId: companyB } });
  await prisma.user.create({ data: { id: ids.agentUser, email: `agent-a-${companyA}@lot6.test`, passwordHash, role: 'agent', companyId: companyA } });
  await prisma.user.create({ data: { id: ids.supervisor, email: `sup-a-${companyA}@lot6.test`, passwordHash, role: 'supervisor', companyId: companyA } });
  tokens.adminA = signToken({ id: ids.adminA, email: `admin-a-${companyA}@lot6.test`, role: 'admin', companyId: companyA, tokenVersion: 0 });
  tokens.adminB = signToken({ id: ids.adminB, email: `admin-b-${companyB}@lot6.test`, role: 'admin', companyId: companyB, tokenVersion: 0 });
  tokens.agentA = signToken({ id: ids.agentUser, email: `agent-a-${companyA}@lot6.test`, role: 'agent', companyId: companyA, tokenVersion: 0 });
  tokens.supervisor = signToken({ id: ids.supervisor, email: `sup-a-${companyA}@lot6.test`, role: 'supervisor', companyId: companyA, tokenVersion: 0 });

  ids.agentA = `${companyA}-agent`;
  ids.siteA = `${companyA}-site`;
  ids.postA = `${companyA}-post`;
  await prisma.agent.create({ data: { id: ids.agentA, companyId: companyA, data: { email: `agent-a-${companyA}@lot6.test`, status: 'actif', site_ids: [ids.siteA], user_id: ids.agentUser } } });
  await prisma.agentUserLink.create({ data: { id: randomUUID(), companyId: companyA, userId: ids.agentUser, agentId: ids.agentA, linkedBy: ids.adminA } });
  await prisma.site.create({ data: { id: ids.siteA, companyId: companyA, data: { name: 'Site A', agent_ids: [ids.agentA], latitude: 48.8566, longitude: 2.3522, geofence_radius: 200 } } });
  await prisma.securityPost.create({ data: { id: ids.postA, companyId: companyA, siteId: ids.siteA, name: 'Poste A' } });
  await prisma.siteGeofence.create({
    data: { id: randomUUID(), companyId: companyA, siteId: ids.siteA, kind: 'circle', centerLat: 48.8566, centerLng: 2.3522, radiusM: 200, updatedBy: ids.adminA },
  });
  await prisma.sitePolicy.create({
    data: { id: `${companyA}-policy`, companyId: companyA, siteId: ids.siteA, payload: { prise_de_service: { vacationRequired: false, gpsTrackingEnabled: true, gpsDuringPause: false } } },
  });
});

after(async () => {
  if (!enabled) return;
  try {
  const companies = [companyA, companyB];
  const { cleanupLot6CompanyRows } = await import('./lib/lot6TestCleanup.js');
  const { cleanupLot4CompanyRows } = await import('./lib/lot4TestCleanup.js');
  await cleanupLot6CompanyRows(prisma, companies);
  await prisma.workerExecution.deleteMany({});
  await prisma.workerJob.deleteMany({ where: { idempotencyKey: { contains: 'lot6-test' } } });
  await prisma.pushReceipt.deleteMany({ where: { companyId: { in: companies } } });
  await prisma.pushRegistration.deleteMany({ where: { companyId: { in: companies } } });
  await prisma.mobileSession.deleteMany({ where: { companyId: { in: companies } } });
  await prisma.mobileDevice.deleteMany({ where: { companyId: { in: companies } } });
  await cleanupLot4CompanyRows(prisma, companies);
  await prisma.serviceGpsPoint.deleteMany({ where: { companyId: { in: companies } } });
  await prisma.servicePause.deleteMany({ where: { companyId: { in: companies } } });
  await prisma.serviceProof.deleteMany({ where: { companyId: { in: companies } } });
  await prisma.serviceExtension.deleteMany({ where: { companyId: { in: companies } } });
  await prisma.serviceCorrection.deleteMany({ where: { companyId: { in: companies } } });
  await prisma.clockingIdempotency.deleteMany({ where: { companyId: { in: companies } } });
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

async function closeActiveSessions() {
  await prisma.servicePause.deleteMany({ where: { companyId: companyA } });
  await prisma.serviceGpsPoint.deleteMany({ where: { companyId: companyA } });
  await prisma.serviceSession.updateMany({
    where: { companyId: companyA, status: { in: ['pending', 'derogation_pending', 'open', 'paused'] } },
    data: { status: 'closed', closedAt: new Date() },
  });
}

async function seedVacation({ startsAt, endsAt, status = 'planifiee', replacementOfId = null, cancelled = false } = {}) {
  const vacationId = randomUUID();
  await prisma.vacation.create({
    data: {
      id: vacationId,
      companyId: companyA,
      siteId: ids.siteA,
      postId: ids.postA,
      startsAt,
      endsAt,
      requiredHeadcount: 1,
      status: cancelled ? 'annulee' : status,
      cancelledAt: cancelled ? new Date() : null,
      replacementOfId,
      timezone: 'Europe/Paris',
    },
  });
  await prisma.vacationAssignment.create({
    data: { id: randomUUID(), companyId: companyA, vacationId, agentId: ids.agentA },
  });
  return vacationId;
}

test('renouvellement mobile, révocation et heartbeat', { skip }, async () => {
  const login = await api('POST', '/api/mobile/login', {
    body: { email: `agent-a-${companyA}@lot6.test`, password, platform: 'android' },
  });
  assert.equal(login.status, 200);
  tokens.mobile = login.body.access_token;
  ids.device = login.body.device_id;
  const refresh = await api('POST', '/api/mobile/refresh', { token: tokens.mobile, body: {} });
  assert.equal(refresh.status, 200);
  assert.ok(refresh.body.access_token);
  tokens.mobile = refresh.body.access_token;
  const beat = await api('POST', '/api/mobile/heartbeat', {
    token: tokens.mobile,
    body: { device_id: ids.device, app_version: '0.6.0', battery_level: 12, pending_events: 1 },
  });
  assert.equal(beat.status, 201);
  const revoke = await api('POST', '/api/mobile/revoke', { token: tokens.adminA, body: { device_id: ids.device } });
  assert.equal(revoke.status, 200);
  const after = await api('POST', '/api/mobile/refresh', { token: tokens.mobile, body: {} });
  assert.equal(after.status, 401);
});

test('retard et absence détectés sans utilisateur connecté, pending non assimilé à une présence', { skip }, async () => {
  const { detectCompany } = await import('./lib/supervisionDetect.js');
  const start = new Date(Date.now() - 20 * 60 * 1000);
  const end = new Date(Date.now() + 4 * 3600 * 1000);
  ids.vacationLate = await seedVacation({ startsAt: start, endsAt: end });
  await prisma.serviceSession.create({
    data: {
      id: randomUUID(),
      companyId: companyA,
      agentId: ids.agentA,
      vacationId: ids.vacationLate,
      siteId: ids.siteA,
      postId: ids.postA,
      status: 'pending',
      pendingExpiresAt: new Date(Date.now() + 60000),
    },
  });
  await detectCompany(companyA);
  const late = await prisma.operationalAlert.findFirst({ where: { companyId: companyA, alertType: 'retard' } });
  assert.ok(late);
  assert.equal(late.details.pending_is_not_presence, true);

  await prisma.vacation.update({ where: { id: ids.vacationLate }, data: { startsAt: new Date(Date.now() - 50 * 60 * 1000) } });
  await detectCompany(companyA);
  const absence = await prisma.operationalAlert.findFirst({ where: { companyId: companyA, anomalyKey: `late:${ids.vacationLate}:${ids.agentA}` } });
  assert.equal(absence.alertType, 'absence');
  const history = await prisma.alertEvent.findMany({ where: { alertId: absence.id } });
  assert.ok(history.some((row) => row.kind === 'transition_type' || row.kind === 'detection'));
});

test('poste découvert, sous-effectif, remplacement et vacation annulée', { skip }, async () => {
  await closeActiveSessions();
  const { detectCompany } = await import('./lib/supervisionDetect.js');
  const vacationId = await seedVacation({
    startsAt: new Date(Date.now() - 10 * 60 * 1000),
    endsAt: new Date(Date.now() + 2 * 3600 * 1000),
  });
  await prisma.vacation.update({ where: { id: vacationId }, data: { requiredHeadcount: 2 } });
  await detectCompany(companyA);
  const uncovered = await prisma.operationalAlert.findFirst({ where: { companyId: companyA, anomalyKey: `coverage:${vacationId}` } });
  assert.ok(uncovered);
  assert.equal(uncovered.alertType, 'poste_decouvert');

  await prisma.serviceSession.create({
    data: {
      id: randomUUID(), companyId: companyA, agentId: ids.agentA, vacationId, siteId: ids.siteA, postId: ids.postA,
      status: 'open', openedAt: new Date(), policySnapshot: { gpsTrackingEnabled: true },
    },
  });
  await detectCompany(companyA);
  const under = await prisma.operationalAlert.findFirst({ where: { companyId: companyA, anomalyKey: `coverage:${vacationId}` } });
  assert.equal(under.alertType, 'sous_effectif');

  const cancelled = await seedVacation({
    startsAt: new Date(Date.now() - 10 * 60 * 1000),
    endsAt: new Date(Date.now() + 3600 * 1000),
    cancelled: true,
  });
  await detectCompany(companyA);
  const cancelledAlert = await prisma.operationalAlert.findFirst({
    where: { companyId: companyA, anomalyKey: `late:${cancelled}:${ids.agentA}`, status: { notIn: ['resolue', 'cloturee', 'annulee'] } },
  });
  assert.equal(cancelledAlert, null);

  await closeActiveSessions();
  const original = await seedVacation({
    startsAt: new Date(Date.now() - 10 * 60 * 1000),
    endsAt: new Date(Date.now() + 2 * 3600 * 1000),
  });
  const replacement = await seedVacation({
    startsAt: new Date(Date.now() - 5 * 60 * 1000),
    endsAt: new Date(Date.now() + 2 * 3600 * 1000),
    replacementOfId: original,
  });
  await detectCompany(companyA);
  const relief = await prisma.operationalAlert.findFirst({ where: { companyId: companyA, anomalyKey: `relief:${replacement}` } });
  assert.ok(relief);
  assert.equal(relief.alertType, 'releve_manquante');
});

test('vacation traversant minuit et changement d’heure', { skip }, async () => {
  await closeActiveSessions();
  const { detectCompany } = await import('./lib/supervisionDetect.js');
  const { plannedWindow, zonedLocalToUtc } = await import('./lib/clockingTime.js');
  const overnight = plannedWindow({ date: '2026-03-28', startTime: '22:00', endTime: '06:00' });
  assert.ok(overnight.end > overnight.start);
  assert.equal((overnight.end - overnight.start) / 3600000, 8);
  const dst = zonedLocalToUtc('2026-03-29', '03:30');
  assert.ok(dst instanceof Date);
  const vacationId = await seedVacation({
    startsAt: new Date(Date.now() - 3 * 3600 * 1000),
    endsAt: new Date(Date.now() + 5 * 3600 * 1000),
  });
  await prisma.vacation.update({ where: { id: vacationId }, data: { timezone: 'Europe/Paris' } });
  await detectCompany(companyA);
  const overnightAlert = await prisma.operationalAlert.findFirst({
    where: { companyId: companyA, anomalyKey: `late:${vacationId}:${ids.agentA}` },
  });
  assert.ok(overnightAlert);
  assert.equal(overnightAlert.details.timezone, 'Europe/Paris');
});

test('GPS obsolète, sortie de périmètre, pause et hors service', { skip }, async () => {
  await closeActiveSessions();
  const { detectCompany } = await import('./lib/supervisionDetect.js');
  const session = await prisma.serviceSession.create({
    data: {
      id: randomUUID(), companyId: companyA, agentId: ids.agentA, siteId: ids.siteA, postId: ids.postA,
      status: 'open', openedAt: new Date(), policySnapshot: { gpsTrackingEnabled: true },
    },
  });
  assert.ok(session);
  await prisma.serviceGpsPoint.create({
    data: {
      id: randomUUID(), companyId: companyA, sessionId: session.id, agentId: ids.agentA,
      latitude: 48.9, longitude: 2.4, accuracyM: 8, capturedAt: new Date(), status: 'outside',
    },
  });
  await detectCompany(companyA);
  const exit = await prisma.operationalAlert.findFirst({ where: { companyId: companyA, alertType: 'sortie_perimetre' } });
  assert.ok(exit);

  await prisma.serviceGpsPoint.deleteMany({ where: { companyId: companyA, sessionId: session.id } });
  await prisma.serviceGpsPoint.create({
    data: {
      id: randomUUID(), companyId: companyA, sessionId: session.id, agentId: ids.agentA,
      latitude: 48.8566, longitude: 2.3522, accuracyM: 8, capturedAt: new Date(Date.now() - 20 * 60 * 1000), status: 'recorded',
    },
  });
  await detectCompany(companyA);
  const stale = await prisma.operationalAlert.findFirst({ where: { companyId: companyA, alertType: 'gps_obsolete' } });
  assert.ok(stale);

  const closed = await api('POST', `/api/clocking/${session.id}/admin-close`, {
    token: tokens.adminA,
    body: { reason: 'Clôture administrative de test', idempotency_key: randomUUID() },
  });
  assert.equal(closed.status, 200);
  const gps = await api('POST', `/api/clocking/${session.id}/positions`, {
    token: tokens.agentA,
    body: { latitude: 48.8566, longitude: 2.3522, accuracy_m: 8, captured_at: new Date().toISOString() },
  });
  assert.equal(gps.status, 403);
});

test('perte de communication, batterie faible, pause excessive, consignes et qualifications', { skip }, async () => {
  await closeActiveSessions();
  const { detectCompany } = await import('./lib/supervisionDetect.js');
  await prisma.deviceHeartbeat.updateMany({
    where: { companyId: companyA },
    data: { lastCommunicationAt: new Date(Date.now() - 10 * 60 * 1000), batteryLevel: 9, cause: 'etat_inconnu' },
  });
  const session = await prisma.serviceSession.create({
    data: {
      id: randomUUID(), companyId: companyA, agentId: ids.agentA, siteId: ids.siteA, postId: ids.postA,
      status: 'paused', openedAt: new Date(Date.now() - 3600000), plannedEndAt: new Date(Date.now() - 60000),
      policySnapshot: { gpsTrackingEnabled: true, gpsDuringPause: false },
    },
  });
  await prisma.servicePause.create({
    data: { id: randomUUID(), companyId: companyA, sessionId: session.id, startedAt: new Date(Date.now() - 45 * 60000) },
  });
  const instruction = await prisma.instruction.create({
    data: { id: randomUUID(), companyId: companyA, siteId: ids.siteA, kind: 'permanente', urgent: true, ackRequired: true, currentVersion: 1 },
  });
  await prisma.instructionVersion.create({
    data: { id: randomUUID(), companyId: companyA, instructionId: instruction.id, version: 1, title: 'Urgente', body: 'Lire', createdBy: ids.adminA },
  });
  const qual = await prisma.qualification.create({
    data: { id: randomUUID(), companyId: companyA, code: 'SSIAP1', label: 'SSIAP 1' },
  });
  await prisma.agentQualification.create({
    data: { id: randomUUID(), companyId: companyA, agentId: ids.agentA, qualificationId: qual.id, expiresAt: new Date(Date.now() - 86400000) },
  });
  await detectCompany(companyA);
  assert.ok(await prisma.operationalAlert.findFirst({ where: { companyId: companyA, alertType: 'perte_communication' } }));
  assert.ok(await prisma.operationalAlert.findFirst({ where: { companyId: companyA, alertType: 'batterie_faible' } }));
  assert.ok(await prisma.operationalAlert.findFirst({ where: { companyId: companyA, alertType: 'pause_excessive' } }));
  assert.ok(await prisma.operationalAlert.findFirst({ where: { companyId: companyA, alertType: 'consigne_urgente' } }));
  const expiredQual = await prisma.operationalAlert.findFirst({ where: { companyId: companyA, alertType: 'qualification_expiree' } });
  assert.equal(expiredQual.details.official_external_check, false);

  const unread = await prisma.instruction.create({
    data: { id: randomUUID(), companyId: companyA, siteId: ids.siteA, kind: 'permanente', urgent: false, ackRequired: true, currentVersion: 1 },
  });
  await prisma.instructionVersion.create({
    data: { id: randomUUID(), companyId: companyA, instructionId: unread.id, version: 1, title: 'Obligatoire', body: 'Lire', createdBy: ids.adminA },
  });
  await prisma.sitePolicy.update({
    where: { id: `${companyA}-policy` },
    data: { payload: { prise_de_service: { vacationRequired: false, gpsTrackingEnabled: true, gpsDuringPause: false, qualifications: ['qual-missing-lot6'] } } },
  });
  await detectCompany(companyA);
  assert.ok(await prisma.operationalAlert.findFirst({ where: { companyId: companyA, alertType: 'consigne_non_lue' } }));
  assert.ok(await prisma.operationalAlert.findFirst({ where: { companyId: companyA, alertType: 'qualification_manquante' } }));
});

test('rondes manquées, incomplètes et aléatoires', { skip }, async () => {
  await closeActiveSessions();
  const { detectCompany } = await import('./lib/supervisionDetect.js');
  const { generateDueRandomRounds, visibleSchedulesForAgent } = await import('./lib/randomRoundPlanner.js');
  const template = await api('POST', '/api/rounds/templates', {
    token: tokens.adminA,
    body: { site_id: ids.siteA, name: 'Ronde lot6', random: true, checkpoints: [{ name: 'P1', required: true, sequence: 1 }] },
  });
  assert.equal(template.status, 201);
  const schedule = await prisma.roundSchedule.create({
    data: {
      id: randomUUID(), companyId: companyA, templateId: template.body.id || template.body.templateId, siteId: ids.siteA,
      kind: 'planifiee', startsAt: new Date(Date.now() - 3600000), status: 'disponible',
    },
  });
  await prisma.roundRun.create({
    data: {
      id: randomUUID(), companyId: companyA, templateId: schedule.templateId, agentId: ids.agentA, siteId: ids.siteA,
      status: 'en_cours', rulesSnapshot: { checkpoints: [{ id: 'cp1', required: true }] }, startedAt: new Date(),
    },
  });
  await prisma.randomRoundPlan.create({
    data: {
      id: randomUUID(), companyId: companyA, templateId: schedule.templateId, siteId: ids.siteA,
      windowStart: new Date(Date.now() - 60000), windowEnd: new Date(Date.now() + 3600000), frequency: 1,
    },
  });
  await prisma.serviceSession.create({
    data: {
      id: randomUUID(), companyId: companyA, agentId: ids.agentA, siteId: ids.siteA, status: 'open',
      openedAt: new Date(), policySnapshot: {},
    },
  });
  const generated = await generateDueRandomRounds();
  assert.ok(generated.length >= 1);
  const hidden = visibleSchedulesForAgent([
    { kind: 'aleatoire', startsAt: new Date(Date.now() + 3600000) },
    { kind: 'planifiee', startsAt: new Date(Date.now() + 3600000) },
  ]);
  assert.equal(hidden.length, 1);
  await detectCompany(companyA);
  assert.ok(await prisma.operationalAlert.findFirst({ where: { companyId: companyA, alertType: 'ronde_manquee' } }));
  assert.ok(await prisma.operationalAlert.findFirst({ where: { companyId: companyA, alertType: 'ronde_incomplete' } }));
});

test('expiration des demandes, déduplication, concurrence, redémarrage et reprise', { skip }, async () => {
  await closeActiveSessions();
  const { detectCompany } = await import('./lib/supervisionDetect.js');
  const { runWorkerOnce, recoverStuckJobs, claimJob } = await import('./lib/workerEngine.js');
  await prisma.serviceSession.create({
    data: {
      id: randomUUID(), companyId: companyA, agentId: ids.agentA, siteId: ids.siteA, status: 'pending',
      pendingExpiresAt: new Date(Date.now() - 1000),
    },
  });
  await detectCompany(companyA);
  const expired = await prisma.serviceSession.findFirst({ where: { companyId: companyA, refusalReason: 'Demande expirée.' } });
  assert.ok(expired);

  await detectCompany(companyA);
  await detectCompany(companyA);
  const lateAlerts = await prisma.operationalAlert.findMany({
    where: { companyId: companyA, anomalyKey: `late:${ids.vacationLate}:${ids.agentA}`, status: { notIn: ['resolue', 'cloturee', 'annulee'] } },
  });
  assert.equal(lateAlerts.length, 1);

  await prisma.workerJob.create({
    data: { id: randomUUID(), kind: 'supervision_tick', idempotencyKey: `lot6-test-${randomUUID()}`, status: 'pending', payload: { companyId: companyA } },
  });
  const [a, b] = await Promise.all([claimJob('w1'), claimJob('w2')]);
  const claimed = [a, b].filter(Boolean);
  assert.ok(claimed.length >= 1);
  if (a && b) assert.notEqual(a.id, b.id);

  await prisma.workerJob.create({
    data: {
      id: randomUUID(), kind: 'notification_tick', idempotencyKey: `lot6-test-stuck-${randomUUID()}`,
      status: 'running', lockedBy: 'dead', lockedUntil: new Date(Date.now() - 1000),
    },
  });
  const recovered = await recoverStuckJobs();
  assert.ok(recovered >= 1);

  process.env.PHOENIX_TEST_FAIL_WORKER = '1';
  const failJob = await prisma.workerJob.create({
    data: { id: randomUUID(), kind: 'supervision_tick', idempotencyKey: `lot6-test-fail-${randomUUID()}`, status: 'pending', payload: { companyId: companyA } },
  });
  const { executeClaimedJob } = await import('./lib/workerEngine.js');
  await prisma.workerJob.update({ where: { id: failJob.id }, data: { status: 'running', attempts: 1, lockedBy: 'w-fail' } });
  await executeClaimedJob({ ...failJob, attempts: 1, maxAttempts: 8 }, 'w-fail');
  delete process.env.PHOENIX_TEST_FAIL_WORKER;
  const retried = await prisma.workerJob.findUnique({ where: { id: failJob.id } });
  assert.equal(retried.status, 'retry');
  await executeClaimedJob({ ...retried, attempts: 2, maxAttempts: 8 }, 'w-recover');
  const recoveredJob = await prisma.workerJob.findUnique({ where: { id: failJob.id } });
  assert.equal(recoveredJob.status, 'success');
});

test('notifications, escalade, acquittement, résolution, réapparition et absence de destinataire', { skip }, async () => {
  const { processNotificationQueue } = await import('./lib/notificationService.js');
  const { escalateDueAlerts } = await import('./lib/escalationService.js');
  const { upsertAnomaly } = await import('./lib/alertService.js');
  const alert = await prisma.operationalAlert.findFirst({ where: { companyId: companyA, status: { notIn: ['resolue', 'cloturee', 'annulee'] } } });
  assert.ok(alert);
  process.env.PHOENIX_TEST_FAIL_NOTIFY = '1';
  await prisma.notificationDelivery.create({
    data: {
      id: randomUUID(), companyId: companyA, alertId: alert.id, idempotencyKey: `lot6-notify-${randomUUID()}`,
      channel: 'interne', recipient: `interne:${companyA}`, status: 'en_attente',
    },
  });
  const failed = await processNotificationQueue();
  assert.ok(failed.some((row) => row.status === 'echec'));
  delete process.env.PHOENIX_TEST_FAIL_NOTIFY;
  await prisma.notificationDelivery.updateMany({
    where: { companyId: companyA, status: 'echec' },
    data: { nextAttemptAt: new Date(Date.now() - 1000), attempts: 1 },
  });
  const retried = await processNotificationQueue();
  assert.ok(retried.some((row) => row.status === 'livree' || row.status === 'echec'));

  await prisma.operationalAlert.update({ where: { id: alert.id }, data: { openedAt: new Date(Date.now() - 20 * 60 * 1000), acknowledgedAt: null, status: 'ouverte', severity: 'critique' } });
  const escalated = await escalateDueAlerts();
  assert.ok(escalated.length >= 1);
  const missing = await prisma.operationalAlert.findFirst({ where: { companyId: companyA, alertType: 'absence_destinataire' } });
  assert.ok(missing);

  const ack = await api('POST', `/api/supervision/alerts/${alert.id}/ack`, { token: tokens.adminA, body: { comment: 'Vu' } });
  assert.equal(ack.status, 200);
  assert.equal(ack.body.status, 'acquittee');
  assert.equal(ack.body.acknowledged_not_resolved, true);
  const supervisorDenied = await api('POST', `/api/supervision/alerts/${alert.id}/resolve`, {
    token: tokens.supervisor,
    body: { reason: 'Tentative', allowSupervisorCritical: true },
  });
  assert.equal(supervisorDenied.status, 403);
  const resolved = await api('POST', `/api/supervision/alerts/${alert.id}/resolve`, { token: tokens.adminA, body: { reason: 'Traité' } });
  assert.equal(resolved.status, 200);

  const again = await upsertAnomaly(
    { sub: ids.adminA, email: `admin-a-${companyA}@lot6.test`, role: 'admin', companyId: companyA },
    { anomalyKey: alert.anomalyKey, alertType: alert.alertType, title: alert.title, siteId: alert.siteId },
  );
  assert.equal(again.created, true);
  assert.equal(again.alert.generation, alert.generation + 1);
});

test('permissions, isolation, audit, export et GPS non autorisé', { skip }, async () => {
  const agentOverview = await api('GET', '/api/supervision/overview', { token: tokens.agentA });
  assert.equal(agentOverview.status, 403);
  const foreign = await api('GET', '/api/supervision/alerts', { token: tokens.adminB });
  assert.equal(foreign.status, 200);
  assert.equal((foreign.body || []).length, 0);

  const alert = await prisma.operationalAlert.findFirst({ where: { companyId: companyA } });
  const stolen = await api('GET', `/api/supervision/alerts/${alert.id}`, { token: tokens.adminB });
  assert.equal(stolen.status, 404);

  process.env.PHOENIX_TEST_FAIL_AUDIT = '1';
  const auditFail = await api('POST', `/api/supervision/alerts/${alert.id}/comment`, { token: tokens.adminA, body: { comment: 'x' } });
  delete process.env.PHOENIX_TEST_FAIL_AUDIT;
  assert.equal(auditFail.status, 500);

  const exportDenied = await api('GET', '/api/supervision/reports/quotidien', { token: tokens.agentA });
  assert.equal(exportDenied.status, 403);
  const exportOk = await api('GET', '/api/supervision/reports/quotidien?format=xlsx', { token: tokens.adminA });
  assert.equal(exportOk.status, 200);

  const gpsDenied = await api('GET', '/api/supervision/map', { token: tokens.supervisor });
  assert.equal(gpsDenied.status, 403);
  const gpsOk = await api('GET', '/api/supervision/map', { token: tokens.adminA });
  assert.equal(gpsOk.status, 200);
  assert.equal(gpsOk.body.client_portal_auto_share, false);

  const health = await api('GET', '/health/worker');
  assert.ok([200, 503].includes(health.status));
});
