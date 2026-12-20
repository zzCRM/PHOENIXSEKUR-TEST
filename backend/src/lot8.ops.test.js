import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import bcrypt from 'bcryptjs';
import express from 'express';
import { assertLocalTestDatabase } from './lib/localDbGuard.js';
import { scoreQuality } from './lib/opsState.js';

const enabled = Boolean(process.env.DATABASE_URL);
const skip = enabled ? false : 'DATABASE_URL absent';

let server;
let base;
let prisma;
let signToken;
const companyA = `c8a-${randomUUID().slice(0, 8)}`;
const companyB = `c8b-${randomUUID().slice(0, 8)}`;
const tokens = {};
const ids = {};
const password = 'Lot8LocalTest!';

async function api(method, path, { token, body } = {}) {
  const response = await fetch(`${base}${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const type = response.headers.get('content-type') || '';
  if (type.includes('pdf') || type.includes('spreadsheet')) {
    return { status: response.status, buffer: Buffer.from(await response.arrayBuffer()), type };
  }
  const json = await response.json().catch(() => ({}));
  return { status: response.status, body: json };
}

before(async () => {
  if (!enabled) return;
  assertLocalTestDatabase();
  ({ prisma } = await import('./lib/prisma.js'));
  ({ signToken } = await import('./middleware/auth.js'));
  const { authMiddleware } = await import('./middleware/auth.js');
  const { default: opsRoutes } = await import('./routes/ops.js');
  const { default: mobileRoutes } = await import('./routes/mobile.js');
  const { default: entityRoutes } = await import('./routes/entities.js');
  const { default: clockingRoutes } = await import('./routes/clocking.js');
  const { default: ptiRoutes } = await import('./routes/pti.js');
  const app = express();
  app.use(express.json());
  app.use(authMiddleware);
  app.use('/api/ops', opsRoutes);
  app.use('/api/mobile', mobileRoutes);
  app.use('/api/entities', entityRoutes);
  app.use('/api/clocking', clockingRoutes);
  app.use('/api/pti', ptiRoutes);
  await new Promise((resolve) => { server = app.listen(0, resolve); });
  base = `http://127.0.0.1:${server.address().port}`;

  await prisma.company.createMany({ data: [{ id: companyA }, { id: companyB }], skipDuplicates: true });
  const passwordHash = await bcrypt.hash(password, 10);
  ids.adminA = `admin-a8-${companyA}`;
  ids.adminB = `admin-b8-${companyB}`;
  ids.agentUser = `agent-a8-${companyA}`;
  ids.agentUser2 = `agent-a8b-${companyA}`;
  ids.clientUser = `client-a8-${companyA}`;
  await prisma.user.create({ data: { id: ids.adminA, email: `admin-a-${companyA}@lot8.test`, passwordHash, role: 'admin', companyId: companyA } });
  await prisma.user.create({ data: { id: ids.adminB, email: `admin-b-${companyB}@lot8.test`, passwordHash, role: 'admin', companyId: companyB } });
  await prisma.user.create({ data: { id: ids.agentUser, email: `agent-a-${companyA}@lot8.test`, passwordHash, role: 'agent', companyId: companyA } });
  await prisma.user.create({ data: { id: ids.agentUser2, email: `agent-b-${companyA}@lot8.test`, passwordHash, role: 'agent', companyId: companyA } });
  await prisma.user.create({ data: { id: ids.clientUser, email: `client-a-${companyA}@lot8.test`, passwordHash, role: 'client', companyId: companyA } });
  tokens.adminA = signToken({ id: ids.adminA, email: `admin-a-${companyA}@lot8.test`, role: 'admin', companyId: companyA, tokenVersion: 0 });
  tokens.adminB = signToken({ id: ids.adminB, email: `admin-b-${companyB}@lot8.test`, role: 'admin', companyId: companyB, tokenVersion: 0 });
  tokens.agentA = signToken({ id: ids.agentUser, email: `agent-a-${companyA}@lot8.test`, role: 'agent', companyId: companyA, tokenVersion: 0 });
  tokens.agentA2 = signToken({ id: ids.agentUser2, email: `agent-b-${companyA}@lot8.test`, role: 'agent', companyId: companyA, tokenVersion: 0 });
  tokens.clientA = signToken({ id: ids.clientUser, email: `client-a-${companyA}@lot8.test`, role: 'client', companyId: companyA, tokenVersion: 0 });

  ids.agentA = `${companyA}-agent`;
  ids.agentA2 = `${companyA}-agent2`;
  ids.siteA = `${companyA}-site`;
  ids.siteB = `${companyB}-site`;
  ids.postA = `${companyA}-post`;
  await prisma.agent.create({ data: { id: ids.agentA, companyId: companyA, data: { email: `agent-a-${companyA}@lot8.test`, status: 'actif', user_id: ids.agentUser } } });
  await prisma.agent.create({ data: { id: ids.agentA2, companyId: companyA, data: { email: `agent-b-${companyA}@lot8.test`, status: 'actif', user_id: ids.agentUser2 } } });
  await prisma.agentUserLink.create({ data: { id: randomUUID(), companyId: companyA, userId: ids.agentUser, agentId: ids.agentA, linkedBy: ids.adminA } });
  await prisma.agentUserLink.create({ data: { id: randomUUID(), companyId: companyA, userId: ids.agentUser2, agentId: ids.agentA2, linkedBy: ids.adminA } });
  await prisma.site.create({ data: { id: ids.siteA, companyId: companyA, data: { name: 'Site A' } } });
  await prisma.site.create({ data: { id: ids.siteB, companyId: companyB, data: { name: 'Site B' } } });
  await prisma.securityPost.create({ data: { id: ids.postA, companyId: companyA, siteId: ids.siteA, name: 'Poste A' } });
});

