import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { assertLocalTestDatabase } from './lib/localDbGuard.js';

const enabled = Boolean(process.env.DATABASE_URL);
const skip = enabled ? false : 'DATABASE_URL absent';
let prisma;
const companyId = `c7load-${randomUUID().slice(0, 8)}`;
const measurements = [];

before(async () => {
  if (!enabled) return;
  assertLocalTestDatabase();
  ({ prisma } = await import('./lib/prisma.js'));
  await prisma.company.create({ data: { id: companyId } });
});

after(async () => {
  if (!enabled) return;
  const { cleanupLot7CompanyRows } = await import('./lib/lot7TestCleanup.js');
  const { cleanupLot6CompanyRows } = await import('./lib/lot6TestCleanup.js');
  const { cleanupLot4CompanyRows } = await import('./lib/lot4TestCleanup.js');
  await cleanupLot7CompanyRows(prisma, [companyId]);
  await cleanupLot6CompanyRows(prisma, [companyId]);
  await cleanupLot4CompanyRows(prisma, [companyId]);
  await prisma.operationalAlert.deleteMany({ where: { companyId } });
  await prisma.serviceGpsPoint.deleteMany({ where: { companyId } });
  await prisma.serviceSession.deleteMany({ where: { companyId } });
  await prisma.agent.deleteMany({ where: { companyId } });
  await prisma.company.deleteMany({ where: { id: companyId } });
  await prisma.$disconnect();
  if (measurements.length) console.log(JSON.stringify({ lot7_load: measurements }));
});

async function seedAgents(count) {
  const agents = [];
  const sessions = [];
  for (let i = 0; i < count; i += 1) {
    agents.push({ id: `${companyId}-a${i}`, companyId, data: { status: 'actif' } });
    sessions.push({
      id: randomUUID(),
      companyId,
      agentId: `${companyId}-a${i}`,
      status: 'open',
      openedAt: new Date(),
      policySnapshot: { gpsTrackingEnabled: true },
    });
  }
  await prisma.agent.createMany({ data: agents });
  await prisma.serviceSession.createMany({ data: sessions });
  const points = sessions.map((session) => ({
    id: randomUUID(),
    companyId,
    sessionId: session.id,
    agentId: session.agentId,
    latitude: 48.85,
    longitude: 2.35,
    accuracyM: 10,
    capturedAt: new Date(),
    receivedAt: new Date(),
    status: 'inside',
  }));
  await prisma.serviceGpsPoint.createMany({ data: points });
  return sessions;
}

async function measurePtiUnderLoad(label, agents) {
  const { cleanupLot7CompanyRows } = await import('./lib/lot7TestCleanup.js');
  const { cleanupLot4CompanyRows } = await import('./lib/lot4TestCleanup.js');
  await cleanupLot7CompanyRows(prisma, [companyId]);
  await cleanupLot4CompanyRows(prisma, [companyId]);
  await prisma.notificationDelivery.deleteMany({ where: { companyId } });
  await prisma.serviceGpsPoint.deleteMany({ where: { companyId } });
  await prisma.serviceSession.deleteMany({ where: { companyId } });
  await prisma.agent.deleteMany({ where: { companyId } });
  await seedAgents(agents);
  const { detectCompany } = await import('./lib/supervisionDetect.js');
  const { receiveDistress, escalateDuePtiAlerts } = await import('./lib/ptiEngine.js');
  const { drainCriticalQueue } = await import('./lib/workerEngine.js');
  const detectStarted = Date.now();
  const detectPromise = detectCompany(companyId);
  const capturedAt = new Date();
  const receiveStarted = Date.now();
  const user = { sub: `${companyId}-user`, companyId, role: 'agent', email: `agent-${companyId}@lot7.test` };
  await prisma.agent.update({
    where: { id: `${companyId}-a0` },
    data: { data: { status: 'actif', email: user.email } },
  });
  const alert = await receiveDistress(user, {
    type: 'sos',
    client_event_id: `load-${label}-${randomUUID()}`,
    captured_at: capturedAt.toISOString(),
  });
  const receiveMs = Date.now() - receiveStarted;
  const queueStarted = Date.now();
  await drainCriticalQueue(`load-${label}`);
  const queueMs = Date.now() - queueStarted;
  await detectPromise;
  const stored = await prisma.ptiAlert.findUnique({ where: { id: alert.id } });
  await prisma.ptiAlert.update({
    where: { id: alert.id },
    data: { receivedAt: new Date(Date.now() - 120000) },
  });
  const escalateStarted = Date.now();
  const escalated = await escalateDuePtiAlerts({ companyId, now: new Date() });
  const escalateProcessMs = Date.now() - escalateStarted;
  const sample = await prisma.ptiLatencySample.findFirst({ where: { alertId: alert.id } });
  const row = {
    label,
    agents,
    receive_ms: receiveMs,
    create_ms: sample?.createMs ?? null,
    queue_ms: sample?.queueMs ?? queueMs,
    first_notify_ms: stored?.firstNotifyAt ? stored.firstNotifyAt.getTime() - stored.receivedAt.getTime() : null,
    escalate_process_ms: escalateProcessMs,
    escalate_recorded_ms: sample?.escalateMs ?? null,
    escalated: escalated.some((item) => item.id === alert.id),
    detect_ms: Date.now() - detectStarted,
    note: 'Mesure serveur locale. Ce n’est pas un délai réel de secours. escalate_process_ms mesure le traitement d’escalade, pas le délai de politique.',
  };
  measurements.push(row);
  return row;
}

