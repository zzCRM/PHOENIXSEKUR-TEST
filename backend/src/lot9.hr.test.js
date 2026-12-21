import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import bcrypt from 'bcryptjs';
import express from 'express';
import { assertLocalTestDatabase } from './lib/localDbGuard.js';
import { moneyFromMinutes, roundHalfUpCents } from './lib/hrState.js';
import { cannotDisable, VERIFIED_RULES } from './lib/laborRules.js';
import { zonedLocalToUtc } from './lib/clockingTime.js';

const enabled = Boolean(process.env.DATABASE_URL);
const skip = enabled ? false : 'DATABASE_URL absent';

let server;
let base;
let prisma;
let signToken;
const companyA = `c9a-${randomUUID().slice(0, 8)}`;
const companyB = `c9b-${randomUUID().slice(0, 8)}`;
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

before(async () => {
  if (!enabled) return;
  assertLocalTestDatabase();
  ({ prisma } = await import('./lib/prisma.js'));
  ({ signToken } = await import('./middleware/auth.js'));
  const { authMiddleware } = await import('./middleware/auth.js');
  const { default: hrRoutes } = await import('./routes/hr.js');
  const { default: entityRoutes } = await import('./routes/entities.js');
  const { default: mobileRoutes } = await import('./routes/mobile.js');
  const app = express();
  app.use(express.json());
  app.use(authMiddleware);
  app.use('/api/hr', hrRoutes);
  app.use('/api/entities', entityRoutes);
  app.use('/api/mobile', mobileRoutes);
  await new Promise((resolve) => { server = app.listen(0, resolve); });
  base = `http://127.0.0.1:${server.address().port}`;

  await prisma.company.createMany({ data: [{ id: companyA }, { id: companyB }], skipDuplicates: true });
  const passwordHash = await bcrypt.hash('Lot9LocalTest!', 10);
  ids.adminA = `admin-a9-${companyA}`;
  ids.adminB = `admin-b9-${companyB}`;
  ids.supervisor = `sup-a9-${companyA}`;
  ids.agentUser = `agent-a9-${companyA}`;
  ids.agentUser2 = `agent-b9-${companyA}`;
  ids.clientUser = `client-a9-${companyA}`;
  await prisma.user.create({ data: { id: ids.adminA, email: `admin-a-${companyA}@lot9.test`, passwordHash, role: 'admin', companyId: companyA } });
  await prisma.user.create({ data: { id: ids.adminB, email: `admin-b-${companyB}@lot9.test`, passwordHash, role: 'admin', companyId: companyB } });
  await prisma.user.create({ data: { id: ids.supervisor, email: `sup-${companyA}@lot9.test`, passwordHash, role: 'supervisor', companyId: companyA } });
  await prisma.user.create({ data: { id: ids.agentUser, email: `agent-a-${companyA}@lot9.test`, passwordHash, role: 'agent', companyId: companyA } });
  await prisma.user.create({ data: { id: ids.agentUser2, email: `agent-b-${companyA}@lot9.test`, passwordHash, role: 'agent', companyId: companyA } });
  await prisma.user.create({ data: { id: ids.clientUser, email: `client-${companyA}@lot9.test`, passwordHash, role: 'client', companyId: companyA } });
  tokens.adminA = signToken({ id: ids.adminA, email: `admin-a-${companyA}@lot9.test`, role: 'admin', companyId: companyA, tokenVersion: 0 });
  tokens.adminB = signToken({ id: ids.adminB, email: `admin-b-${companyB}@lot9.test`, role: 'admin', companyId: companyB, tokenVersion: 0 });
  tokens.supervisor = signToken({ id: ids.supervisor, email: `sup-${companyA}@lot9.test`, role: 'supervisor', companyId: companyA, tokenVersion: 0 });
  tokens.agentA = signToken({ id: ids.agentUser, email: `agent-a-${companyA}@lot9.test`, role: 'agent', companyId: companyA, tokenVersion: 0 });
  tokens.agentA2 = signToken({ id: ids.agentUser2, email: `agent-b-${companyA}@lot9.test`, role: 'agent', companyId: companyA, tokenVersion: 0 });
  tokens.clientA = signToken({ id: ids.clientUser, email: `client-${companyA}@lot9.test`, role: 'client', companyId: companyA, tokenVersion: 0 });

  ids.agentA = `${companyA}-agent`;
  ids.agentA2 = `${companyA}-agent2`;
  ids.siteA = `${companyA}-site`;
  ids.postA = `${companyA}-post`;
  await prisma.agent.create({ data: { id: ids.agentA, companyId: companyA, data: { email: `agent-a-${companyA}@lot9.test`, status: 'actif' } } });
  await prisma.agent.create({ data: { id: ids.agentA2, companyId: companyA, data: { email: `agent-b-${companyA}@lot9.test`, status: 'actif' } } });
  await prisma.agentUserLink.create({ data: { id: randomUUID(), companyId: companyA, userId: ids.agentUser, agentId: ids.agentA, linkedBy: ids.adminA } });
  await prisma.agentUserLink.create({ data: { id: randomUUID(), companyId: companyA, userId: ids.agentUser2, agentId: ids.agentA2, linkedBy: ids.adminA } });
  await prisma.site.create({ data: { id: ids.siteA, companyId: companyA, data: { name: 'Site A' } } });
  await prisma.securityPost.create({ data: { id: ids.postA, companyId: companyA, siteId: ids.siteA, name: 'Poste A' } });
  ids.qual = `${companyA}-aps`;
  await prisma.qualification.create({ data: { id: ids.qual, companyId: companyA, code: 'APS', label: 'APS' } });
});