after(async () => {
  if (!enabled) return;
  try {
    const companies = [companyA, companyB];
    const { cleanupLot8CompanyRows } = await import('./lib/lot8TestCleanup.js');
    const { cleanupLot7CompanyRows } = await import('./lib/lot7TestCleanup.js');
    const { cleanupLot6CompanyRows } = await import('./lib/lot6TestCleanup.js');
    const { cleanupLot4CompanyRows } = await import('./lib/lot4TestCleanup.js');
    await cleanupLot8CompanyRows(prisma, companies);
    await cleanupLot7CompanyRows(prisma, companies);
    await cleanupLot6CompanyRows(prisma, companies);
    await cleanupLot4CompanyRows(prisma, companies);
    await prisma.companySettings.deleteMany({ where: { companyId: { in: companies } } });
    await prisma.serviceSession.deleteMany({ where: { companyId: { in: companies } } });
    await prisma.vacation.deleteMany({ where: { companyId: { in: companies } } });
    await prisma.securityPost.deleteMany({ where: { companyId: { in: companies } } });
    await prisma.agentUserLink.deleteMany({ where: { companyId: { in: companies } } });
    await prisma.sitePolicy.deleteMany({ where: { companyId: { in: companies } } });
    await prisma.site.deleteMany({ where: { companyId: { in: companies } } });
    await prisma.agent.deleteMany({ where: { companyId: { in: companies } } });
    await prisma.user.deleteMany({ where: { companyId: { in: companies } } });
    await prisma.company.deleteMany({ where: { id: { in: companies } } });
  } finally {
    if (server) await new Promise((resolve) => server.close(resolve));
    if (prisma) await prisma.$disconnect();
  }
});

