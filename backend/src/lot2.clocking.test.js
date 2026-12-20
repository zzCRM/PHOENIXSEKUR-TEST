import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import express from 'express';
import { assertLocalTestDatabase } from './lib/localDbGuard.js';

const enabled = Boolean(process.env.DATABASE_URL);
const skip = enabled ? false : 'DATABASE_URL absent';

let server;
let base;
let prisma;
let signToken;
const companyA = `c2a-${randomUUID().slice(0, 8)}`;
const companyB = `c2b-${randomUUID().slice(0, 8)}`;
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

  tokens.agentA = signToken({ id: 'user-agent-a', email: 'agent-a@lot2.test', role: 'agent', companyId: companyA });
  tokens.agentOrphan = signToken({ id: 'user-orphan', email: 'orphan@lot2.test', role: 'agent', companyId: companyA });
  tokens.adminA = signToken({ id: 'user-admin-a', email: 'admin-a@lot2.test', role: 'admin', companyId: companyA });
  tokens.adminB = signToken({ id: 'user-admin-b', email: 'admin-b@lot2.test', role: 'admin', companyId: companyB });
  tokens.agentB = signToken({ id: 'user-agent-b', email: 'agent-b@lot2.test', role: 'agent', companyId: companyB });

  await prisma.company.createMany({ data: [{ id: companyA }, { id: companyB }], skipDuplicates: true });
  ids.agentA = `${companyA}-agent`;
  ids.agentFree = `${companyA}-free`;
  ids.siteA = `${companyA}-site`;
  ids.siteOther = `${companyA}-other`;
  ids.siteB = `${companyB}-site`;
  ids.postA = `${companyA}-post`;
  ids.qual = `${companyA}-qual`;
  const windowStart = parisStamp(-20);
  const windowEnd = parisStamp(180);
  const lateStart = parisStamp(-180);

  await prisma.agent.create({ data: { id: ids.agentA, companyId: companyA, data: { email: 'agent-a@lot2.test', status: 'actif', site_ids: [ids.siteA], user_id: 'user-agent-a' } } });
  await prisma.agent.create({ data: { id: ids.agentFree, companyId: companyA, data: { email: 'free-a@lot2.test', status: 'actif', site_ids: [ids.siteA] } } });
  await prisma.agent.create({ data: { id: `${companyB}-agent`, companyId: companyB, data: { email: 'agent-b@lot2.test', status: 'actif', site_ids: [`${companyB}-site`], user_id: 'user-agent-b' } } });
  await prisma.site.create({ data: { id: ids.siteA, companyId: companyA, data: { name: 'Site A', agent_ids: [ids.agentA], latitude: 48.8566, longitude: 2.3522, geofence_radius: 200, nfc_tag_id: '04AABBCC' } } });
  await prisma.site.create({ data: { id: ids.siteOther, companyId: companyA, data: { name: 'Autre site', agent_ids: [] } } });
  await prisma.site.create({ data: { id: ids.siteB, companyId: companyB, data: { name: 'Site B', agent_ids: [`${companyB}-agent`] } } });
  await prisma.securityPost.create({ data: { id: ids.postA, companyId: companyA, siteId: ids.siteA, name: 'Poste A' } });
  await prisma.qualification.create({ data: { id: ids.qual, companyId: companyA, code: 'SSIAP1', label: 'SSIAP 1' } });
  await prisma.sitePolicy.create({
    data: {
      id: `${companyA}-policy`,
      companyId: companyA,
      siteId: ids.siteA,
      payload: { prise_de_service: { vacationRequired: true, earlyToleranceMinutes: 10, lateThresholdMinutes: 1440, pauseAllowed: true, derogationAllowed: true } },
    },
  });
  ids.missionOk = `${companyA}-mission`;
  ids.missionEarly = `${companyA}-early`;
  ids.missionLate = `${companyA}-late`;
  await prisma.mission.create({
    data: { id: ids.missionOk, companyId: companyA, data: { site_id: ids.siteA, agent_id: ids.agentA, date: windowStart.date, start_time: windowStart.time, end_time: windowEnd.time } },
  });
  await prisma.mission.create({
    data: { id: ids.missionLate, companyId: companyA, data: { site_id: ids.siteA, agent_id: ids.agentA, date: lateStart.date, start_time: lateStart.time, end_time: windowEnd.time } },
  });
  await prisma.mission.create({
    data: { id: ids.missionEarly, companyId: companyA, data: { site_id: ids.siteA, agent_id: ids.agentA, date: '2099-01-01', start_time: '08:00', end_time: '16:00' } },
  });
  await prisma.mission.create({
    data: { id: `${companyA}-unassigned`, companyId: companyA, data: { site_id: ids.siteA, agent_id: ids.agentFree, date: windowStart.date, start_time: windowStart.time, end_time: windowEnd.time } },
  });
});