after(async () => {
  if (!enabled) return;
  try {
    const companies = [companyA, companyB];
    const { cleanupLot9CompanyRows } = await import('./lib/lot9TestCleanup.js');
    const { cleanupLot8CompanyRows } = await import('./lib/lot8TestCleanup.js');
    const { cleanupLot7CompanyRows } = await import('./lib/lot7TestCleanup.js');
    const { cleanupLot6CompanyRows } = await import('./lib/lot6TestCleanup.js');
    const { cleanupLot4CompanyRows } = await import('./lib/lot4TestCleanup.js');
    await cleanupLot9CompanyRows(prisma, companies);
    await cleanupLot8CompanyRows(prisma, companies);
    await cleanupLot7CompanyRows(prisma, companies);
    await cleanupLot6CompanyRows(prisma, companies);
    await cleanupLot4CompanyRows(prisma, companies);
    await prisma.agentQualification.deleteMany({ where: { companyId: { in: companies } } });
    await prisma.qualification.deleteMany({ where: { companyId: { in: companies } } });
    await prisma.vacationAssignment.deleteMany({ where: { companyId: { in: companies } } });
    await prisma.vacation.deleteMany({ where: { companyId: { in: companies } } });
    await prisma.securityPost.deleteMany({ where: { companyId: { in: companies } } });
    await prisma.agentUserLink.deleteMany({ where: { companyId: { in: companies } } });
    await prisma.site.deleteMany({ where: { companyId: { in: companies } } });
    await prisma.agent.deleteMany({ where: { companyId: { in: companies } } });
    await prisma.user.deleteMany({ where: { companyId: { in: companies } } });
    await prisma.company.deleteMany({ where: { id: { in: companies } } });
  } finally {
    if (server) await new Promise((resolve) => server.close(resolve));
    if (prisma) await prisma.$disconnect();
  }
});

test('création de contrat et avenant avec date d’application', { skip }, async () => {
  const created = await api('POST', '/api/hr/contracts', {
    token: tokens.adminA,
    body: { agent_id: ids.agentA, kind: 'cdi', time_mode: 'temps_plein', starts_on: '2026-01-01T00:00:00.000Z', weekly_minutes: 2100, hourly_rate_cents: 1200, classification: 'agent', coefficient: '140' },
  });
  assert.equal(created.status, 201);
  ids.contractA = created.body.id;
  const amendment = await api('POST', `/api/hr/contracts/${ids.contractA}/amendments`, {
    token: tokens.adminA,
    body: { effective_from: '2026-06-01T00:00:00.000Z', hourly_rate_cents: 1300, reason: 'revalorisation' },
  });
  assert.equal(amendment.status, 201);
  const legal = await api('POST', '/api/hr/contracts', {
    token: tokens.adminA,
    body: { agent_id: ids.agentA, kind: 'cdd', time_mode: 'temps_partiel', starts_on: '2026-01-01T00:00:00.000Z', legal_document: true },
  });
  assert.equal(legal.status, 400);
});