test('entrée et sortie visiteur, badge, refus motivé', { skip }, async () => {
  const created = await api('POST', '/api/ops/visitors', {
    token: tokens.adminA,
    body: { site_id: ids.siteA, last_name: 'Martin', first_name: 'Léa', host_name: 'Accueil', reason: 'réunion' },
  });
  assert.equal(created.status, 201);
  const visitId = created.body.visit.id;
  const arrived = await api('POST', `/api/ops/visits/${visitId}/arrive`, { token: tokens.agentA, body: {} });
  assert.equal(arrived.status, 200);
  assert.equal(arrived.body.status, 'present');
  const present = await api('GET', '/api/ops/visits/present', { token: tokens.adminA });
  assert.ok(present.body.some((row) => row.id === visitId));
  const badge = await api('POST', '/api/ops/badges', { token: tokens.adminA, body: { site_id: ids.siteA, reference: 'V-1' } });
  assert.equal(badge.status, 201);
  const assigned = await api('POST', `/api/ops/badges/${badge.body.id}/assign`, { token: tokens.agentA, body: { visit_id: visitId } });
  assert.equal(assigned.status, 200);
  const blocked = await api('POST', `/api/ops/visits/${visitId}/depart`, { token: tokens.agentA });
  assert.equal(blocked.status, 409);
  const returned = await api('POST', `/api/ops/badges/${badge.body.id}/return`, { token: tokens.agentA, body: {} });
  assert.equal(returned.status, 200);
  const departed = await api('POST', `/api/ops/visits/${visitId}/depart`, { token: tokens.agentA });
  assert.equal(departed.status, 200);
  const refusedCreate = await api('POST', '/api/ops/visitors', { token: tokens.adminA, body: { site_id: ids.siteA, last_name: 'X' } });
  const refused = await api('POST', `/api/ops/visits/${refusedCreate.body.visit.id}/arrive`, {
    token: tokens.adminA,
    body: { refuse: true, refuse_reason: 'hors horaires' },
  });
  assert.equal(refused.body.status, 'refuse');
});

test('double attribution de badge et badge non restitué', { skip }, async () => {
  const visit1 = await api('POST', '/api/ops/visitors', { token: tokens.adminA, body: { site_id: ids.siteA, last_name: 'A' } });
  const visit2 = await api('POST', '/api/ops/visitors', { token: tokens.adminA, body: { site_id: ids.siteA, last_name: 'B' } });
  await api('POST', `/api/ops/visits/${visit1.body.visit.id}/arrive`, { token: tokens.adminA, body: {} });
  await api('POST', `/api/ops/visits/${visit2.body.visit.id}/arrive`, { token: tokens.adminA, body: {} });
  const badge = await api('POST', '/api/ops/badges', { token: tokens.adminA, body: { site_id: ids.siteA, reference: 'V-2' } });
  const first = await api('POST', `/api/ops/badges/${badge.body.id}/assign`, { token: tokens.adminA, body: { visit_id: visit1.body.visit.id } });
  assert.equal(first.status, 200);
  const second = await api('POST', `/api/ops/badges/${badge.body.id}/assign`, { token: tokens.adminA, body: { visit_id: visit2.body.visit.id } });
  assert.equal(second.status, 409);
});

test('double emprunt concurrent d’une clé, restitution, transfert, perte', { skip }, async () => {
  const key = await api('POST', '/api/ops/keys', {
    token: tokens.adminA,
    body: { site_id: ids.siteA, reference: 'K-1', name: 'Local technique', key_type: 'cle_physique' },
  });
  assert.equal(key.status, 201);
  const [a, b] = await Promise.all([
    api('POST', `/api/ops/keys/${key.body.id}/loan`, { token: tokens.agentA, body: { beneficiary_name: 'Agent A' } }),
    api('POST', `/api/ops/keys/${key.body.id}/loan`, { token: tokens.agentA2, body: { beneficiary_name: 'Agent B' } }),
  ]);
  const statuses = [a.status, b.status].sort();
  assert.deepEqual(statuses, [200, 409]);
  const returned = await api('POST', `/api/ops/keys/${key.body.id}/return`, { token: tokens.adminA, body: { beneficiary_ack: true } });
  assert.equal(returned.status, 200);
  await api('POST', `/api/ops/keys/${key.body.id}/loan`, { token: tokens.adminA, body: { beneficiary_name: 'Agent A' } });
  const transferred = await api('POST', `/api/ops/keys/${key.body.id}/transfer`, { token: tokens.adminA, body: { beneficiary_name: 'Agent B' } });
  assert.equal(transferred.status, 200);
  const lost = await api('POST', `/api/ops/keys/${key.body.id}/lost`, { token: tokens.adminA, body: { reason: 'égarée' } });
  assert.equal(lost.status, 200);
  const correction = await api('POST', `/api/ops/keys/${key.body.id}/correct`, { token: tokens.adminA, body: { reason: 'inventaire' } });
  assert.equal(correction.status, 200);
});

