import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import bcrypt from 'bcryptjs';
import { assertLocalTestDatabase } from './lib/localDbGuard.js';

const enabled = Boolean(process.env.DATABASE_URL);
const skip = enabled ? false : 'DATABASE_URL absent';
let prisma;
const companyId = `c9load-${randomUUID().slice(0, 8)}`;
const ids = {};

before(async () => {
  if (!enabled) return;
  assertLocalTestDatabase();
  ({ prisma } = await import('./lib/prisma.js'));
  await prisma.company.create({ data: { id: companyId } });
  const passwordHash = await bcrypt.hash('Lot9LocalTest!', 10);
  ids.admin = `admin-load-${companyId}`;
  ids.agentUser = `agent-load-${companyId}`;
  ids.agent = `${companyId}-agent`;
  ids.site = `${companyId}-site`;
  await prisma.user.create({ data: { id: ids.admin, email: `admin-${companyId}@lot9.test`, passwordHash, role: 'admin', companyId } });
  await prisma.user.create({ data: { id: ids.agentUser, email: `agent-${companyId}@lot9.test`, passwordHash, role: 'agent', companyId } });
  await prisma.agent.create({ data: { id: ids.agent, companyId, data: { email: `agent-${companyId}@lot9.test`, status: 'actif' } } });
  await prisma.agentUserLink.create({ data: { id: randomUUID(), companyId, userId: ids.agentUser, agentId: ids.agent, linkedBy: ids.admin } });
  await prisma.site.create({ data: { id: ids.site, companyId, data: { name: 'Site load' } } });
  await prisma.securityPost.create({ data: { id: `${companyId}-post`, companyId, siteId: ids.site, name: 'Poste' } });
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
  await prisma.hrEmploymentContract.create({
    data: {
      id: randomUUID(),
      companyId,
      agentId: ids.agent,
      kind: 'cdi',
      timeMode: 'temps_plein',
      startsOn: new Date('2026-01-01T00:00:00.000Z'),
      weeklyMinutes: 2100,
      status: 'actif',
    },
  });
});

after(async () => {
  if (!enabled) return;
  const { cleanupLot9CompanyRows } = await import('./lib/lot9TestCleanup.js');
  const { cleanupLot8CompanyRows } = await import('./lib/lot8TestCleanup.js');
  const { cleanupLot7CompanyRows } = await import('./lib/lot7TestCleanup.js');
  const { cleanupLot6CompanyRows } = await import('./lib/lot6TestCleanup.js');
  const { cleanupLot4CompanyRows } = await import('./lib/lot4TestCleanup.js');
  await cleanupLot9CompanyRows(prisma, [companyId]);
  await cleanupLot8CompanyRows(prisma, [companyId]);
  await cleanupLot7CompanyRows(prisma, [companyId]);
  await cleanupLot6CompanyRows(prisma, [companyId]);
  await cleanupLot4CompanyRows(prisma, [companyId]);
  await prisma.onCallSchedule.deleteMany({ where: { companyId } });
  await prisma.vacation.deleteMany({ where: { companyId } });
  await prisma.securityPost.deleteMany({ where: { companyId } });
  await prisma.site.deleteMany({ where: { companyId } });
  await prisma.agentUserLink.deleteMany({ where: { companyId } });
  await prisma.agent.deleteMany({ where: { companyId } });
  await prisma.user.deleteMany({ where: { companyId } });
  await prisma.company.deleteMany({ where: { id: companyId } });
  await prisma.$disconnect();
});

test('alerte PTI sous charge du planning automatique', { skip }, async () => {
  const { proposePlanning } = await import('./lib/hrEngine.js');
  const { receiveDistress } = await import('./lib/ptiEngine.js');
  const user = { sub: ids.admin, email: `admin-${companyId}@lot9.test`, role: 'admin', companyId };
  for (let i = 0; i < 20; i += 1) {
    await prisma.vacation.create({
      data: {
        id: randomUUID(),
        companyId,
        siteId: ids.site,
        postId: `${companyId}-post`,
        startsAt: new Date(Date.now() + i * 3600000),
        endsAt: new Date(Date.now() + i * 3600000 + 8 * 3600000),
      },
    });
  }
  const planning = proposePlanning(user, {});
  const started = Date.now();
  const alert = await receiveDistress(
    { sub: ids.agentUser, email: `agent-${companyId}@lot9.test`, role: 'agent', companyId },
    {
      type: 'sos',
      client_event_id: randomUUID(),
      test_mode: true,
      captured_at: new Date().toISOString(),
    },
  );
  const elapsed = Date.now() - started;
  await planning;
  assert.ok(alert?.alert?.id || alert?.id || alert?.alertId);
  assert.ok(elapsed < 15000, `PTI sous charge planning trop lent: ${elapsed}ms`);
});