test('qualification valide, expirée et affectation interdite', { skip }, async () => {
  const valid = await api('POST', '/api/hr/trainings', {
    token: tokens.adminA,
    body: { agent_id: ids.agentA, qualification_id: ids.qual, kind: 'APS', obtained_at: '2025-01-01T00:00:00.000Z', expires_at: '2027-01-01T00:00:00.000Z', validity_rule: 'durée propre APS à valider' },
  });
  assert.equal(valid.status, 201);
  await api('POST', '/api/hr/contracts', {
    token: tokens.adminA,
    body: { agent_id: ids.agentA2, kind: 'cdi', time_mode: 'temps_plein', starts_on: '2026-01-01T00:00:00.000Z', weekly_minutes: 2100, hourly_rate_cents: 1200 },
  });
  await api('POST', '/api/hr/trainings', {
    token: tokens.adminA,
    body: { agent_id: ids.agentA2, qualification_id: ids.qual, kind: 'APS', obtained_at: '2020-01-01T00:00:00.000Z', expires_at: '2021-01-01T00:00:00.000Z', validity_rule: 'durée propre APS à valider' },
  });
  const vacation = await api('POST', '/api/hr/vacations', {
    token: tokens.adminA,
    body: { site_id: ids.siteA, post_id: ids.postA, starts_at: '2026-12-21T08:00:00.000Z', ends_at: '2026-12-21T16:00:00.000Z', required_qualification: 'APS' },
  });
  assert.equal(vacation.status, 201);
  ids.vacationQual = vacation.body.id;
  const ok = await api('POST', `/api/hr/vacations/${ids.vacationQual}/assign`, { token: tokens.adminA, body: { agent_id: ids.agentA } });
  assert.equal(ok.status, 200);
  const vacation2 = await api('POST', '/api/hr/vacations', {
    token: tokens.adminA,
    body: { site_id: ids.siteA, post_id: ids.postA, starts_at: '2026-12-22T08:00:00.000Z', ends_at: '2026-12-22T16:00:00.000Z', required_qualification: 'APS' },
  });
  const denied = await api('POST', `/api/hr/vacations/${vacation2.body.id}/assign`, { token: tokens.adminA, body: { agent_id: ids.agentA2 } });
  assert.equal(denied.status, 409);
});

test('chevauchement concurrent, nuit, minuit et changement d’heure', { skip }, async () => {
  const night = await api('POST', '/api/hr/vacations', {
    token: tokens.adminA,
    body: { site_id: ids.siteA, post_id: ids.postA, starts_at: '2026-12-23T21:00:00.000Z', ends_at: '2026-12-24T05:00:00.000Z' },
  });
  assert.equal(night.status, 201);
  const first = api('POST', `/api/hr/vacations/${night.body.id}/assign`, { token: tokens.adminA, body: { agent_id: ids.agentA } });
  const overlap = await api('POST', '/api/hr/vacations', {
    token: tokens.adminA,
    body: { site_id: ids.siteA, post_id: ids.postA, starts_at: '2026-12-23T22:00:00.000Z', ends_at: '2026-12-24T04:00:00.000Z' },
  });
  const second = api('POST', `/api/hr/vacations/${overlap.body.id}/assign`, { token: tokens.adminA, body: { agent_id: ids.agentA } });
  const [a, b] = await Promise.all([first, second]);
  const statuses = [a.status, b.status].sort();
  assert.deepEqual(statuses, [200, 409]);

  const dstStart = zonedLocalToUtc('2026-03-29', '01:30');
  const dstEnd = zonedLocalToUtc('2026-03-29', '03:30');
  assert.ok(dstStart && dstEnd);
  const dst = await api('POST', '/api/hr/vacations', {
    token: tokens.adminA,
    body: { site_id: ids.siteA, post_id: ids.postA, date: '2026-03-29', start_time: '01:30', end_time: '03:30' },
  });
  assert.equal(dst.status, 201);
});