test('accès interentreprises et visibilité client', { skip }, async () => {
  const created = await api('POST', '/api/ops/visitors', { token: tokens.adminA, body: { site_id: ids.siteA, last_name: 'Iso' } });
  const foreign = await api('POST', `/api/ops/visits/${created.body.visit.id}/arrive`, { token: tokens.adminB, body: {} });
  assert.equal(foreign.status, 404);
  const clientWrite = await api('POST', '/api/ops/visitors', { token: tokens.clientA, body: { site_id: ids.siteA } });
  assert.equal(clientWrite.status, 403);
  const portal = await api('GET', '/api/ops/portal', { token: tokens.clientA });
  assert.equal(portal.status, 200);
  assert.equal(portal.body.visitors_personal_data, false);
  assert.equal(portal.body.pti, false);
  const present = await api('GET', '/api/ops/visits/present', { token: tokens.clientA });
  assert.equal(present.status, 403);
});

test('passation complète, incomplète, usurpation, agent entrant absent', { skip }, async () => {
  const fake = await api('POST', '/api/ops/handovers', {
    token: tokens.adminA,
    body: { site_id: ids.siteA, outgoing_agent_id: ids.agentA, incoming_agent_id: ids.agentA2, create_clocking: true },
  });
  assert.equal(fake.status, 409);
  const created = await api('POST', '/api/ops/handovers', {
    token: tokens.agentA,
    body: { site_id: ids.siteA, outgoing_agent_id: ids.agentA, incoming_agent_id: ids.agentA2 },
  });
  assert.equal(created.status, 201);
  const transmitted = await api('POST', `/api/ops/handovers/${created.body.id}/transmit`, { token: tokens.agentA });
  assert.equal(transmitted.status, 200);
  const usurped = await api('POST', `/api/ops/handovers/${created.body.id}/ack`, { token: tokens.agentA2, body: { role: 'sortant' } });
  assert.equal(usurped.status, 403);
  const outAck = await api('POST', `/api/ops/handovers/${created.body.id}/ack`, { token: tokens.agentA, body: { role: 'sortant' } });
  assert.equal(outAck.body.status, 'en_attente_validation');
  const inAck = await api('POST', `/api/ops/handovers/${created.body.id}/ack`, { token: tokens.agentA2, body: { role: 'entrant' } });
  assert.equal(inAck.body.status, 'validee');

  const absent = await api('POST', '/api/ops/handovers', {
    token: tokens.adminA,
    body: { site_id: ids.siteA, outgoing_agent_id: ids.agentA, incoming_absent: true },
  });
  const absentTx = await api('POST', `/api/ops/handovers/${absent.body.id}/transmit`, { token: tokens.adminA });
  assert.equal(absentTx.body.status, 'incomplete');
});

