import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import bcrypt from 'bcryptjs';
import express from 'express';
import { assertLocalTestDatabase } from './lib/localDbGuard.js';
import { parisDayBounds } from './lib/supervisionRounds.js';

const enabled = Boolean(process.env.DATABASE_URL);
const skip = enabled ? false : 'DATABASE_URL absent';

let server;
let base;
let prisma;
let signToken;
const companyA = `csr-a-${randomUUID().slice(0, 8)}`;
const companyB = `csr-b-${randomUUID().slice(0, 8)}`;
const tokens = {};
const ids = {};
const password = 'RoundLiveTest!';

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
  const { default: supervisionRoutes } = await import('./routes/supervision.js');
  const { default: roundRoutes } = await import('./routes/rounds.js');
  const { default: clockingRoutes } = await import('./routes/clocking.js');
  const app = express();
  app.use(express.json());
  app.use(authMiddleware);
  app.use('/api/supervision', supervisionRoutes);
  app.use('/api/rounds', roundRoutes);
  app.use('/api/clocking', clockingRoutes);
  await new Promise((resolve) => { server = app.listen(0, resolve); });
  base = `http://127.0.0.1:${server.address().port}`;

  await prisma.company.createMany({ data: [{ id: companyA }, { id: companyB }], skipDuplicates: true });
  const passwordHash = await bcrypt.hash(password, 10);
  ids.adminA = `admin-a-${companyA}`;
  ids.adminB = `admin-b-${companyB}`;
  ids.agentUser = `agent-a-${companyA}`;
  await prisma.user.create({ data: { id: ids.adminA, email: `admin-a-${companyA}@rounds.test`, passwordHash, role: 'admin', companyId: companyA } });
  await prisma.user.create({ data: { id: ids.adminB, email: `admin-b-${companyB}@rounds.test`, passwordHash, role: 'admin', companyId: companyB } });
  await prisma.user.create({ data: { id: ids.agentUser, email: `agent-a-${companyA}@rounds.test`, passwordHash, role: 'agent', companyId: companyA } });
  tokens.adminA = signToken({ id: ids.adminA, email: `admin-a-${companyA}@rounds.test`, role: 'admin', companyId: companyA, tokenVersion: 0 });
  tokens.adminB = signToken({ id: ids.adminB, email: `admin-b-${companyB}@rounds.test`, role: 'admin', companyId: companyB, tokenVersion: 0 });
  tokens.agentA = signToken({ id: ids.agentUser, email: `agent-a-${companyA}@rounds.test`, role: 'agent', companyId: companyA, tokenVersion: 0 });

  ids.agentA = `${companyA}-agent`;
  ids.siteA = `${companyA}-site`;
  ids.siteA2 = `${companyA}-site2`;
  await prisma.agent.create({ data: { id: ids.agentA, companyId: companyA, data: { email: `agent-a-${companyA}@rounds.test`, first_name: 'Karim', last_name: 'Ronde', status: 'actif', site_ids: [ids.siteA], user_id: ids.agentUser } } });
  await prisma.agentUserLink.create({ data: { id: randomUUID(), companyId: companyA, userId: ids.agentUser, agentId: ids.agentA, linkedBy: ids.adminA } });
  await prisma.site.create({ data: { id: ids.siteA, companyId: companyA, data: { name: 'Site Nord', latitude: 48.8566, longitude: 2.3522 } } });
  await prisma.site.create({ data: { id: ids.siteA2, companyId: companyA, data: { name: 'Site Sud' } } });
  await prisma.pointeau.create({ data: { id: `${companyA}-pt1`, companyId: companyA, siteId: ids.siteA, status: 'actif', tagKey: '04aaaa01', data: { name: 'P1', latitude: 48.8566, longitude: 2.3522 } } });
  await prisma.pointeau.create({ data: { id: `${companyA}-pt2`, companyId: companyA, siteId: ids.siteA, status: 'actif', tagKey: '04aaaa02', data: { name: 'P2', latitude: 48.8570, longitude: 2.3530 } } });
  await prisma.sitePolicy.create({
    data: { id: `${companyA}-policy`, companyId: companyA, siteId: ids.siteA, payload: { prise_de_service: { vacationRequired: false, lateThresholdMinutes: 1440 } } },
  });
});