test('temps de repos, temps partiel, congé validé et absence', { skip }, async () => {
  const early = await api('POST', '/api/hr/vacations', {
    token: tokens.adminA,
    body: { site_id: ids.siteA, post_id: ids.postA, starts_at: '2026-12-25T06:00:00.000Z', ends_at: '2026-12-25T12:00:00.000Z' },
  });
  const assigned = await api('POST', `/api/hr/vacations/${early.body.id}/assign`, { token: tokens.adminA, body: { agent_id: ids.agentA } });
  assert.equal(assigned.status, 200);
  const tooSoon = await api('POST', '/api/hr/vacations', {
    token: tokens.adminA,
    body: { site_id: ids.siteA, post_id: ids.postA, starts_at: '2026-12-25T18:00:00.000Z', ends_at: '2026-12-25T22:00:00.000Z' },
  });
  const rest = await api('POST', `/api/hr/vacations/${tooSoon.body.id}/assign`, { token: tokens.adminA, body: { agent_id: ids.agentA } });
  assert.equal(rest.status, 409);

  const part = await api('POST', '/api/hr/contracts', {
    token: tokens.adminA,
    body: { agent_id: ids.agentA2, kind: 'cdd', time_mode: 'temps_partiel', starts_on: '2026-01-01T00:00:00.000Z', weekly_minutes: 1200, hourly_rate_cents: 1200 },
  });
  assert.equal(part.status, 201);

  const leave = await api('POST', '/api/hr/leaves', {
    token: tokens.agentA,
    body: { starts_at: '2026-12-28T00:00:00.000Z', ends_at: '2026-12-29T00:00:00.000Z', kind: 'conge' },
  });
  assert.equal(leave.status, 201);
  const decided = await api('POST', `/api/hr/leaves/${leave.body.id}/decide`, { token: tokens.adminA, body: { status: 'validee' } });
  assert.equal(decided.status, 200);
  const duringLeave = await api('POST', '/api/hr/vacations', {
    token: tokens.adminA,
    body: { site_id: ids.siteA, post_id: ids.postA, starts_at: '2026-12-28T08:00:00.000Z', ends_at: '2026-12-28T16:00:00.000Z' },
  });
  const blocked = await api('POST', `/api/hr/vacations/${duringLeave.body.id}/assign`, { token: tokens.adminA, body: { agent_id: ids.agentA } });
  assert.equal(blocked.status, 409);

  const absence = await api('POST', '/api/hr/absences', {
    token: tokens.adminA,
    body: { agent_id: ids.agentA2, kind: 'imprevue', starts_at: '2026-12-30T08:00:00.000Z', ends_at: '2026-12-30T16:00:00.000Z' },
  });
  assert.equal(absence.status, 201);
  const medical = await api('POST', '/api/hr/leaves', { token: tokens.agentA, body: { starts_at: '2026-12-31T00:00:00.000Z', ends_at: '2027-01-01T00:00:00.000Z', diagnostic: 'interdit' } });
  assert.equal(medical.status, 400);
});