after(async () => {
  if (!enabled) return;
  const companies = [companyA, companyB];
  const { cleanupLot4CompanyRows } = await import('./lib/lot4TestCleanup.js');
  await cleanupLot4CompanyRows(prisma, companies);
  await prisma.clockingIdempotency.deleteMany({ where: { companyId: { in: companies } } });
  await prisma.serviceGpsPoint.deleteMany({ where: { companyId: { in: companies } } });
  await prisma.serviceExtension.deleteMany({ where: { companyId: { in: companies } } });
  await prisma.siteQrUsage.deleteMany({ where: { companyId: { in: companies } } });
  await prisma.siteQrCredential.deleteMany({ where: { companyId: { in: companies } } });
  await prisma.proofChallenge.deleteMany({ where: { companyId: { in: companies } } });
  await prisma.agentUserLink.deleteMany({ where: { companyId: { in: companies } } });
  await prisma.serviceProof.deleteMany({ where: { companyId: { in: companies } } });
  await prisma.servicePause.deleteMany({ where: { companyId: { in: companies } } });
  await prisma.serviceCorrection.deleteMany({ where: { companyId: { in: companies } } });
  await prisma.serviceSession.deleteMany({ where: { companyId: { in: companies } } });
  await prisma.priseDeService.deleteMany({ where: { companyId: { in: companies } } });
  await prisma.agentQualification.deleteMany({ where: { companyId: { in: companies } } });
  await prisma.qualification.deleteMany({ where: { companyId: { in: companies } } });
  await prisma.postPolicy.deleteMany({ where: { companyId: { in: companies } } });
  await prisma.sitePolicy.deleteMany({ where: { companyId: { in: companies } } });
  await prisma.vacationAssignment.deleteMany({ where: { companyId: { in: companies } } });
  await prisma.vacation.deleteMany({ where: { companyId: { in: companies } } });
  await prisma.securityPost.deleteMany({ where: { companyId: { in: companies } } });
  await prisma.mission.deleteMany({ where: { companyId: { in: companies } } });
  await prisma.site.deleteMany({ where: { companyId: { in: companies } } });
  await prisma.agent.deleteMany({ where: { companyId: { in: companies } } });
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
    ...extra,
  };
}

test('prise autorisée', { skip }, async () => {
  const result = await api('POST', '/api/clocking/start', { token: tokens.agentA, body: startBody() });
  assert.equal(result.status, 201);
  assert.equal(result.body.status, 'open');
  assert.equal(result.body.confirmed, true);
  ids.session = result.body.id;
  const current = await api('GET', '/api/clocking/current', { token: tokens.agentA });
  assert.equal(current.status, 200);
  assert.equal(current.body.id, ids.session);
  const projection = await prisma.priseDeService.findUnique({ where: { id: ids.session } });
  assert.equal(projection.data.session_id, ids.session);
  assert.equal(projection.data.clocking_status, 'open');
});

test('agent sans fiche refusé', { skip }, async () => {
  const result = await api('POST', '/api/clocking/start', { token: tokens.agentOrphan, body: startBody() });
  assert.equal(result.status, 403);
  assert.equal(result.body.code, 'fiche_absente');
});