test('intervention affectée, réaffectée, transition interdite', { skip }, async () => {
  const created = await api('POST', '/api/ops/interventions', {
    token: tokens.adminA,
    body: { site_id: ids.siteA, reason: 'alarme', kind: 'alarme', priority: 'urgente' },
  });
  assert.equal(created.status, 201);
  assert.equal(created.body.pti_rescue_chain, false);
  const forbidden = await api('POST', `/api/ops/interventions/${created.body.id}/transition`, { token: tokens.adminA, body: { status: 'terminee' } });
  assert.equal(forbidden.status, 409);
  const assigned = await api('POST', `/api/ops/interventions/${created.body.id}/transition`, {
    token: tokens.adminA,
    body: { status: 'affectee', assignee_agent_id: ids.agentA },
  });
  assert.equal(assigned.status, 200);
  const reassigned = await api('POST', `/api/ops/interventions/${created.body.id}/transition`, {
    token: tokens.adminA,
    body: { status: 'affectee', assignee_agent_id: ids.agentA2 },
  });
  assert.equal(reassigned.status, 200);
  await api('POST', `/api/ops/interventions/${created.body.id}/transition`, { token: tokens.agentA2, body: { status: 'acceptee' } });
  await api('POST', `/api/ops/interventions/${created.body.id}/transition`, { token: tokens.agentA2, body: { status: 'en_deplacement' } });
  const arrived = await api('POST', `/api/ops/interventions/${created.body.id}/transition`, { token: tokens.agentA2, body: { status: 'sur_site' } });
  assert.equal(arrived.body.arrivalVerified, false);
});

test('contrôle qualité, calcul pondéré, critère non applicable, non-conformité critique', { skip }, async () => {
  const scored = scoreQuality(
    [
      { id: 'c1', coefficient: 2, maxScore: 1, critical: false },
      { id: 'c2', coefficient: 1, maxScore: 1, critical: true },
      { id: 'c3', coefficient: 5, maxScore: 1, critical: false },
    ],
    [
      { criterionId: 'c1', value: { yes: true } },
      { criterionId: 'c2', value: { yes: false } },
      { criterionId: 'c3', notApplicable: true, value: {} },
    ],
  );
  assert.equal(scored.score, Number((2 / 3).toFixed(4)));
  assert.equal(scored.criticalFail, true);

  const template = await api('POST', '/api/ops/quality/templates', {
    token: tokens.adminA,
    body: {
      name: 'Poste',
      criteria: [
        { id: 'c1', coefficient: 2, maxScore: 1 },
        { id: 'c2', coefficient: 1, maxScore: 1, critical: true },
        { id: 'c3', coefficient: 5, maxScore: 1 },
      ],
    },
  });
  const inspection = await api('POST', '/api/ops/quality/inspections', {
    token: tokens.adminA,
    body: { template_id: template.body.template.id, site_id: ids.siteA, kind: 'inopine', notify_agent: true },
  });
  assert.equal(inspection.body.notifyAgent, false);
  const submitted = await api('POST', `/api/ops/quality/inspections/${inspection.body.id}/submit`, {
    token: tokens.adminA,
    body: {
      answers: [
        { criterion_id: 'c1', value: { yes: true } },
        { criterion_id: 'c2', value: { yes: false } },
        { criterion_id: 'c3', not_applicable: true, value: {} },
      ],
    },
  });
  assert.equal(submitted.status, 200);
  assert.equal(submitted.body.criticalFail, true);
  assert.equal(submitted.body.disciplinary_sanction, false);
  const action = await api('POST', '/api/ops/corrective-actions', {
    token: tokens.adminA,
    body: { non_conformity_id: (await prisma.opsNonConformity.findFirst({ where: { companyId: companyA, inspectionId: inspection.body.id } })).id, description: 'Reprendre le point' },
  });
  assert.equal(action.status, 201);
});

