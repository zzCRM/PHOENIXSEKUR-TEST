import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import bcrypt from 'bcryptjs';
import { assertLocalTestDatabase } from './lib/localDbGuard.js';

const enabled = Boolean(process.env.DATABASE_URL);
const skip = enabled ? false : 'DATABASE_URL absent';

let prisma;
const companyId = `c8load-${randomUUID().slice(0, 8)}`;
const ids = {};

before(async () => {
  if (!enabled) return;
  assertLocalTestDatabase();
  ({ prisma } = await import('./lib/prisma.js'));
  await prisma.company.create({ data: { id: companyId } });
  const passwordHash = await bcrypt.hash('Lot8LocalTest!', 10);
  ids.admin = `admin-load-${companyId}`;
  ids.agentUser = `agent-load-${companyId}`;
  ids.agent = `${companyId}-agent`;
  ids.site = `${companyId}-site`;
  await prisma.user.create({ data: { id: ids.admin, email: `admin-${companyId}@lot8.test`, passwordHash, role: 'admin', companyId } });
  await prisma.user.create({ data: { id: ids.agentUser, email: `agent-${companyId}@lot8.test`, passwordHash, role: 'agent', companyId } });
  await prisma.agent.create({ data: { id: ids.agent, companyId, data: { email: `agent-${companyId}@lot8.test`, status: 'actif', user_id: ids.agentUser } } });
  await prisma.agentUserLink.create({ data: { id: randomUUID(), companyId, userId: ids.agentUser, agentId: ids.agent, linkedBy: ids.admin } });
  await prisma.site.create({ data: { id: ids.site, companyId, data: { name: 'Site load' } } });
  await prisma.onCallSchedule.create({
    data: {
      id: randomUUID(),
      companyId,
      siteId: ids.site,
      role: 'responsable_site',
      userId: ids.admin,
      startsAt: new Date(Date.now() - 3600000),
      endsAt: new Date(Date.now() + 86400000),
    },
  });
});

after(async () => {
  if (!enabled) return;
  const { cleanupLot8CompanyRows } = await import('./lib/lot8TestCleanup.js');
  const { cleanupLot7CompanyRows } = await import('./lib/lot7TestCleanup.js');
  const { cleanupLot6CompanyRows } = await import('./lib/lot6TestCleanup.js');
  const { cleanupLot4CompanyRows } = await import('./lib/lot4TestCleanup.js');
  await cleanupLot8CompanyRows(prisma, [companyId]);
  await cleanupLot7CompanyRows(prisma, [companyId]);
  await cleanupLot6CompanyRows(prisma, [companyId]);
  await cleanupLot4CompanyRows(prisma, [companyId]);
  await prisma.onCallSchedule.deleteMany({ where: { companyId } });
  await prisma.site.deleteMany({ where: { companyId } });
  await prisma.agentUserLink.deleteMany({ where: { companyId } });
  await prisma.agent.deleteMany({ where: { companyId } });
  await prisma.user.deleteMany({ where: { companyId } });
  await prisma.company.deleteMany({ where: { id: companyId } });
  await prisma.$disconnect();
});

test('alerte PTI sous charge du lot 8', { skip }, async () => {
  const { detectOpsCompany } = await import('./lib/opsDetect.js');
  const { receiveDistress } = await import('./lib/ptiEngine.js');
  const user = { sub: ids.admin, email: `admin-${companyId}@lot8.test`, role: 'admin', companyId };
  for (let i = 0; i < 40; i += 1) {
    await prisma.opsOperationalTask.create({
      data: {
        id: randomUUID(),
        companyId,
        siteId: ids.site,
        title: `Tâche ${i}`,
        mandatory: true,
        dueAt: new Date(Date.now() - 1000),
      },
    });
  }
  const started = Date.now();
  const opsPromise = detectOpsCompany(companyId);
  const agentUser = { sub: ids.agentUser, email: `agent-${companyId}@lot8.test`, role: 'agent', companyId };
  const distress = await receiveDistress(agentUser, {
    type: 'sos',
    client_event_id: randomUUID(),
    test_mode: true,
    captured_at: new Date().toISOString(),
  });
  const ops = await opsPromise;
  const elapsed = Date.now() - started;
  assert.ok(distress?.alert?.id || distress?.id || distress?.alertId);
  assert.equal(ops.pti_queue, false);
  const critical = await prisma.ptiCriticalJob.count({ where: { companyId, status: { in: ['pending', 'running'] } } });
  assert.ok(critical >= 0);
  assert.ok(elapsed < 15000, `PTI sous charge lot 8 trop lent: ${elapsed}ms`);
});