test('agent non affecté refusé', { skip }, async () => {
  const token = signToken({ id: 'user-free', email: 'free-a@lot2.test', role: 'agent', companyId: companyA });
  const result = await api('POST', '/api/clocking/start', {
    token,
    body: startBody({ mission_id: ids.missionOk }),
  });
  assert.equal(result.status, 403);
});

test('site non autorisé refusé', { skip }, async () => {
  const result = await api('POST', '/api/clocking/start', { token: tokens.agentA, body: startBody({ site_id: ids.siteOther, post_id: undefined }) });
  assert.equal(result.status, 403);
});

test('poste non autorisé refusé', { skip }, async () => {
  const result = await api('POST', '/api/clocking/start', { token: tokens.agentA, body: startBody({ post_id: 'poste-inconnu' }) });
  assert.equal(result.status, 403);
});

test('vacation inexistante refusée', { skip }, async () => {
  const result = await api('POST', '/api/clocking/start', { token: tokens.agentA, body: startBody({ mission_id: 'mission-inconnue' }) });
  assert.equal(result.status, 404);
});

test('prise trop anticipée refusée', { skip }, async () => {
  const result = await api('POST', '/api/clocking/start', { token: tokens.agentA, body: startBody({ mission_id: ids.missionEarly }) });
  assert.equal(result.status, 403);
  assert.equal(result.body.code, 'prise_trop_anticipee');
});

test('retard selon politique refusé sans dérogation', { skip }, async () => {
  await prisma.sitePolicy.update({
    where: { companyId_siteId: { companyId: companyA, siteId: ids.siteA } },
    data: { payload: { prise_de_service: { vacationRequired: true, earlyToleranceMinutes: 10, lateThresholdMinutes: 15, derogationAllowed: true } } },
  });
  const result = await api('POST', '/api/clocking/start', { token: tokens.agentA, body: startBody({ mission_id: ids.missionLate }) });
  assert.equal(result.status, 403);
  assert.equal(result.body.code, 'retard');
  await prisma.sitePolicy.update({
    where: { companyId_siteId: { companyId: companyA, siteId: ids.siteA } },
    data: { payload: { prise_de_service: { vacationRequired: true, earlyToleranceMinutes: 10, lateThresholdMinutes: 1440, pauseAllowed: true, derogationAllowed: true } } },
  });
});

test('identifiant agent transmis sans rattachement refusé', { skip }, async () => {
  const result = await api('POST', '/api/clocking/start', {
    token: tokens.agentA,
    body: startBody({ agent_id: ids.agentFree }),
  });
  assert.equal(result.status, 403);
  assert.equal(result.body.code, 'agent_non_rattache');
});

test('CRUD générique ne contourne pas le moteur', { skip }, async () => {
  const created = await api('POST', '/api/entities/PriseDeService', { token: tokens.agentA, body: { site_id: ids.siteA, status: 'en_service' } });
  assert.equal(created.status, 403);
  const updated = await api('PUT', `/api/entities/PriseDeService/${ids.session}`, { token: tokens.adminA, body: { status: 'termine' } });
  assert.equal(updated.status, 403);
});

test('deuxième prise pendant un service ouvert refusée', { skip }, async () => {
  const result = await api('POST', '/api/clocking/start', { token: tokens.agentA, body: startBody() });
  assert.equal(result.status, 409);
});

test('pause puis deuxième prise refusée', { skip }, async () => {
  const pause = await api('POST', `/api/clocking/${ids.session}/pause/start`, { token: tokens.agentA, body: { idempotency_key: randomUUID() } });
  assert.equal(pause.status, 200);
  assert.equal(pause.body.status, 'paused');
  const second = await api('POST', '/api/clocking/start', { token: tokens.agentA, body: startBody() });
  assert.equal(second.status, 409);
  const endDuringPause = await api('POST', `/api/clocking/${ids.session}/end`, { token: tokens.agentA, body: { idempotency_key: randomUUID() } });
  assert.equal(endDuringPause.status, 409);
  const resume = await api('POST', `/api/clocking/${ids.session}/pause/end`, { token: tokens.agentA, body: { idempotency_key: randomUUID() } });
  assert.equal(resume.body.status, 'open');
});