test('checklist obligatoire, matériel, message, export, hors connexion', { skip }, async () => {
  const checklist = await api('POST', '/api/ops/checklists/templates', {
    token: tokens.adminA,
    body: { name: 'Ouverture', kind: 'ouverture', items: [{ id: 'i1', label: 'Issues', mandatory: true }] },
  });
  const incomplete = await api('POST', '/api/ops/checklists/executions', {
    token: tokens.agentA,
    body: { template_id: checklist.body.template.id, answers: {} },
  });
  assert.equal(incomplete.status, 409);
  const done = await api('POST', '/api/ops/checklists/executions', {
    token: tokens.agentA,
    body: { template_id: checklist.body.template.id, answers: { i1: 'oui' } },
  });
  assert.equal(done.status, 201);

  const equipment = await api('POST', '/api/ops/equipment', {
    token: tokens.adminA,
    body: { reference: 'R-1', name: 'Radio', category: 'radio', site_id: ids.siteA },
  });
  await api('POST', `/api/ops/equipment/${equipment.body.id}/assign`, { token: tokens.adminA, body: { agent_id: ids.agentA } });
  const lost = await api('POST', `/api/ops/equipment/${equipment.body.id}/return`, { token: tokens.adminA, body: { lost: true } });
  assert.equal(lost.body.status, 'manquant');

  const forbiddenMsg = await api('POST', '/api/ops/messages', {
    token: tokens.agentA,
    body: { scope_kind: 'agence', body: 'interdit' },
  });
  assert.equal(forbiddenMsg.status, 403);
  const sent = await api('POST', '/api/ops/messages', {
    token: tokens.adminA,
    body: { scope_kind: 'individuel', recipient_id: ids.agentUser, body: 'Consigne courte' },
  });
  assert.equal(sent.body.sent, true);
  assert.equal(sent.body.read, false);
  const real = await api('POST', '/api/ops/messages', { token: tokens.adminA, body: { body: 'x', real_send: true } });
  assert.equal(real.status, 403);

  const exportDenied = await api('GET', '/api/ops/export/visiteurs', { token: tokens.clientA });
  assert.equal(exportDenied.status, 403);
  const exported = await api('GET', '/api/ops/export/cles?format=xlsx', { token: tokens.adminA });
  assert.equal(exported.status, 200);

  const key = await api('POST', '/api/ops/keys', {
    token: tokens.adminA,
    body: { site_id: ids.siteA, reference: 'K-OFF', name: 'Badge local', key_type: 'trousseau' },
  });
  await api('POST', `/api/ops/keys/${key.body.id}/loan`, { token: tokens.adminA, body: { beneficiary_name: 'A' } });
  const conflict = await api('POST', '/api/ops/offline/sync', {
    token: tokens.agentA,
    body: { kind: 'key_loan', key_id: key.body.id, beneficiary_name: 'B', client_event_id: randomUUID() },
  });
  assert.equal(conflict.body.status, 'conflit');
  assert.equal(conflict.body.confirmed, false);
});

test('échec d’audit, CRUD générique, matériel interdit, SOS non bloqué', { skip }, async () => {
  process.env.PHOENIX_TEST_FAIL_AUDIT = '1';
  const failed = await api('POST', '/api/ops/visitors', { token: tokens.adminA, body: { site_id: ids.siteA, last_name: 'Audit' } });
  process.env.PHOENIX_TEST_FAIL_AUDIT = '0';
  assert.equal(failed.status, 500);

  const genericKey = await api('POST', '/api/entities/PretMateriel', { token: tokens.adminA, body: { ops_inventory: true, name: 'x' } });
  assert.equal(genericKey.status, 403);
  const genericInt = await api('POST', '/api/entities/BonIntervention', { token: tokens.adminA, body: { field_ops: true } });
  assert.equal(genericInt.status, 403);
  const hardware = await api('POST', '/api/ops/access/events', {
    token: tokens.adminA,
    body: { site_id: ids.siteA, hardware_command: true, subject_name: 'x' },
  });
  assert.equal(hardware.status, 403);

  const { describePtiBridge } = await import('./lib/ptiBridge.js');
  const bridge = describePtiBridge();
  assert.equal(bridge.operational, false);
  assert.equal(bridge.certified, false);
});

test('déduplication des alertes exploitation', { skip }, async () => {
  const { detectOpsCompany } = await import('./lib/opsDetect.js');
  const task = await api('POST', '/api/ops/tasks', {
    token: tokens.adminA,
    body: { title: 'Fermeture', mandatory: true, due_at: new Date(Date.now() - 3600000).toISOString(), site_id: ids.siteA },
  });
  assert.equal(task.status, 201);
  await detectOpsCompany(companyA);
  await detectOpsCompany(companyA);
  const alerts = await prisma.operationalAlert.findMany({ where: { companyId: companyA, anomalyKey: `ops-task:${task.body.id}` } });
  assert.equal(alerts.length, 1);
});