after(async () => {
  if (!enabled) return;
  const companies = [companyA, companyB];
  try {
    const { cleanupLot4CompanyRows } = await import('./lib/lot4TestCleanup.js');
    await cleanupLot4CompanyRows(prisma, companies);
    await prisma.rondeExecution.deleteMany({ where: { companyId: { in: companies } } });
    await prisma.serviceGpsPoint.deleteMany({ where: { companyId: { in: companies } } });
    await prisma.servicePause.deleteMany({ where: { companyId: { in: companies } } });
    await prisma.serviceProof.deleteMany({ where: { companyId: { in: companies } } });
    await prisma.clockingIdempotency.deleteMany({ where: { companyId: { in: companies } } });
    await prisma.serviceSession.deleteMany({ where: { companyId: { in: companies } } });
    await prisma.pointeau.deleteMany({ where: { companyId: { in: companies } } });
    await prisma.sitePolicy.deleteMany({ where: { companyId: { in: companies } } });
    await prisma.site.deleteMany({ where: { companyId: { in: companies } } });
    await prisma.agentUserLink.deleteMany({ where: { companyId: { in: companies } } });
    await prisma.agent.deleteMany({ where: { companyId: { in: companies } } });
    await prisma.user.deleteMany({ where: { companyId: { in: companies } } });
    await prisma.company.deleteMany({ where: { id: { in: companies } } });
  } finally {
    if (server) await new Promise((resolve) => server.close(resolve));
    if (prisma) await prisma.$disconnect();
  }
});

test('journée Paris : bornes du jour', () => {
  const bounds = parisDayBounds(new Date('2026-12-26T10:00:00Z'));
  assert.equal(bounds.day, '2026-12-26');
  assert.ok(bounds.start < bounds.end);
});

test('ronde en direct par site, points tracés et historique du jour', { skip }, async () => {
  const startedSession = await api('POST', '/api/clocking/start', {
    token: tokens.agentA,
    body: { site_id: ids.siteA, idempotency_key: key() },
  });
  assert.equal(startedSession.status, 201);

  const template = await api('POST', '/api/rounds/templates', {
    token: tokens.adminA,
    body: {
      name: 'Ronde supervision',
      site_id: ids.siteA,
      nfc_required: true,
      checkpoints: [
        { pointeau_id: `${companyA}-pt1`, name: 'P1', required: true, sequence: 1 },
        { pointeau_id: `${companyA}-pt2`, name: 'P2', required: true, sequence: 2 },
      ],
    },
  });
  assert.equal(template.status, 201);

  const started = await api('POST', '/api/rounds/runs/start', {
    token: tokens.agentA,
    body: { template_id: template.body.id, site_id: ids.siteA, idempotency_key: key() },
  });
  assert.equal(started.status, 201);

  const liveBefore = await api('GET', `/api/supervision/rounds?site_id=${ids.siteA}`, { token: tokens.adminA });
  assert.equal(liveBefore.status, 200);
  assert.equal(liveBefore.body.live.length, 1);
  assert.equal(liveBefore.body.live[0].agent_name, 'Karim Ronde');
  assert.equal(liveBefore.body.live[0].checkpoints[0].status, 'en_attente');
  assert.equal(liveBefore.body.live[0].checkpoints[1].status, 'en_attente');

  const otherSite = await api('GET', `/api/supervision/rounds?site_id=${ids.siteA2}`, { token: tokens.adminA });
  assert.equal(otherSite.status, 200);
  assert.equal(otherSite.body.live.length, 0);

  const scan = await api('POST', `/api/rounds/runs/${started.body.id}/scan`, {
    token: tokens.agentA,
    body: {
      checkpoint_id: started.body.rules.checkpoints[0].id,
      nfc_tag_id: '04AAAA01',
      nfc_source: 'native',
      latitude: 48.8566,
      longitude: 2.3522,
      idempotency_key: key(),
    },
  });
  assert.equal(scan.status, 201);

  const liveAfter = await api('GET', `/api/supervision/rounds?site_id=${ids.siteA}`, { token: tokens.adminA });
  assert.equal(liveAfter.body.live[0].checkpoints[0].status, 'valide');
  assert.equal(liveAfter.body.live[0].checkpoints[0].traced, true);
  assert.equal(liveAfter.body.live[0].checkpoints[1].status, 'en_attente');
  assert.equal(liveAfter.body.live[0].scanned_count, 1);
  assert.ok(liveAfter.body.history.some((row) => row.id === started.body.id));

  const finished = await api('POST', `/api/rounds/runs/${started.body.id}/finish`, {
    token: tokens.agentA,
    body: { idempotency_key: key() },
  });
  assert.equal(finished.status, 200);

  const afterFinish = await api('GET', `/api/supervision/rounds?site_id=${ids.siteA}`, { token: tokens.adminA });
  assert.equal(afterFinish.body.live.length, 0);
  const history = afterFinish.body.history.find((row) => row.id === started.body.id);
  assert.ok(history);
  assert.equal(history.checkpoints[0].status, 'valide');

  const agentDenied = await api('GET', '/api/supervision/rounds', { token: tokens.agentA });
  assert.equal(agentDenied.status, 403);
  const foreign = await api('GET', '/api/supervision/rounds', { token: tokens.adminB });
  assert.equal(foreign.status, 200);
  assert.equal(foreign.body.live.length, 0);
  assert.equal(foreign.body.history.length, 0);
  const stolenSite = await api('GET', `/api/supervision/rounds?site_id=${ids.siteA}`, { token: tokens.adminB });
  assert.equal(stolenSite.status, 404);
});