test('deux pauses simultanées refusées par PostgreSQL', { skip }, async () => {
  await prisma.serviceSession.update({ where: { id: ids.session }, data: { status: 'paused' } });
  const first = prisma.servicePause.create({ data: { id: randomUUID(), companyId: companyA, sessionId: ids.session } });
  const second = prisma.servicePause.create({ data: { id: randomUUID(), companyId: companyA, sessionId: ids.session } });
  const results = await Promise.allSettled([first, second]);
  assert.equal(results.filter((item) => item.status === 'fulfilled').length, 1);
  await prisma.servicePause.updateMany({ where: { sessionId: ids.session, endedAt: null }, data: { endedAt: new Date() } });
  await prisma.serviceSession.update({ where: { id: ids.session }, data: { status: 'open' } });
});

test('requête répétée après coupure réseau reste idempotente', { skip }, async () => {
  const key = randomUUID();
  const body = { idempotency_key: key };
  const first = await api('POST', `/api/clocking/${ids.session}/pause/start`, { token: tokens.agentA, body });
  const second = await api('POST', `/api/clocking/${ids.session}/pause/start`, { token: tokens.agentA, body });
  assert.equal(first.body.status, 'paused');
  assert.equal(second.body.status, 'paused');
  assert.equal(second.body.id, first.body.id);
  await api('POST', `/api/clocking/${ids.session}/pause/end`, { token: tokens.agentA, body: { idempotency_key: randomUUID() } });
});

test('fin répétée reste stable et un service clôturé ne se rouvre pas', { skip }, async () => {
  const key = randomUUID();
  const first = await api('POST', `/api/clocking/${ids.session}/end`, { token: tokens.agentA, body: { idempotency_key: key } });
  const second = await api('POST', `/api/clocking/${ids.session}/end`, { token: tokens.agentA, body: { idempotency_key: key } });
  assert.equal(first.body.status, 'closed');
  assert.equal(second.body.status, 'closed');
  const reopen = await api('POST', `/api/clocking/${ids.session}/pause/start`, { token: tokens.agentA, body: { idempotency_key: randomUUID() } });
  assert.equal(reopen.status, 409);
  const generic = await api('PUT', `/api/entities/PriseDeService/${ids.session}`, { token: tokens.adminA, body: { status: 'en_service' } });
  assert.equal(generic.status, 403);
  const closed = await prisma.serviceSession.findUnique({ where: { id: ids.session } });
  assert.equal(closed.status, 'closed');
});

test('accès interentreprises refusé', { skip }, async () => {
  const result = await api('POST', `/api/clocking/${ids.session}/correction`, {
    token: tokens.adminB,
    body: { reason: 'tentative', idempotency_key: randomUUID() },
  });
  assert.equal(result.status, 404);
});

test('dérogation sans motif refusée, agent non habilité, responsable autorisé', { skip }, async () => {
  const started = await api('POST', '/api/clocking/start', {
    token: tokens.agentA,
    body: startBody({ request_derogation: true, reason: 'Retard train' }),
  });
  assert.equal(started.status, 202);
  assert.equal(started.body.status, 'derogation_pending');
  assert.equal(started.body.confirmed, false);
  const noReason = await api('POST', `/api/clocking/${started.body.id}/derogation`, { token: tokens.agentA, body: { idempotency_key: randomUUID() } });
  assert.equal(noReason.status, 400);
  const agentDecide = await api('POST', `/api/clocking/${started.body.id}/derogation`, {
    token: tokens.agentA,
    body: { decision: 'approve', reason: 'ok', idempotency_key: randomUUID() },
  });
  assert.equal(agentDecide.status, 403);
  const approved = await api('POST', `/api/clocking/${started.body.id}/derogation`, {
    token: tokens.adminA,
    body: { decision: 'approve', reason: 'Motif accepté', idempotency_key: randomUUID() },
  });
  assert.equal(approved.body.status, 'open');
  const correction = await api('POST', `/api/clocking/${approved.body.id}/correction`, {
    token: tokens.adminA,
    body: { reason: 'Correction administrative', idempotency_key: randomUUID() },
  });
  assert.equal(correction.status, 200);
  const original = await prisma.serviceSession.findUnique({ where: { id: approved.body.id } });
  assert.equal(original.status, 'open');
  const corrections = await prisma.serviceCorrection.findMany({ where: { sessionId: approved.body.id } });
  assert.equal(corrections.length, 1);
  await api('POST', `/api/clocking/${approved.body.id}/end`, { token: tokens.agentA, body: { idempotency_key: randomUUID() } });
});