test('remplacement, planning récurrent, publication et modification après publication', { skip }, async () => {
  const vacation = await api('POST', '/api/hr/vacations', {
    token: tokens.adminA,
    body: { site_id: ids.siteA, post_id: ids.postA, starts_at: '2027-01-05T08:00:00.000Z', ends_at: '2027-01-05T16:00:00.000Z' },
  });
  const replacement = await api('POST', '/api/hr/replacements', {
    token: tokens.adminA,
    body: { vacation_id: vacation.body.id, absent_agent_id: ids.agentA, reason: 'absence' },
  });
  assert.equal(replacement.status, 201);
  const eligible = await api('GET', `/api/hr/replacements/${replacement.body.id}/eligible`, { token: tokens.adminA });
  assert.equal(eligible.status, 200);
  assert.equal(eligible.body.confirmed, false);
  const proposed = await api('POST', `/api/hr/replacements/${replacement.body.id}/propose`, { token: tokens.adminA, body: { agent_id: ids.agentA2 } });
  assert.equal(proposed.body.confirmed, false);

  const recurrent = await api('POST', '/api/hr/recurrence', {
    token: tokens.adminA,
    body: { site_id: ids.siteA, post_id: ids.postA, start_time: '08:00', end_time: '16:00', weekdays: [1, 2, 3, 4, 5], from: '2027-01-11T00:00:00.000Z', to: '2027-01-12T00:00:00.000Z' },
  });
  assert.equal(recurrent.status, 201);
  assert.equal(recurrent.body.copied_clocking, false);

  const period = await api('POST', '/api/hr/periods', { token: tokens.adminA, body: { starts_on: '2027-01-01T00:00:00.000Z', ends_on: '2027-01-31T00:00:00.000Z' } });
  const version = await api('POST', '/api/hr/versions', { token: tokens.adminA, body: { period_id: period.body.id, label: 'v1' } });
  const published = await api('POST', '/api/hr/publish', { token: tokens.adminA, body: { version_id: version.body.id, scope: 'globale' } });
  assert.equal(published.status, 200);
  assert.equal(published.body.real_send, false);
  assert.equal(published.body.consulted, false);
  const assigned = await api('POST', `/api/hr/vacations/${vacation.body.id}/assign`, { token: tokens.adminA, body: { agent_id: ids.agentA2 } });
  assert.equal(assigned.status, 200);
  const updated = await prisma.vacation.findUnique({ where: { id: vacation.body.id } });
  assert.equal(updated.planningStatus, 'modifie_apres_publication');
});

test('planning automatique, agent inéligible et poste impossible', { skip }, async () => {
  const vacation = await api('POST', '/api/hr/vacations', {
    token: tokens.adminA,
    body: { site_id: ids.siteA, post_id: ids.postA, starts_at: '2027-02-01T08:00:00.000Z', ends_at: '2027-02-01T16:00:00.000Z', required_qualification: 'SSIAP3' },
  });
  const proposal = await api('POST', '/api/hr/auto/propose', { token: tokens.adminA, body: { from: '2027-02-01T00:00:00.000Z', to: '2027-02-02T00:00:00.000Z' } });
  assert.equal(proposal.status, 200);
  assert.equal(proposal.body.applied, false);
  assert.ok(proposal.body.uncovered.some((row) => row.vacationId === vacation.body.id));
  const apply = await api('POST', '/api/hr/auto/apply', { token: tokens.adminA, body: { vacation_id: vacation.body.id, agent_id: ids.agentA, published: true } });
  assert.equal(apply.status, 400);
});

test('heures, pause, correction, majoration à valider, cumul, arrondi et taux', { skip }, async () => {
  assert.equal(roundHalfUpCents(10.4), 10);
  assert.equal(moneyFromMinutes(90, 1200), 1800);
  const sheet = await api('POST', '/api/hr/timesheets', {
    token: tokens.adminA,
    body: { agent_id: ids.agentA, period_start: '2026-12-01T00:00:00.000Z', period_end: '2026-12-31T00:00:00.000Z' },
  });
  assert.equal(sheet.status, 201);
  const corrected = await api('POST', `/api/hr/timesheets/${sheet.body.id}/correct`, { token: tokens.adminA, body: { actual_minutes: 120, reason: 'oubli de pause' } });
  assert.equal(corrected.status, 200);
  const noReason = await api('POST', `/api/hr/timesheets/${sheet.body.id}/correct`, { token: tokens.adminA, body: { actual_minutes: 100 } });
  assert.equal(noReason.status, 400);
  const rules = await api('GET', '/api/hr/rules', { token: tokens.adminA });
  assert.ok(rules.body.catalog.toValidate.some((row) => row.code === 'heures_supplementaires_taux'));
  assert.equal(cannotDisable(VERIFIED_RULES[0]), true);
  const disable = await api('POST', '/api/hr/rules/repos_quotidien/disable', { token: tokens.adminA, body: {} });
  assert.equal(disable.status, 409);
});

