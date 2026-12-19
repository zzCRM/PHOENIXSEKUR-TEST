import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { assertLocalTestDatabase } from './lib/localDbGuard.js';
import { runHistoricalRecovery } from './lib/historicalRecovery.js';

const enabled = Boolean(process.env.DATABASE_URL);
const skip = enabled ? false : 'DATABASE_URL absent';
let prisma;
const companyId = `rec-${randomUUID().slice(0, 8)}`;
const orphanId = `orphan-${randomUUID().slice(0, 8)}`;
const priseId = `prise-${randomUUID().slice(0, 8)}`;
const missionId = `mission-${randomUUID().slice(0, 8)}`;

before(async () => {
  if (!enabled) return;
  assertLocalTestDatabase();
  ({ prisma } = await import('./lib/prisma.js'));
  await prisma.priseDeService.create({
    data: { id: priseId, companyId, data: { site_id: 's1' } },
  });
  await prisma.mainCourante.create({
    data: { id: orphanId, companyId: null, data: { content: 'sans societe' } },
  });
  await prisma.mission.create({
    data: { id: missionId, companyId, data: { title: 'Sans agent réel', agent_id: 'agent-inconnu', site_id: 'site-inconnu' } },
  });
});

after(async () => {
  if (!enabled) return;
  await prisma.historicalIssue.deleteMany({ where: { entityId: { in: [orphanId, priseId, missionId] } } });
  await prisma.priseDeService.deleteMany({ where: { id: priseId } });
  await prisma.mainCourante.deleteMany({ where: { id: orphanId } });
  await prisma.mission.deleteMany({ where: { id: missionId } });
  await prisma.company.deleteMany({ where: { id: companyId } });
  await prisma.$disconnect();
});

test('la reprise historique n’attribue pas une société manquante et reste idempotente', { skip }, async () => {
  const first = await runHistoricalRecovery();
  const second = await runHistoricalRecovery();
  const orphan = await prisma.mainCourante.findUnique({ where: { id: orphanId } });
  assert.equal(orphan.companyId, null);
  const mission = await prisma.mission.findUnique({ where: { id: missionId } });
  assert.equal(mission.data.agent_id, 'agent-inconnu');
  const issues = await prisma.historicalIssue.findMany({ where: { entityId: { in: [orphanId, priseId, missionId] } } });
  assert.ok(issues.some((row) => row.entityId === orphanId && row.reason === 'company_missing'));
  assert.ok(issues.some((row) => row.entityId === priseId && row.reason === 'agent_missing'));
  assert.ok(issues.some((row) => row.entityId === missionId && row.reason === 'agent_unresolved'));
  const again = await prisma.historicalIssue.findMany({ where: { entityId: { in: [orphanId, priseId, missionId] } } });
  assert.equal(again.length, issues.length);
  assert.equal(first.reconciliation.assignedCompanies, 0);
  assert.equal(first.reconciliation.assignedAgents, 0);
  assert.equal(first.reconciliation.deletedRows, 0);
  assert.ok(first.quarantined.length >= 1);
  assert.ok(second.quarantined.length >= 1);
});