test('preuve obligatoire absente ou non vérifiable refusée', { skip }, async () => {
  await prisma.sitePolicy.update({
    where: { companyId_siteId: { companyId: companyA, siteId: ids.siteA } },
    data: { payload: { prise_de_service: { vacationRequired: true, lateThresholdMinutes: 1440, nfcRequired: true, photoRequired: true, qrRequired: true } } },
  });
  const missing = await api('POST', '/api/clocking/start', { token: tokens.agentA, body: startBody() });
  assert.equal(missing.status, 403);
  await prisma.site.update({ where: { id: ids.siteA }, data: { data: { name: 'Site A', agent_ids: [ids.agentA], latitude: 48.8566, longitude: 2.3522 } } });
  await prisma.sitePolicy.update({
    where: { companyId_siteId: { companyId: companyA, siteId: ids.siteA } },
    data: { payload: { prise_de_service: { vacationRequired: true, lateThresholdMinutes: 1440, nfcRequired: true } } },
  });
  const unverifiable = await api('POST', '/api/clocking/start', { token: tokens.agentA, body: startBody({ nfc_tag_id: '04AABBCC' }) });
  assert.equal(unverifiable.body.code, 'preuve_nfc_non_verifiable');
  await prisma.site.update({
    where: { id: ids.siteA },
    data: { data: { name: 'Site A', agent_ids: [ids.agentA], latitude: 48.8566, longitude: 2.3522, geofence_radius: 200, nfc_tag_id: '04AABBCC' } },
  });
  await prisma.sitePolicy.update({
    where: { companyId_siteId: { companyId: companyA, siteId: ids.siteA } },
    data: { payload: { prise_de_service: { vacationRequired: true, earlyToleranceMinutes: 10, lateThresholdMinutes: 1440 } } },
  });
});

test('preuve GPS obligatoire non vérifiable refusée', { skip }, async () => {
  await prisma.site.update({
    where: { id: ids.siteA },
    data: { data: { name: 'Site A', agent_ids: [ids.agentA], nfc_tag_id: '04AABBCC' } },
  });
  await prisma.sitePolicy.update({
    where: { companyId_siteId: { companyId: companyA, siteId: ids.siteA } },
    data: { payload: { prise_de_service: { vacationRequired: true, lateThresholdMinutes: 1440, gpsRequired: true, geofenceRequired: true } } },
  });
  const result = await api('POST', '/api/clocking/start', {
    token: tokens.agentA,
    body: startBody({ latitude: 48.8566, longitude: 2.3522 }),
  });
  assert.equal(result.body.code, 'preuve_gps_non_verifiable');
  await prisma.site.update({
    where: { id: ids.siteA },
    data: { data: { name: 'Site A', agent_ids: [ids.agentA], latitude: 48.8566, longitude: 2.3522, geofence_radius: 200, nfc_tag_id: '04AABBCC' } },
  });
  await prisma.sitePolicy.update({
    where: { companyId_siteId: { companyId: companyA, siteId: ids.siteA } },
    data: { payload: { prise_de_service: { vacationRequired: true, lateThresholdMinutes: 1440 } } },
  });
});

