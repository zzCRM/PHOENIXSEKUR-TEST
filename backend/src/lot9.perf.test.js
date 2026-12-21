import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { assertLocalTestDatabase } from './lib/localDbGuard.js';

const enabled = Boolean(process.env.DATABASE_URL);
const skip = enabled ? false : 'DATABASE_URL absent';
let prisma;
const companyId = `c9perf-${randomUUID().slice(0, 8)}`;
const sizes = [100, 1000, 5000, 10000];
const measurements = [];

before(async () => {
  if (!enabled) return;
  assertLocalTestDatabase();
  ({ prisma } = await import('./lib/prisma.js'));
  await prisma.company.create({ data: { id: companyId } });
  await prisma.site.create({ data: { id: `${companyId}-site`, companyId, data: { name: 'Perf' } } });
  await prisma.securityPost.create({ data: { id: `${companyId}-post`, companyId, siteId: `${companyId}-site`, name: 'Poste perf' } });
});

after(async () => {
  if (!enabled) return;
  const { cleanupLot9CompanyRows } = await import('./lib/lot9TestCleanup.js');
  await cleanupLot9CompanyRows(prisma, [companyId]);
  await prisma.vacationAssignment.deleteMany({ where: { companyId } });
  await prisma.vacation.deleteMany({ where: { companyId } });
  await prisma.securityPost.deleteMany({ where: { companyId } });
  await prisma.site.deleteMany({ where: { companyId } });
  await prisma.agent.deleteMany({ where: { companyId } });
  await prisma.company.deleteMany({ where: { id: companyId } });
  writeFileSync('/tmp/lot9-perf.json', JSON.stringify(measurements, null, 2));
  await prisma.$disconnect();
});

test('mesure de proposition de planning 100 à 10000 agents', { skip }, async () => {
  const { proposePlanning } = await import('./lib/hrEngine.js');
  const user = { sub: 'perf', email: 'perf@lot9.test', role: 'admin', companyId };
  await prisma.vacation.create({
    data: {
      id: `${companyId}-vac`,
      companyId,
      siteId: `${companyId}-site`,
      postId: `${companyId}-post`,
      startsAt: new Date('2027-04-01T08:00:00.000Z'),
      endsAt: new Date('2027-04-01T16:00:00.000Z'),
    },
  });
  for (const size of sizes) {
    const existing = await prisma.agent.count({ where: { companyId } });
    const batch = [];
    for (let i = existing; i < size; i += 1) {
      batch.push({ id: `${companyId}-a-${i}`, companyId, data: { status: 'actif' } });
      if (batch.length === 500) {
        await prisma.agent.createMany({ data: batch });
        batch.length = 0;
      }
    }
    if (batch.length) await prisma.agent.createMany({ data: batch });
    const contracts = [];
    for (let i = existing; i < size; i += 1) {
      contracts.push({
        id: randomUUID(),
        companyId,
        agentId: `${companyId}-a-${i}`,
        kind: 'cdi',
        timeMode: 'temps_plein',
        startsOn: new Date('2026-01-01T00:00:00.000Z'),
        weeklyMinutes: 2100,
        status: 'actif',
      });
      if (contracts.length === 500) {
        await prisma.hrEmploymentContract.createMany({ data: contracts });
        contracts.length = 0;
      }
    }
    if (contracts.length) await prisma.hrEmploymentContract.createMany({ data: contracts });
    const started = Date.now();
    const mem = process.memoryUsage().heapUsed;
    const result = await proposePlanning(user, { agents: Array.from({ length: size }, (_, i) => `${companyId}-a-${i}`) });
    measurements.push({
      agents: size,
      sites: 1,
      posts: 1,
      vacations: 1,
      period: '2027-04-01',
      constraints: 'contrat actif, chevauchement, repos, durée',
      elapsed_ms: Date.now() - started,
      memory_bytes: process.memoryUsage().heapUsed - mem,
      uncovered: result.uncovered.length,
      proposals: result.proposals.length,
      commercial_claim: false,
    });
    assert.equal(result.applied, false);
  }
  assert.equal(measurements.length, 4);
});
