import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { assertLocalTestDatabase } from './lib/localDbGuard.js';
import { runHistoricalRecovery } from './lib/historicalRecovery.js';

const enabled = Boolean(process.env.DATABASE_URL);
const skip = enabled ? false : 'DATABASE_URL absent';
let prisma;
const companyId = `r2-${randomUUID().slice(0, 8)}`;
const otherCompany = `r2b-${randomUUID().slice(0, 8)}`;
const ids = {
  open: `open-${randomUUID().slice(0, 8)}`,
  closed: `closed-${randomUUID().slice(0, 8)}`,
  paused: `paused-${randomUUID().slice(0, 8)}`,
  missingAgent: `noagent-${randomUUID().slice(0, 8)}`,
  unknownAgent: `unk-${randomUUID().slice(0, 8)}`,
  noCompany: `nocomp-${randomUUID().slice(0, 8)}`,
  incomplete: `time-${randomUUID().slice(0, 8)}`,
  cross: `cross-${randomUUID().slice(0, 8)}`,
  dupA: `dupa-${randomUUID().slice(0, 8)}`,
  dupB: `dupb-${randomUUID().slice(0, 8)}`,
  siteOther: `site-${randomUUID().slice(0, 8)}`,
};

before(async () => {
  if (!enabled) return;
  assertLocalTestDatabase();
  ({ prisma } = await import('./lib/prisma.js'));
  await prisma.site.create({ data: { id: ids.siteOther, companyId: otherCompany, data: { name: 'Site B' } } });
  await prisma.priseDeService.createMany({
    data: [
      { id: ids.open, companyId, data: { agent_id: 'agent-absent', status: 'en_service', date: '2026-12-19', started_at: '2026-12-19T08:00:00Z' } },
      { id: ids.closed, companyId, data: { agent_id: 'agent-absent', status: 'termine', date: '2026-12-18', started_at: '2026-12-18T08:00:00Z', ended_at: '2026-12-18T16:00:00Z' } },
      { id: ids.paused, companyId, data: { agent_id: 'agent-absent', status: 'en_service', pause_started_at: '2026-12-19T12:00:00Z', date: '2026-12-19', started_at: '2026-12-19T08:00:00Z' } },
      { id: ids.missingAgent, companyId, data: { status: 'en_service', date: '2026-12-19', started_at: '2026-12-19T08:00:00Z' } },
      { id: ids.unknownAgent, companyId, data: { agent_id: 'inconnu', status: 'termine', date: '2026-12-19', started_at: '2026-12-19T08:00:00Z' } },
      { id: ids.noCompany, companyId: null, data: { agent_id: 'x', status: 'termine', date: '2026-12-19' } },
      { id: ids.incomplete, companyId, data: { agent_id: 'agent-absent', status: 'termine' } },
      { id: ids.cross, companyId, data: { agent_id: 'agent-absent', site_id: ids.siteOther, status: 'termine', date: '2026-12-19', started_at: '2026-12-19T08:00:00Z' } },
      { id: ids.dupA, companyId, data: { agent_id: 'agent-absent', status: 'termine', date: '2026-12-19', started_at: '2026-12-19T08:00:00Z', client_event_id: 'evt-dup' } },
      { id: ids.dupB, companyId, data: { agent_id: 'agent-absent', status: 'termine', date: '2026-12-19', started_at: '2026-12-19T08:00:00Z', client_event_id: 'evt-dup' } },
    ],
  });
});

after(async () => {
  if (!enabled) return;
  const all = Object.values(ids);
  await prisma.historicalIssue.deleteMany({ where: { entityId: { in: all } } });
  await prisma.priseDeService.deleteMany({ where: { id: { in: all } } });
  await prisma.site.deleteMany({ where: { id: ids.siteOther } });
  await prisma.company.deleteMany({ where: { id: { in: [companyId, otherCompany] } } });
  await prisma.$disconnect();
});

test('la reprise lot 2 isole les cas ambigus et reste idempotente', { skip }, async () => {
  const first = await runHistoricalRecovery();
  const second = await runHistoricalRecovery();
  const issues = await prisma.historicalIssue.findMany({ where: { entityId: { in: Object.values(ids) } } });
  const reasons = new Set(issues.map((row) => `${row.entityId}:${row.reason}`));
  assert.ok(reasons.has(`${ids.open}:service_open`));
  assert.ok(reasons.has(`${ids.paused}:service_paused`));
  assert.ok(reasons.has(`${ids.missingAgent}:agent_missing`));
  assert.ok(reasons.has(`${ids.unknownAgent}:agent_unresolved`));
  assert.ok(reasons.has(`${ids.noCompany}:company_missing`));
  assert.ok(reasons.has(`${ids.incomplete}:timestamp_incomplete`));
  assert.ok(reasons.has(`${ids.cross}:cross_company_site`));
  assert.ok(issues.some((row) => row.reason === 'duplicate_client_event' && (row.entityId === ids.dupA || row.entityId === ids.dupB)));
  const again = await prisma.historicalIssue.findMany({ where: { entityId: { in: Object.values(ids) } } });
  assert.equal(again.length, issues.length);
  const untouched = await prisma.priseDeService.findUnique({ where: { id: ids.noCompany } });
  assert.equal(untouched.companyId, null);
  assert.equal(first.reconciliation.assignedAgents, 0);
  assert.equal(second.reconciliation.deletedRows, 0);
});
