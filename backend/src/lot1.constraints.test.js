import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { assertLocalTestDatabase } from './lib/localDbGuard.js';

const enabled = Boolean(process.env.DATABASE_URL);
const skip = enabled ? false : 'DATABASE_URL absent';

let prisma;
const companyA = `l1a-${randomUUID().slice(0, 8)}`;
const companyB = `l1b-${randomUUID().slice(0, 8)}`;

before(async () => {
  if (!enabled) return;
  assertLocalTestDatabase();
  ({ prisma } = await import('./lib/prisma.js'));
  await prisma.company.createMany({ data: [{ id: companyA }, { id: companyB }], skipDuplicates: true });
  await prisma.agent.create({ data: { id: `${companyA}-agent`, companyId: companyA, data: { email: 'a@lot1.test' } } });
  await prisma.agent.create({ data: { id: `${companyB}-agent`, companyId: companyB, data: { email: 'b@lot1.test' } } });
  await prisma.client.create({ data: { id: `${companyA}-client`, companyId: companyA, data: { company_name: 'A' } } });
  await prisma.site.create({ data: { id: `${companyA}-site`, companyId: companyA, data: { name: 'Site A', client_id: `${companyA}-client` } } });
  await prisma.site.create({ data: { id: `${companyB}-site`, companyId: companyB, data: { name: 'Site B' } } });
});

after(async () => {
  if (!enabled) return;
  await prisma.servicePause.deleteMany({ where: { companyId: { in: [companyA, companyB] } } });
  await prisma.serviceSession.deleteMany({ where: { companyId: { in: [companyA, companyB] } } });
  await prisma.vacationAssignment.deleteMany({ where: { companyId: { in: [companyA, companyB] } } });
  await prisma.vacation.deleteMany({ where: { companyId: { in: [companyA, companyB] } } });
  await prisma.securityPost.deleteMany({ where: { companyId: { in: [companyA, companyB] } } });
  await prisma.site.deleteMany({ where: { companyId: { in: [companyA, companyB] } } });
  await prisma.client.deleteMany({ where: { companyId: { in: [companyA, companyB] } } });
  await prisma.agent.deleteMany({ where: { companyId: { in: [companyA, companyB] } } });
  await prisma.company.deleteMany({ where: { id: { in: [companyA, companyB] } } });
  await prisma.$disconnect();
});

test('un poste ne peut pas référencer le site d’une autre société', { skip }, async () => {
  await assert.rejects(() => prisma.securityPost.create({
    data: { id: randomUUID(), companyId: companyA, siteId: `${companyB}-site`, name: 'Poste croisé' },
  }));
});

test('deux services ouverts simultanés pour le même agent sont refusés par PostgreSQL', { skip }, async () => {
  const agentId = `${companyA}-agent`;
  const first = prisma.serviceSession.create({
    data: { id: randomUUID(), companyId: companyA, agentId, status: 'open' },
  });
  const second = prisma.serviceSession.create({
    data: { id: randomUUID(), companyId: companyA, agentId, status: 'open' },
  });
  const results = await Promise.allSettled([first, second]);
  const fulfilled = results.filter((item) => item.status === 'fulfilled');
  const rejected = results.filter((item) => item.status === 'rejected');
  assert.equal(fulfilled.length, 1);
  assert.equal(rejected.length, 1);
  const open = await prisma.serviceSession.count({ where: { companyId: companyA, agentId, status: 'open' } });
  assert.equal(open, 1);
});

test('deux pauses ouvertes simultanées pour la même session sont refusées par PostgreSQL', { skip }, async () => {
  const session = await prisma.serviceSession.create({
    data: { id: randomUUID(), companyId: companyA, agentId: `${companyA}-agent`, status: 'closed' },
  });
  const first = prisma.servicePause.create({
    data: { id: randomUUID(), companyId: companyA, sessionId: session.id },
  });
  const second = prisma.servicePause.create({
    data: { id: randomUUID(), companyId: companyA, sessionId: session.id },
  });
  const results = await Promise.allSettled([first, second]);
  assert.equal(results.filter((item) => item.status === 'fulfilled').length, 1);
  assert.equal(results.filter((item) => item.status === 'rejected').length, 1);
  const open = await prisma.servicePause.count({ where: { companyId: companyA, sessionId: session.id, endedAt: null } });
  assert.equal(open, 1);
});

test('une vacation ne peut pas rattacher un poste à un autre site de la même société', { skip }, async () => {
  const post = await prisma.securityPost.create({
    data: { id: randomUUID(), companyId: companyA, siteId: `${companyA}-site`, name: 'Poste A' },
  });
  await prisma.site.create({
    data: { id: `${companyA}-site-2`, companyId: companyA, data: { name: 'Site A2' } },
  });
  await assert.rejects(() => prisma.vacation.create({
    data: {
      id: randomUUID(),
      companyId: companyA,
      siteId: `${companyA}-site-2`,
      postId: post.id,
      startsAt: new Date('2026-12-19T08:00:00Z'),
      endsAt: new Date('2026-12-19T16:00:00Z'),
      requiredHeadcount: 1,
    },
  }));
});

test('une affectation vers un agent inexistant est refusée par PostgreSQL', { skip }, async () => {
  const post = await prisma.securityPost.create({
    data: { id: randomUUID(), companyId: companyA, siteId: `${companyA}-site`, name: 'Poste affectation' },
  });
  const vacation = await prisma.vacation.create({
    data: {
      id: randomUUID(),
      companyId: companyA,
      siteId: `${companyA}-site`,
      postId: post.id,
      startsAt: new Date('2026-12-20T08:00:00Z'),
      endsAt: new Date('2026-12-20T16:00:00Z'),
      requiredHeadcount: 2,
    },
  });
  await assert.rejects(() => prisma.vacationAssignment.create({
    data: {
      id: randomUUID(),
      companyId: companyA,
      vacationId: vacation.id,
      agentId: 'agent-inexistant',
    },
  }));
  await prisma.vacationAssignment.create({
    data: {
      id: randomUUID(),
      companyId: companyA,
      vacationId: vacation.id,
      agentId: `${companyA}-agent`,
    },
  });
});

test('un événement d’audit ne peut pas être modifié ni supprimé', { skip }, async () => {
  const event = await prisma.auditEvent.create({
    data: {
      id: randomUUID(),
      companyId: companyA,
      action: 'create',
      targetType: 'Test',
    },
  });
  await assert.rejects(() => prisma.auditEvent.update({ where: { id: event.id }, data: { action: 'tamper' } }));
  await assert.rejects(() => prisma.auditEvent.delete({ where: { id: event.id } }));
});