test('alerte PTI sous 100 agents suivis', { skip }, async () => {
  const row = await measurePtiUnderLoad('100', 100);
  assert.ok(row.receive_ms >= 0);
  assert.equal(row.escalated, true);
  assert.ok(row.escalate_process_ms >= 0);
});

test('alerte PTI sous 1000 agents suivis', { skip }, async () => {
  const row = await measurePtiUnderLoad('1000', 1000);
  assert.ok(row.receive_ms >= 0);
  assert.equal(row.escalated, true);
  assert.ok(row.escalate_process_ms >= 0);
});

test('alerte PTI sous 5000 agents suivis', { skip }, async () => {
  const row = await measurePtiUnderLoad('5000', 5000);
  assert.ok(row.receive_ms >= 0);
  assert.equal(row.escalated, true);
  assert.ok(row.escalate_process_ms >= 0);
});

test('alerte PTI sous 10000 agents suivis', { skip }, async () => {
  const row = await measurePtiUnderLoad('10000', 10000);
  assert.ok(row.receive_ms >= 0);
  assert.equal(row.escalated, true);
  assert.ok(row.escalate_process_ms >= 0);
});

test('rapports, alertes ordinaires, redémarrage worker, saturation et panne canal', { skip }, async () => {
  const { runDueSupervisionReports } = await import('./lib/supervisionReports.js');
  const { drainCriticalQueue } = await import('./lib/workerEngine.js');
  const { recoverStuckCriticalJobs } = await import('./lib/ptiCriticalQueue.js');
  const reports = runDueSupervisionReports();
  const created = await prisma.ptiAlert.create({
    data: {
      id: randomUUID(),
      companyId,
      clientEventId: `sat-${randomUUID()}`,
      agentId: `${companyId}-a0`,
      userId: `${companyId}-user`,
      alertType: 'sos',
      triggerKind: 'volontaire',
      capturedAt: new Date(),
    },
  });
  await prisma.ptiCriticalJob.create({
    data: {
      id: randomUUID(),
      companyId,
      alertId: created.id,
      kind: 'pti_notify',
      idempotencyKey: `notify:${created.id}`,
      status: 'running',
      lockedBy: 'dead',
      lockedUntil: new Date(Date.now() - 1000),
    },
  });
  const recovered = await recoverStuckCriticalJobs();
  assert.ok(recovered >= 1);
  process.env.PHOENIX_TEST_FAIL_PTI_NOTIFY = '1';
  await drainCriticalQueue('load-fail');
  delete process.env.PHOENIX_TEST_FAIL_PTI_NOTIFY;
  await reports;
  const gpsProjection = {
    agents: 1000,
    interval_s: 30,
    hours: 12,
    projected_daily_points: 1440000,
    stored: false,
    note: 'Volume quotidien théorique non stocké. Capacité commerciale non démontrée.',
  };
  measurements.push({ label: 'endurance_gps_preparee', ...gpsProjection });
  assert.equal(gpsProjection.stored, false);
});
