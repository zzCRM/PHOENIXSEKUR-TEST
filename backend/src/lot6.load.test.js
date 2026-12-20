import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { assertLocalTestDatabase } from './lib/localDbGuard.js';

const enabled = Boolean(process.env.DATABASE_URL);
const skip = enabled ? false : 'DATABASE_URL absent';
let prisma;
const companyId = `c6load-${randomUUID().slice(0, 8)}`;
const measurements = [];

before(async () => {
  if (!enabled) return;
  assertLocalTestDatabase();
  ({ prisma } = await import('./lib/prisma.js'));
  await prisma.company.create({ data: { id: companyId } });
});

after(async () => {
  if (!enabled) return;
  const { cleanupLot6CompanyRows } = await import('./lib/lot6TestCleanup.js');
  await cleanupLot6CompanyRows(prisma, [companyId]);
  await prisma.serviceGpsPoint.deleteMany({ where: { companyId } });
  await prisma.serviceSession.deleteMany({ where: { companyId } });
  await prisma.agent.deleteMany({ where: { companyId } });
  await prisma.company.deleteMany({ where: { id: companyId } });
  await prisma.$disconnect();
  if (measurements.length) {
    console.log(JSON.stringify({ lot6_load: measurements }));
  }
});

async function measure(label, agents, pointsPerAgent) {
  const started = Date.now();
  const sessions = [];
  const agentRows = [];
  for (let i = 0; i < agents; i += 1) {
    agentRows.push({ id: `${companyId}-a${i}`, companyId, data: { status: 'actif' } });
  }
  if (agentRows.length) await prisma.agent.createMany({ data: agentRows });
  const sessionRows = [];
  for (let i = 0; i < agents; i += 1) {
    const sessionId = randomUUID();
    sessions.push({ sessionId, agentId: `${companyId}-a${i}` });
    sessionRows.push({
      id: sessionId,
      companyId,
      agentId: `${companyId}-a${i}`,
      status: 'open',
      policySnapshot: { gpsTrackingEnabled: true },
    });
  }
  if (sessionRows.length) await prisma.serviceSession.createMany({ data: sessionRows });
  const points = [];
  for (const session of sessions) {
    for (let p = 0; p < pointsPerAgent; p += 1) {
      points.push({
        id: randomUUID(),
        companyId,
        sessionId: session.sessionId,
        agentId: session.agentId,
        latitude: 48.85,
        longitude: 2.35,
        accuracyM: 10,
        capturedAt: new Date(),
        status: 'recorded',
      });
    }
  }
  if (points.length) await prisma.serviceGpsPoint.createMany({ data: points });
  const heartbeats = sessions.map((session, index) => ({
    id: randomUUID(),
    companyId,
    deviceId: `${companyId}-d${index}`,
    userId: `${companyId}-u${index}`,
    sessionId: session.sessionId,
    pendingEvents: 0,
  }));
  if (heartbeats.length) await prisma.deviceHeartbeat.createMany({ data: heartbeats });
  const { detectCompany } = await import('./lib/supervisionDetect.js');
  const detectStarted = Date.now();
  await detectCompany(companyId);
  const detectMs = Date.now() - detectStarted;
  const elapsed = Date.now() - started;
  const count = await prisma.serviceGpsPoint.count({ where: { companyId } });
  measurements.push({ label, agents, points: count, elapsed_ms: elapsed, detect_ms: detectMs });
  const { cleanupLot6CompanyRows } = await import('./lib/lot6TestCleanup.js');
  await cleanupLot6CompanyRows(prisma, [companyId]);
  await prisma.serviceGpsPoint.deleteMany({ where: { companyId } });
  await prisma.serviceSession.deleteMany({ where: { companyId } });
  await prisma.agent.deleteMany({ where: { companyId } });
  return { elapsed, detectMs, count };
}

test('charge synthétique 100 agents', { skip }, async () => {
  const result = await measure('100', 100, 2);
  assert.equal(result.count, 200);
});

test('charge synthétique 1000 agents', { skip }, async () => {
  const result = await measure('1000', 1000, 1);
  assert.equal(result.count, 1000);
});

test('charge synthétique 5000 agents', { skip }, async () => {
  const result = await measure('5000', 5000, 1);
  assert.equal(result.count, 5000);
  measurements[measurements.length - 1].note = 'Mesure locale d’un instantané, pas une capacité commerciale.';
});

test('charge synthétique 10000 agents', { skip }, async () => {
  const result = await measure('10000', 10000, 1);
  measurements[measurements.length - 1].projected_daily_points_1000_agents_30s_12h = 1440000;
  measurements[measurements.length - 1].note = 'Aucune capacité commerciale n’est annoncée. 1 440 000 positions/jour n’ont pas été stockées.';
  assert.equal(result.count, 10000);
});