test('preuve avancée de lot 3 exigée est refusée', { skip }, async () => {
  await prisma.sitePolicy.update({
    where: { companyId_siteId: { companyId: companyA, siteId: ids.siteA } },
    data: { payload: { prise_de_service: { vacationRequired: true, lateThresholdMinutes: 1440, requireNonce: true } } },
  });
  const result = await api('POST', '/api/clocking/start', { token: tokens.agentA, body: startBody() });
  assert.equal(result.body.code, 'challenge_requis');
  await prisma.sitePolicy.update({
    where: { companyId_siteId: { companyId: companyA, siteId: ids.siteA } },
    data: { payload: { prise_de_service: { vacationRequired: true, lateThresholdMinutes: 1440 } } },
  });
});

test('demande hors connexion autorisée reste non confirmée', { skip }, async () => {
  await prisma.sitePolicy.update({
    where: { companyId_siteId: { companyId: companyA, siteId: ids.siteA } },
    data: { payload: { prise_de_service: { vacationRequired: true, lateThresholdMinutes: 1440, offlinePendingAllowed: true } } },
  });
  const result = await api('POST', '/api/clocking/start', { token: tokens.agentA, body: startBody({ offline: true }) });
  assert.equal(result.status, 202);
  assert.equal(result.body.status, 'pending');
  assert.equal(result.body.confirmed, false);
  await prisma.serviceSession.update({ where: { id: result.body.id }, data: { status: 'closed', closedAt: new Date() } });
  await prisma.sitePolicy.update({
    where: { companyId_siteId: { companyId: companyA, siteId: ids.siteA } },
    data: { payload: { prise_de_service: { vacationRequired: true, lateThresholdMinutes: 1440 } } },
  });
});

test('qualification manquante ou expirée refusée', { skip }, async () => {
  await prisma.sitePolicy.update({
    where: { companyId_siteId: { companyId: companyA, siteId: ids.siteA } },
    data: { payload: { prise_de_service: { vacationRequired: true, lateThresholdMinutes: 1440, qualifications: [ids.qual] } } },
  });
  const missing = await api('POST', '/api/clocking/start', { token: tokens.agentA, body: startBody() });
  assert.equal(missing.body.code, 'qualification_manquante');
  await prisma.agentQualification.create({
    data: { id: randomUUID(), companyId: companyA, agentId: ids.agentA, qualificationId: ids.qual, expiresAt: new Date('2020-01-01') },
  });
  const expired = await api('POST', '/api/clocking/start', { token: tokens.agentA, body: startBody() });
  assert.equal(expired.body.code, 'qualification_expiree');
  await prisma.agentQualification.deleteMany({ where: { companyId: companyA } });
  await prisma.sitePolicy.update({
    where: { companyId_siteId: { companyId: companyA, siteId: ids.siteA } },
    data: { payload: { prise_de_service: { vacationRequired: true, lateThresholdMinutes: 1440 } } },
  });
});

test('échec d’audit annule l’opération critique', { skip }, async () => {
  process.env.PHOENIX_TEST_FAIL_AUDIT = '1';
  const result = await api('POST', '/api/clocking/start', { token: tokens.agentA, body: startBody() });
  delete process.env.PHOENIX_TEST_FAIL_AUDIT;
  assert.equal(result.status, 500);
  const open = await prisma.serviceSession.count({ where: { companyId: companyA, agentId: ids.agentA, status: { in: ['open', 'paused', 'pending', 'derogation_pending'] } } });
  assert.equal(open, 0);
});

test('deux prises simultanées : une seule acceptée', { skip }, async () => {
  const [a, b] = await Promise.all([
    api('POST', '/api/clocking/start', { token: tokens.agentA, body: startBody() }),
    api('POST', '/api/clocking/start', { token: tokens.agentA, body: startBody() }),
  ]);
  const statuses = [a.status, b.status].sort();
  assert.deepEqual(statuses, [201, 409]);
});