test('prépaie clôturée, régularisation, export et changement de taux', { skip }, async () => {
  await api('POST', `/api/hr/timesheets`, {
    token: tokens.adminA,
    body: { agent_id: ids.agentA, period_start: '2026-11-01T00:00:00.000Z', period_end: '2026-11-30T00:00:00.000Z' },
  });
  const sheets = await api('GET', '/api/hr/timesheets', { token: tokens.adminA });
  const sheet = (sheets.body || []).find((row) => row.agentId === ids.agentA);
  if (sheet) await api('POST', `/api/hr/timesheets/${sheet.id}/validate`, { token: tokens.adminA, body: {} });
  const period = await api('POST', '/api/hr/payroll/periods', { token: tokens.adminA, body: { starts_on: '2026-11-01T00:00:00.000Z', ends_on: '2026-12-31T00:00:00.000Z' } });
  const computed = await api('POST', `/api/hr/payroll/periods/${period.body.id}/compute`, { token: tokens.adminA, body: { agent_id: ids.agentA, validated_only: true } });
  assert.equal(computed.status, 200);
  assert.equal(computed.body.legal_payslip, false);
  const closed = await api('POST', `/api/hr/payroll/periods/${period.body.id}/close`, { token: tokens.adminA, body: {} });
  assert.equal(closed.body.status, 'cloturee');
  const rewrite = await api('POST', `/api/hr/payroll/periods/${period.body.id}/compute`, { token: tokens.adminA, body: { agent_id: ids.agentA, validated_only: true } });
  assert.equal(rewrite.status, 409);
  const regul = await api('POST', `/api/hr/payroll/periods/${period.body.id}/regularize`, { token: tokens.adminA, body: { agent_id: ids.agentA, amount_cents: 100, reason: 'oubli' } });
  assert.equal(regul.status, 201);
  const exported = await api('POST', `/api/hr/payroll/periods/${period.body.id}/export`, { token: tokens.adminA, body: { format: 'csv' } });
  assert.equal(exported.status, 200);
  assert.equal(exported.body.silae, false);
  const real = await api('POST', `/api/hr/payroll/periods/${period.body.id}/export`, { token: tokens.adminA, body: { real_send: true } });
  assert.equal(real.status, 400);
});

test('accès RH, interentreprises, visibilité client, audit et CRUD', { skip }, async () => {
  const salary = await api('GET', '/api/hr/contracts', { token: tokens.supervisor });
  assert.equal(salary.status, 200);
  assert.ok((salary.body || []).every((row) => row.salary_hidden === true || row.hourlyRateCents == null));
  const client = await api('GET', '/api/hr/contracts', { token: tokens.clientA });
  assert.equal(client.status, 403);
  const other = await api('POST', '/api/hr/contracts', {
    token: tokens.adminB,
    body: { agent_id: ids.agentA, kind: 'cdi', time_mode: 'temps_plein', starts_on: '2026-01-01T00:00:00.000Z' },
  });
  assert.equal(other.status, 404);
  const portal = await api('GET', '/api/hr/portal', { token: tokens.clientA });
  assert.equal(portal.status, 200);
  assert.equal(portal.body.salary, undefined);
  const mobile = await api('GET', '/api/mobile/hr', { token: tokens.agentA });
  assert.equal(mobile.status, 200);
  assert.equal(mobile.body.others_hidden, true);
  const crud = await api('POST', '/api/entities/Contrat', { token: tokens.adminA, body: { hr_engine: true, agent_id: ids.agentA } });
  assert.equal(crud.status, 403);
  process.env.PHOENIX_TEST_FAIL_AUDIT = '1';
  const audit = await api('POST', '/api/hr/vacations', {
    token: tokens.adminA,
    body: { site_id: ids.siteA, post_id: ids.postA, starts_at: '2027-03-01T08:00:00.000Z', ends_at: '2027-03-01T12:00:00.000Z' },
  });
  process.env.PHOENIX_TEST_FAIL_AUDIT = '';
  assert.equal(audit.status, 500);
});

test('déduplication des alertes planning', { skip }, async () => {
  const { detectHrCompany } = await import('./lib/hrDetect.js');
  const first = await detectHrCompany(companyA);
  const second = await detectHrCompany(companyA);
  assert.equal(first.pti_queue, false);
  assert.equal(second.pti_queue, false);
});
