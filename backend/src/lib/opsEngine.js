import { randomUUID } from 'node:crypto';
import { prisma } from './prisma.js';
import { writeAuditEvent } from './auditEvent.js';
import { recordAutomaticEvent } from './logbookService.js';
import { resolveLinkedAgent } from './clockingService.js';
import {
  OpsError,
  HANDOVER_TRANSITIONS,
  INTERVENTION_TRANSITIONS,
  assertTransition,
  scoreQuality,
} from './opsState.js';

const STAFF = new Set(['admin', 'supervisor', 'superadmin']);
const AGENT = new Set(['agent', 'user', 'collaborateur']);

function isStaff(user) {
  return STAFF.has(user?.role);
}
function isAgent(user) {
  return AGENT.has(user?.role);
}
function isClient(user) {
  return user?.role === 'client';
}

async function audit(tx, user, action, targetType, targetId, extra = {}) {
  if (process.env.PHOENIX_TEST_FAIL_AUDIT === '1') {
    throw new OpsError('audit_echec', 'Échec d’audit.', 500);
  }
  await writeAuditEvent(tx, {
    companyId: user.companyId,
    actorId: user.sub,
    actorEmail: user.email,
    action,
    targetType,
    targetId,
    reason: extra.reason || null,
    after: extra.after || null,
  });
}

async function logbook(tx, user, payload) {
  return recordAutomaticEvent(tx, user, payload);
}

function requireCompany(user) {
  if (!user?.companyId) throw new OpsError('societe_requise', 'Société requise.', 403);
}

function requireWrite(user) {
  requireCompany(user);
  if (isClient(user)) throw new OpsError('ecriture_interdite', 'Un client ne peut pas écrire l’exploitation.', 403);
  if (!isStaff(user) && !isAgent(user)) throw new OpsError('ecriture_interdite', 'Écriture non autorisée.', 403);
}

function requireStaff(user) {
  requireCompany(user);
  if (!isStaff(user)) throw new OpsError('staff_requis', 'Action réservée aux responsables.', 403);
}

async function requireSite(companyId, siteId) {
  if (!siteId) throw new OpsError('site_requis', 'Site requis.', 400);
  const site = await prisma.site.findUnique({ where: { id: siteId } });
  if (!site || site.companyId !== companyId) throw new OpsError('site_introuvable', 'Site introuvable.', 404);
  return site;
}

async function agentOf(user) {
  if (!isAgent(user)) return null;
  return resolveLinkedAgent(user);
}

export async function opsOverview(user, filters = {}) {
  requireCompany(user);
  if (isClient(user)) return opsClientPortal(user);
  const companyId = user.companyId;
  const siteId = filters.site_id || undefined;
  const whereSite = siteId ? { siteId } : {};
  const [
    visitorsPresent,
    badgesAssigned,
    keysOut,
    handoversOpen,
    interventionsOpen,
    inspections,
    ncs,
    tasks,
    equipmentOut,
    messages,
  ] = await Promise.all([
    prisma.opsVisitorVisit.count({ where: { companyId, status: 'present', ...whereSite } }),
    prisma.opsBadgeAssignment.count({ where: { companyId, status: 'attribue' } }),
    prisma.opsKeyLoan.count({ where: { companyId, status: { in: ['emprunte', 'en_retard'] }, ...whereSite } }),
    prisma.opsServiceHandover.count({ where: { companyId, status: { notIn: ['validee', 'annulee'] }, ...whereSite } }),
    prisma.opsFieldIntervention.count({ where: { companyId, status: { notIn: ['cloturee', 'annulee'] }, ...whereSite } }),
    prisma.opsQualityInspection.count({ where: { companyId } }),
    prisma.opsNonConformity.count({ where: { companyId, status: { not: 'cloturee' } } }),
    prisma.opsOperationalTask.count({ where: { companyId, status: { not: 'faite' } } }),
    prisma.opsEquipmentAssignment.count({ where: { companyId, status: 'attribue' } }),
    prisma.opsInternalMessage.count({ where: { companyId } }),
  ]);
  return {
    visitors_present: visitorsPresent,
    badges_assigned: badgesAssigned,
    keys_out: keysOut,
    handovers_open: handoversOpen,
    interventions_open: interventionsOpen,
    inspections,
    non_conformities_open: ncs,
    tasks_open: tasks,
    equipment_assigned: equipmentOut,
    messages,
    hardware_access_control: false,
    pti_rescue_chain: false,
    notice: 'Registre logiciel d’exploitation. Aucune commande de porte, portail ou barrière. Aucune chaîne de secours PTI.',
  };
}

export async function opsClientPortal(user) {
  requireCompany(user);
  if (!isClient(user) && !isStaff(user)) throw new OpsError('portail_interdit', 'Portail client réservé.', 403);
  const companyId = user.companyId;
  const [interventions, inspections, ncs, actions, events] = await Promise.all([
    prisma.opsFieldIntervention.findMany({ where: { companyId, status: { in: ['terminee', 'cloturee'] } }, take: 50, orderBy: { requestedAt: 'desc' } }),
    prisma.opsQualityInspection.findMany({ where: { companyId, status: 'clos' }, take: 50, orderBy: { startedAt: 'desc' } }),
    prisma.opsNonConformity.findMany({ where: { companyId }, take: 50, orderBy: { createdAt: 'desc' } }),
    prisma.opsCorrectiveAction.findMany({ where: { companyId }, take: 50, orderBy: { createdAt: 'desc' } }),
    prisma.mainCouranteEvent.findMany({ where: { companyId, clientVisible: true }, take: 50, orderBy: { occurredAt: 'desc' } }),
  ]);
  return {
    interventions: interventions.map((row) => ({ id: row.id, site_id: row.siteId, status: row.status, reason: row.reason, result: row.result })),
    quality: inspections.map((row) => ({ id: row.id, score: row.score, critical_fail: row.criticalFail, kind: row.kind })),
    non_conformities: ncs.map((row) => ({ id: row.id, severity: row.severity, status: row.status, description: row.description })),
    corrective_actions: actions.map((row) => ({ id: row.id, status: row.status, description: row.description })),
    events: events.map((row) => ({ id: row.id, category: row.category, description: row.description, occurred_at: row.occurredAt })),
    visitors_personal_data: false,
    hr: false,
    gps_detail: false,
    pti: false,
  };
}

export async function createVisitor(user, body = {}) {
  requireWrite(user);
  await requireSite(user.companyId, body.site_id);
  return prisma.$transaction(async (tx) => {
    const visitor = await tx.opsVisitor.create({
      data: {
        id: randomUUID(),
        companyId: user.companyId,
        lastName: body.last_name || null,
        firstName: body.first_name || null,
        companyName: body.company_name || null,
        customFields: body.custom_fields || {},
      },
    });
    const visit = await tx.opsVisitorVisit.create({
      data: {
        id: randomUUID(),
        companyId: user.companyId,
        visitorId: visitor.id,
        clientId: body.client_id || null,
        siteId: body.site_id,
        postId: body.post_id || null,
        hostName: body.host_name || null,
        reason: body.reason || null,
        kind: body.kind || 'visite',
        status: body.appointment_at ? 'preenregistre' : 'preenregistre',
        appointmentAt: body.appointment_at ? new Date(body.appointment_at) : null,
        recordedBy: user.sub,
        clientEventId: body.client_event_id || null,
        customFields: body.custom_fields || {},
      },
    });
    await audit(tx, user, 'ops_visitor_create', 'OpsVisitorVisit', visit.id, { after: { status: visit.status } });
    return { visitor, visit };
  });
}

export async function arriveVisit(user, visitId, body = {}) {
  requireWrite(user);
  return prisma.$transaction(async (tx) => {
    const visit = await tx.opsVisitorVisit.findUnique({ where: { id: visitId } });
    if (!visit || visit.companyId !== user.companyId) throw new OpsError('introuvable', 'Visite introuvable.', 404);
    if (body.refuse) {
      if (!body.refuse_reason) throw new OpsError('motif_requis', 'Un refus d’accès doit être motivé.', 400);
      const refused = await tx.opsVisitorVisit.update({
        where: { id: visit.id },
        data: { status: 'refuse', authorized: false, refuseReason: body.refuse_reason, arrivedAt: new Date() },
      });
      await tx.opsAccessEvent.create({
        data: {
          id: randomUUID(),
          companyId: user.companyId,
          siteId: visit.siteId,
          postId: visit.postId,
          subjectKind: 'visiteur',
          subjectName: body.subject_name || visit.id,
          direction: 'entree',
          result: 'refus',
          reason: body.refuse_reason,
          recordedBy: user.sub,
        },
      });
      await audit(tx, user, 'ops_visit_refuse', 'OpsVisitorVisit', visit.id, { reason: body.refuse_reason });
      return refused;
    }
    const arrived = await tx.opsVisitorVisit.update({
      where: { id: visit.id },
      data: { status: 'present', authorized: true, arrivedAt: new Date() },
    });
    await tx.opsAccessEvent.create({
      data: {
        id: randomUUID(),
        companyId: user.companyId,
        siteId: visit.siteId,
        postId: visit.postId,
        subjectKind: 'visiteur',
        subjectName: body.subject_name || visit.id,
        direction: 'entree',
        result: 'autorise',
        recordedBy: user.sub,
      },
    });
    await logbook(tx, user, {
      sourceKey: `ops-visit-in:${visit.id}`,
      category: 'entree_visiteur',
      description: 'Entrée visiteur enregistrée',
      siteId: visit.siteId,
      postId: visit.postId,
      clientVisible: false,
      sourceType: 'OpsVisitorVisit',
      sourceId: visit.id,
    });
    await audit(tx, user, 'ops_visit_arrive', 'OpsVisitorVisit', visit.id);
    return arrived;
  });
}

export async function departVisit(user, visitId) {
  requireWrite(user);
  return prisma.$transaction(async (tx) => {
    const visit = await tx.opsVisitorVisit.findUnique({ where: { id: visitId } });
    if (!visit || visit.companyId !== user.companyId) throw new OpsError('introuvable', 'Visite introuvable.', 404);
    const assignment = await tx.opsBadgeAssignment.findFirst({ where: { companyId: user.companyId, visitId: visit.id, status: 'attribue' } });
    if (assignment) throw new OpsError('badge_non_restitue', 'Restituer le badge avant la sortie.', 409);
    const departed = await tx.opsVisitorVisit.update({
      where: { id: visit.id },
      data: { status: 'sorti', departedAt: new Date() },
    });
    await tx.opsAccessEvent.create({
      data: {
        id: randomUUID(),
        companyId: user.companyId,
        siteId: visit.siteId,
        postId: visit.postId,
        subjectKind: 'visiteur',
        subjectName: visit.id,
        direction: 'sortie',
        result: 'autorise',
        recordedBy: user.sub,
      },
    });
    await logbook(tx, user, {
      sourceKey: `ops-visit-out:${visit.id}`,
      category: 'sortie_visiteur',
      description: 'Sortie visiteur enregistrée',
      siteId: visit.siteId,
      clientVisible: false,
      sourceType: 'OpsVisitorVisit',
      sourceId: visit.id,
    });
    await audit(tx, user, 'ops_visit_depart', 'OpsVisitorVisit', visit.id);
    return departed;
  });
}

export async function listPresentVisitors(user, { siteId } = {}) {
  requireCompany(user);
  if (isClient(user)) throw new OpsError('lecture_interdite', 'Les données visiteurs ne sont pas exposées au client par défaut.', 403);
  return prisma.opsVisitorVisit.findMany({
    where: { companyId: user.companyId, status: 'present', ...(siteId ? { siteId } : {}) },
    orderBy: { arrivedAt: 'desc' },
  });
}

export async function listVisits(user, { siteId } = {}) {
  requireCompany(user);
  if (isClient(user)) throw new OpsError('lecture_interdite', 'Les données visiteurs ne sont pas exposées au client par défaut.', 403);
  return prisma.opsVisitorVisit.findMany({
    where: { companyId: user.companyId, ...(siteId ? { siteId } : {}) },
    orderBy: { createdAt: 'desc' },
    take: 100,
  });
}

export async function createBadge(user, body = {}) {
  requireStaff(user);
  await requireSite(user.companyId, body.site_id);
  const badge = await prisma.opsVisitorBadge.create({
    data: {
      id: randomUUID(),
      companyId: user.companyId,
      siteId: body.site_id,
      reference: body.reference,
      label: body.label || null,
      status: 'disponible',
    },
  });
  return { ...badge, hardware_access_control: false };
}

export async function assignBadge(user, badgeId, body = {}) {
  requireWrite(user);
  try {
    return await prisma.$transaction(async (tx) => {
      const badge = await tx.opsVisitorBadge.findUnique({ where: { id: badgeId } });
      if (!badge || badge.companyId !== user.companyId) throw new OpsError('introuvable', 'Badge introuvable.', 404);
      if (badge.status === 'desactive' || badge.status === 'perdu') throw new OpsError('badge_indisponible', 'Badge indisponible.', 409);
      const visit = await tx.opsVisitorVisit.findUnique({ where: { id: body.visit_id } });
      if (!visit || visit.companyId !== user.companyId) throw new OpsError('visite_introuvable', 'Visite introuvable.', 404);
      const assignment = await tx.opsBadgeAssignment.create({
        data: {
          id: randomUUID(),
          companyId: user.companyId,
          badgeId: badge.id,
          visitId: visit.id,
          assignedBy: user.sub,
          status: 'attribue',
        },
      });
      await tx.opsVisitorBadge.update({ where: { id: badge.id }, data: { status: 'attribue' } });
      await tx.opsVisitorVisit.update({ where: { id: visit.id }, data: { badgeId: badge.id } });
      await audit(tx, user, 'ops_badge_assign', 'OpsBadgeAssignment', assignment.id);
      return { assignment, confirmed: true, offline_official: false };
    });
  } catch (err) {
    if (err.code === 'P2002') throw new OpsError('badge_deja_attribue', 'Ce badge est déjà attribué.', 409);
    throw err;
  }
}

export async function returnBadge(user, badgeId, body = {}) {
  requireWrite(user);
  return prisma.$transaction(async (tx) => {
    const assignment = await tx.opsBadgeAssignment.findFirst({
      where: { companyId: user.companyId, badgeId, status: 'attribue' },
    });
    if (!assignment) throw new OpsError('introuvable', 'Aucune attribution active.', 404);
    const updated = await tx.opsBadgeAssignment.update({
      where: { id: assignment.id },
      data: { status: body.lost ? 'perdu' : 'restitue', returnedAt: new Date(), notes: body.notes || null },
    });
    await tx.opsVisitorBadge.update({
      where: { id: badgeId },
      data: { status: body.lost ? 'perdu' : 'disponible' },
    });
    await audit(tx, user, body.lost ? 'ops_badge_lost' : 'ops_badge_return', 'OpsBadgeAssignment', assignment.id);
    return updated;
  });
}

export async function createAccessAuthorization(user, body = {}) {
  requireStaff(user);
  await requireSite(user.companyId, body.site_id);
  return prisma.opsAccessAuthorization.create({
    data: {
      id: randomUUID(),
      companyId: user.companyId,
      siteId: body.site_id,
      postId: body.post_id || null,
      subjectKind: body.subject_kind || 'personnel',
      subjectName: body.subject_name,
      zones: body.zones || [],
      validFrom: new Date(body.valid_from || Date.now()),
      validUntil: new Date(body.valid_until || Date.now() + 86400000),
      hours: body.hours || {},
      createdBy: user.sub,
    },
  });
}

export async function recordAccessEvent(user, body = {}) {
  requireWrite(user);
  await requireSite(user.companyId, body.site_id);
  if (body.hardware_command) {
    throw new OpsError('materiel_interdit', 'Aucune commande réelle de porte, portail ou barrière.', 403);
  }
  return prisma.$transaction(async (tx) => {
    const event = await tx.opsAccessEvent.create({
      data: {
        id: randomUUID(),
        companyId: user.companyId,
        siteId: body.site_id,
        postId: body.post_id || null,
        authorizationId: body.authorization_id || null,
        subjectKind: body.subject_kind || 'visiteur',
        subjectName: body.subject_name || 'inconnu',
        direction: body.direction || 'entree',
        result: body.result || 'autorise',
        reason: body.reason || null,
        zone: body.zone || null,
        recordedBy: user.sub,
        clientEventId: body.client_event_id || null,
        hardwareCommand: false,
      },
    });
    await audit(tx, user, 'ops_access_event', 'OpsAccessEvent', event.id);
    return { ...event, hardware_command: false, notice: 'Registre uniquement. Aucune commande matérielle.' };
  });
}

export async function recordVehicle(user, body = {}) {
  requireWrite(user);
  await requireSite(user.companyId, body.site_id);
  return prisma.opsVehicleVisit.create({
    data: {
      id: randomUUID(),
      companyId: user.companyId,
      siteId: body.site_id,
      plate: body.plate || null,
      driverName: body.driver_name || null,
      purpose: body.purpose || null,
      recordedBy: user.sub,
    },
  });
}

export async function createKey(user, body = {}) {
  requireStaff(user);
  await requireSite(user.companyId, body.site_id);
  const keyType = body.key_type || 'cle_physique';
  if (!['cle_physique', 'trousseau', 'badge_acces'].includes(keyType)) {
    throw new OpsError('type_invalide', 'Type de clé invalide.', 400);
  }
  return prisma.opsKeyAsset.create({
    data: {
      id: randomUUID(),
      companyId: user.companyId,
      siteId: body.site_id,
      postId: body.post_id || null,
      reference: body.reference,
      name: body.name,
      room: body.room || null,
      keyType,
    },
  });
}

export async function loanKey(user, keyId, body = {}) {
  requireWrite(user);
  try {
    return await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM ops_key_assets WHERE id = ${keyId} AND company_id = ${user.companyId} FOR UPDATE`;
      const key = await tx.opsKeyAsset.findUnique({ where: { id: keyId } });
      if (!key || key.companyId !== user.companyId) throw new OpsError('introuvable', 'Clé introuvable.', 404);
      if (['perdue', 'desactivee'].includes(key.status)) throw new OpsError('cle_indisponible', 'Clé indisponible.', 409);
      const loan = await tx.opsKeyLoan.create({
        data: {
          id: randomUUID(),
          companyId: user.companyId,
          keyId: key.id,
          siteId: key.siteId,
          issuedBy: user.sub,
          beneficiaryUserId: body.beneficiary_user_id || null,
          beneficiaryName: body.beneficiary_name || 'bénéficiaire',
          dueAt: body.due_at ? new Date(body.due_at) : null,
          reason: body.reason || null,
          notes: body.notes || null,
          status: 'emprunte',
        },
      });
      await tx.opsKeyAsset.update({ where: { id: key.id }, data: { status: 'emprunte' } });
      await tx.opsKeyMovement.create({
        data: {
          id: randomUUID(),
          companyId: user.companyId,
          keyId: key.id,
          loanId: loan.id,
          siteId: key.siteId,
          kind: 'remise',
          actorId: user.sub,
          beneficiary: loan.beneficiaryName,
          reason: loan.reason,
          notes: loan.notes,
        },
      });
      await logbook(tx, user, {
        sourceKey: `ops-key-loan:${loan.id}`,
        category: 'remise_cle',
        description: `Remise de clé ${key.reference}`,
        siteId: key.siteId,
        clientVisible: false,
        sourceType: 'OpsKeyLoan',
        sourceId: loan.id,
      });
      await audit(tx, user, 'ops_key_loan', 'OpsKeyLoan', loan.id);
      return { loan, confirmed: true, offline_official: false };
    });
  } catch (err) {
    if (err.code === 'P2002') throw new OpsError('cle_deja_empruntee', 'Cette clé est déjà empruntée.', 409);
    throw err;
  }
}

export async function returnKey(user, keyId, body = {}) {
  requireWrite(user);
  return prisma.$transaction(async (tx) => {
    const loan = await tx.opsKeyLoan.findFirst({
      where: { companyId: user.companyId, keyId, status: { in: ['emprunte', 'en_retard'] } },
    });
    if (!loan) throw new OpsError('introuvable', 'Aucun emprunt actif.', 404);
    const updated = await tx.opsKeyLoan.update({
      where: { id: loan.id },
      data: { status: 'restitue', returnedAt: new Date(), beneficiaryAck: body.beneficiary_ack === true, notes: body.notes || loan.notes },
    });
    await tx.opsKeyAsset.update({ where: { id: keyId }, data: { status: 'disponible' } });
    await tx.opsKeyMovement.create({
      data: {
        id: randomUUID(),
        companyId: user.companyId,
        keyId,
        loanId: loan.id,
        siteId: loan.siteId,
        kind: 'restitution',
        actorId: user.sub,
        beneficiary: loan.beneficiaryName,
        notes: body.notes || null,
      },
    });
    await logbook(tx, user, {
      sourceKey: `ops-key-return:${loan.id}`,
      category: 'restitution_cle',
      description: 'Restitution de clé',
      siteId: loan.siteId,
      clientVisible: false,
      sourceType: 'OpsKeyLoan',
      sourceId: loan.id,
    });
    await audit(tx, user, 'ops_key_return', 'OpsKeyLoan', loan.id);
    return updated;
  });
}

export async function transferKey(user, keyId, body = {}) {
  requireWrite(user);
  return prisma.$transaction(async (tx) => {
    const loan = await tx.opsKeyLoan.findFirst({
      where: { companyId: user.companyId, keyId, status: { in: ['emprunte', 'en_retard'] } },
    });
    if (!loan) throw new OpsError('introuvable', 'Aucun emprunt actif à transférer.', 404);
    await tx.opsKeyLoan.update({
      where: { id: loan.id },
      data: { status: 'transfere', returnedAt: new Date() },
    });
    const next = await tx.opsKeyLoan.create({
      data: {
        id: randomUUID(),
        companyId: user.companyId,
        keyId,
        siteId: loan.siteId,
        issuedBy: user.sub,
        beneficiaryUserId: body.beneficiary_user_id || null,
        beneficiaryName: body.beneficiary_name || 'bénéficiaire',
        dueAt: body.due_at ? new Date(body.due_at) : loan.dueAt,
        reason: body.reason || 'transfert',
        status: 'emprunte',
      },
    });
    await tx.opsKeyMovement.create({
      data: {
        id: randomUUID(),
        companyId: user.companyId,
        keyId,
        loanId: next.id,
        siteId: loan.siteId,
        kind: 'transfert',
        actorId: user.sub,
        beneficiary: next.beneficiaryName,
        reason: body.reason || 'transfert',
      },
    });
    await audit(tx, user, 'ops_key_transfer', 'OpsKeyLoan', next.id);
    return next;
  });
}

export async function markKeyLost(user, keyId, body = {}) {
  requireWrite(user);
  if (!body.reason) throw new OpsError('motif_requis', 'Une perte doit être motivée.', 400);
  return prisma.$transaction(async (tx) => {
    const key = await tx.opsKeyAsset.findUnique({ where: { id: keyId } });
    if (!key || key.companyId !== user.companyId) throw new OpsError('introuvable', 'Clé introuvable.', 404);
    await tx.opsKeyLoan.updateMany({
      where: { companyId: user.companyId, keyId, status: { in: ['emprunte', 'en_retard'] } },
      data: { status: 'perdue' },
    });
    const updated = await tx.opsKeyAsset.update({ where: { id: keyId }, data: { status: 'perdue' } });
    await tx.opsKeyMovement.create({
      data: {
        id: randomUUID(),
        companyId: user.companyId,
        keyId,
        siteId: key.siteId,
        kind: 'perte',
        actorId: user.sub,
        reason: body.reason,
      },
    });
    await audit(tx, user, 'ops_key_lost', 'OpsKeyAsset', keyId, { reason: body.reason });
    return updated;
  });
}

export async function correctKeyMovement(user, keyId, body = {}) {
  requireStaff(user);
  if (!body.reason) throw new OpsError('motif_requis', 'Une correction administrative doit être motivée.', 400);
  const key = await prisma.opsKeyAsset.findUnique({ where: { id: keyId } });
  if (!key || key.companyId !== user.companyId) throw new OpsError('introuvable', 'Clé introuvable.', 404);
  return prisma.opsKeyMovement.create({
    data: {
      id: randomUUID(),
      companyId: user.companyId,
      keyId,
      siteId: key.siteId,
      kind: 'correction',
      actorId: user.sub,
      reason: body.reason,
      notes: body.notes || null,
    },
  });
}

export async function listKeys(user, { siteId } = {}) {
  requireCompany(user);
  return prisma.opsKeyAsset.findMany({
    where: { companyId: user.companyId, ...(siteId ? { siteId } : {}) },
    orderBy: { reference: 'asc' },
  });
}

async function buildHandoverSnapshot(companyId, siteId) {
  const [keys, badges, visitors, tasks, ncs, equipment] = await Promise.all([
    prisma.opsKeyLoan.findMany({ where: { companyId, siteId, status: { in: ['emprunte', 'en_retard'] } } }),
    prisma.opsBadgeAssignment.findMany({ where: { companyId, status: 'attribue' } }),
    prisma.opsVisitorVisit.findMany({ where: { companyId, siteId, status: 'present' } }),
    prisma.opsOperationalTask.findMany({ where: { companyId, siteId, status: { not: 'faite' } } }),
    prisma.opsNonConformity.findMany({ where: { companyId, siteId, status: { not: 'cloturee' } } }),
    prisma.opsEquipmentAssignment.findMany({ where: { companyId, status: 'attribue' } }),
  ]);
  return {
    keys: keys.map((row) => ({ id: row.id, keyId: row.keyId })),
    badges: badges.map((row) => ({ id: row.id, badgeId: row.badgeId })),
    visitors: visitors.map((row) => ({ id: row.id })),
    tasks: tasks.map((row) => ({ id: row.id, title: row.title })),
    anomalies: ncs.map((row) => ({ id: row.id })),
    equipment: equipment.map((row) => ({ id: row.id, assetId: row.assetId })),
    captured_at: new Date().toISOString(),
  };
}

export async function createHandover(user, body = {}) {
  requireWrite(user);
  await requireSite(user.companyId, body.site_id);
  const outgoing = isAgent(user) ? await agentOf(user) : null;
  const outgoingAgentId = body.outgoing_agent_id || outgoing?.id;
  if (!outgoingAgentId) throw new OpsError('agent_sortant_requis', 'Agent sortant requis.', 400);
  if (body.create_clocking === true) {
    throw new OpsError('fausse_prise_service', 'Une passation ne crée pas une prise de service.', 409);
  }
  const snapshot = await buildHandoverSnapshot(user.companyId, body.site_id);
  return prisma.$transaction(async (tx) => {
    const handover = await tx.opsServiceHandover.create({
      data: {
        id: randomUUID(),
        companyId: user.companyId,
        siteId: body.site_id,
        postId: body.post_id || null,
        outgoingAgentId,
        incomingAgentId: body.incoming_agent_id || null,
        outgoingSessionId: body.outgoing_session_id || null,
        incomingSessionId: body.incoming_session_id || null,
        outgoingVacationId: body.outgoing_vacation_id || null,
        incomingVacationId: body.incoming_vacation_id || null,
        status: 'brouillon',
        snapshot,
        observations: body.observations || null,
        adminException: body.admin_exception === true,
        incomingAbsent: body.incoming_absent === true,
        createdBy: user.sub,
      },
    });
    const items = [
      ['cles', 'Clés', snapshot.keys],
      ['badges', 'Badges', snapshot.badges],
      ['visiteurs', 'Visiteurs présents', snapshot.visitors],
      ['taches', 'Tâches non terminées', snapshot.tasks],
      ['anomalies', 'Anomalies non résolues', snapshot.anomalies],
      ['materiel', 'Matériel', snapshot.equipment],
    ];
    for (const [kind, label, payload] of items) {
      await tx.opsHandoverItem.create({
        data: { id: randomUUID(), companyId: user.companyId, handoverId: handover.id, kind, label, payload },
      });
    }
    await audit(tx, user, 'ops_handover_create', 'OpsServiceHandover', handover.id);
    return handover;
  });
}

export async function transmitHandover(user, handoverId) {
  requireWrite(user);
  return prisma.$transaction(async (tx) => {
    const handover = await tx.opsServiceHandover.findUnique({ where: { id: handoverId } });
    if (!handover || handover.companyId !== user.companyId) throw new OpsError('introuvable', 'Passation introuvable.', 404);
    const next = handover.incomingAbsent ? 'incomplete' : 'transmise';
    if (handover.status === 'brouillon') assertTransition(HANDOVER_TRANSITIONS, 'brouillon', 'en_attente_transmission');
    const updated = await tx.opsServiceHandover.update({
      where: { id: handover.id },
      data: { status: next === 'incomplete' ? 'incomplete' : 'en_attente_validation', transmittedAt: new Date() },
    });
    await logbook(tx, user, {
      sourceKey: `ops-handover:${handover.id}`,
      category: 'passation_service',
      description: 'Passation de service transmise',
      siteId: handover.siteId,
      clientVisible: false,
      sourceType: 'OpsServiceHandover',
      sourceId: handover.id,
    });
    await audit(tx, user, 'ops_handover_transmit', 'OpsServiceHandover', handover.id);
    return updated;
  });
}

export async function acknowledgeHandover(user, handoverId, body = {}) {
  requireWrite(user);
  const agent = await agentOf(user);
  return prisma.$transaction(async (tx) => {
    const handover = await tx.opsServiceHandover.findUnique({ where: { id: handoverId } });
    if (!handover || handover.companyId !== user.companyId) throw new OpsError('introuvable', 'Passation introuvable.', 404);
    const role = body.role;
    if (!['sortant', 'entrant'].includes(role)) throw new OpsError('role_requis', 'Rôle sortant ou entrant requis.', 400);
    if (isAgent(user)) {
      if (role === 'sortant' && agent?.id !== handover.outgoingAgentId) {
        throw new OpsError('usurpation', 'Validation sortante usurpée.', 403);
      }
      if (role === 'entrant' && agent?.id !== handover.incomingAgentId) {
        throw new OpsError('usurpation', 'Validation entrante usurpée.', 403);
      }
    }
    if (role === 'entrant' && handover.incomingAbsent && !handover.adminException) {
      throw new OpsError('entrant_absent', 'Agent entrant absent. Passation incomplète.', 409);
    }
    await tx.opsHandoverAcknowledgement.create({
      data: {
        id: randomUUID(),
        companyId: user.companyId,
        handoverId: handover.id,
        agentId: role === 'sortant' ? handover.outgoingAgentId : (handover.incomingAgentId || 'admin'),
        userId: user.sub,
        role,
        decision: body.decision || 'valide',
        comment: body.comment || null,
      },
    });
    const acks = await tx.opsHandoverAcknowledgement.findMany({ where: { companyId: user.companyId, handoverId: handover.id } });
    const outgoingOk = acks.some((row) => row.role === 'sortant' && row.decision === 'valide');
    const incomingOk = acks.some((row) => row.role === 'entrant' && row.decision === 'valide');
    const contested = acks.some((row) => row.decision === 'conteste');
    let status = handover.status;
    if (contested) status = 'contestee';
    else if (outgoingOk && incomingOk) status = 'validee';
    else if (outgoingOk && !incomingOk) status = 'en_attente_validation';
    const updated = await tx.opsServiceHandover.update({ where: { id: handover.id }, data: { status } });
    await audit(tx, user, 'ops_handover_ack', 'OpsServiceHandover', handover.id, { after: { role, status } });
    return updated;
  });
}

export async function cancelHandover(user, handoverId, reason) {
  requireStaff(user);
  if (!reason) throw new OpsError('motif_requis', 'Une annulation doit être motivée.', 400);
  const handover = await prisma.opsServiceHandover.findUnique({ where: { id: handoverId } });
  if (!handover || handover.companyId !== user.companyId) throw new OpsError('introuvable', 'Passation introuvable.', 404);
  return prisma.opsServiceHandover.update({
    where: { id: handoverId },
    data: { status: 'annulee', cancelReason: reason },
  });
}

export async function createIntervention(user, body = {}) {
  requireWrite(user);
  await requireSite(user.companyId, body.site_id);
  return prisma.$transaction(async (tx) => {
    const intervention = await tx.opsFieldIntervention.create({
      data: {
        id: randomUUID(),
        companyId: user.companyId,
        clientId: body.client_id || null,
        siteId: body.site_id,
        postId: body.post_id || null,
        reason: body.reason || 'intervention',
        kind: body.kind || 'ponctuelle',
        priority: body.priority || 'normale',
        createdBy: user.sub,
      },
    });
    await tx.opsInterventionEvent.create({
      data: {
        id: randomUUID(),
        companyId: user.companyId,
        interventionId: intervention.id,
        actorId: user.sub,
        kind: 'demande',
        toStatus: 'demandee',
      },
    });
    await logbook(tx, user, {
      sourceKey: `ops-int:${intervention.id}`,
      category: 'intervention',
      description: `Intervention demandée : ${intervention.reason}`,
      siteId: intervention.siteId,
      clientVisible: true,
      sourceType: 'OpsFieldIntervention',
      sourceId: intervention.id,
    });
    await audit(tx, user, 'ops_intervention_create', 'OpsFieldIntervention', intervention.id);
    return { ...intervention, pti_rescue_chain: false };
  });
}

export async function transitionIntervention(user, interventionId, body = {}) {
  requireWrite(user);
  return prisma.$transaction(async (tx) => {
    const intervention = await tx.opsFieldIntervention.findUnique({ where: { id: interventionId } });
    if (!intervention || intervention.companyId !== user.companyId) throw new OpsError('introuvable', 'Intervention introuvable.', 404);
    const to = body.status;
    assertTransition(INTERVENTION_TRANSITIONS, intervention.status, to);
    const data = { status: to };
    if (to === 'affectee') {
      data.assigneeAgentId = body.assignee_agent_id || intervention.assigneeAgentId;
      data.assignedAt = new Date();
    }
    if (to === 'en_deplacement') data.departedAt = new Date();
    if (to === 'sur_site') {
      data.arrivedAt = new Date();
      data.arrivalVerified = Boolean(body.proof);
    }
    if (to === 'en_cours') data.startedAt = new Date();
    if (to === 'terminee') {
      data.endedAt = new Date();
      data.result = body.result || null;
      data.measures = body.measures || null;
      data.observations = body.observations || intervention.observations;
    }
    const updated = await tx.opsFieldIntervention.update({ where: { id: intervention.id }, data });
    await tx.opsInterventionEvent.create({
      data: {
        id: randomUUID(),
        companyId: user.companyId,
        interventionId: intervention.id,
        actorId: user.sub,
        kind: to === 'affectee' && intervention.status === 'affectee' ? 'reaffectation' : 'transition',
        fromStatus: intervention.status,
        toStatus: to,
        assigneeAgentId: data.assigneeAgentId || intervention.assigneeAgentId,
        comment: body.comment || null,
      },
    });
    await audit(tx, user, 'ops_intervention_transition', 'OpsFieldIntervention', intervention.id, { after: { from: intervention.status, to } });
    return { ...updated, arrival_verified: updated.arrivalVerified, pti_rescue_chain: false };
  });
}

export async function createQualityTemplate(user, body = {}) {
  requireStaff(user);
  return prisma.$transaction(async (tx) => {
    const template = await tx.opsQualityTemplate.create({
      data: {
        id: randomUUID(),
        companyId: user.companyId,
        name: body.name || 'Contrôle',
        siteId: body.site_id || null,
        postId: body.post_id || null,
      },
    });
    const version = await tx.opsQualityTemplateVersion.create({
      data: {
        id: randomUUID(),
        companyId: user.companyId,
        templateId: template.id,
        version: 1,
        criteria: body.criteria || [],
        thresholds: body.thresholds || { pass: 0.7 },
        createdBy: user.sub,
      },
    });
    await audit(tx, user, 'ops_quality_template', 'OpsQualityTemplate', template.id);
    return { template, version };
  });
}

export async function startInspection(user, body = {}) {
  requireStaff(user);
  const version = await prisma.opsQualityTemplateVersion.findFirst({
    where: { companyId: user.companyId, templateId: body.template_id },
    orderBy: { version: 'desc' },
  });
  if (!version) throw new OpsError('modele_introuvable', 'Modèle qualité introuvable.', 404);
  const kind = body.kind || 'programme';
  return prisma.opsQualityInspection.create({
    data: {
      id: randomUUID(),
      companyId: user.companyId,
      templateId: body.template_id,
      versionId: version.id,
      siteId: body.site_id || null,
      postId: body.post_id || null,
      agentId: body.agent_id || null,
      inspectorId: user.sub,
      kind,
      notifyAgent: kind === 'inopine' ? false : body.notify_agent === true,
    },
  });
}

export async function submitInspection(user, inspectionId, body = {}) {
  requireStaff(user);
  return prisma.$transaction(async (tx) => {
    const inspection = await tx.opsQualityInspection.findUnique({ where: { id: inspectionId } });
    if (!inspection || inspection.companyId !== user.companyId) throw new OpsError('introuvable', 'Contrôle introuvable.', 404);
    const version = await tx.opsQualityTemplateVersion.findUnique({ where: { id: inspection.versionId } });
    const answers = body.answers || [];
    for (const answer of answers) {
      await tx.opsQualityAnswer.upsert({
        where: {
          companyId_inspectionId_criterionId: {
            companyId: user.companyId,
            inspectionId: inspection.id,
            criterionId: answer.criterion_id,
          },
        },
        create: {
          id: randomUUID(),
          companyId: user.companyId,
          inspectionId: inspection.id,
          criterionId: answer.criterion_id,
          value: answer.value ?? {},
          notApplicable: answer.not_applicable === true,
          observation: answer.observation || null,
          attachments: answer.attachments || [],
        },
        update: {
          value: answer.value ?? {},
          notApplicable: answer.not_applicable === true,
          observation: answer.observation || null,
        },
      });
    }
    const stored = await tx.opsQualityAnswer.findMany({ where: { inspectionId: inspection.id } });
    const scored = scoreQuality(version.criteria, stored);
    const updated = await tx.opsQualityInspection.update({
      where: { id: inspection.id },
      data: {
        status: 'clos',
        score: scored.score,
        criticalFail: scored.criticalFail,
        endedAt: new Date(),
        observations: body.observations || null,
      },
    });
    if (scored.criticalFail) {
      await tx.opsNonConformity.create({
        data: {
          id: randomUUID(),
          companyId: user.companyId,
          inspectionId: inspection.id,
          siteId: inspection.siteId,
          severity: 'critique',
          origin: 'controle_qualite',
          description: 'Critère critique non conforme',
          status: 'a_traiter',
          critical: true,
        },
      });
    }
    await logbook(tx, user, {
      sourceKey: `ops-quality:${inspection.id}`,
      category: 'controle_qualite',
      description: `Contrôle qualité clos, score ${scored.score}`,
      siteId: inspection.siteId,
      clientVisible: true,
      sourceType: 'OpsQualityInspection',
      sourceId: inspection.id,
    });
    await audit(tx, user, 'ops_quality_submit', 'OpsQualityInspection', inspection.id, { after: scored });
    return { ...updated, score: scored.score, criticalFail: scored.criticalFail, disciplinary_sanction: false };
  });
}

export async function createNonConformity(user, body = {}) {
  requireStaff(user);
  return prisma.opsNonConformity.create({
    data: {
      id: randomUUID(),
      companyId: user.companyId,
      inspectionId: body.inspection_id || null,
      incidentId: body.incident_id || null,
      siteId: body.site_id || null,
      severity: body.severity || 'majeure',
      origin: body.origin || 'manuel',
      description: body.description || 'Non-conformité',
      ownerUserId: body.owner_user_id || null,
      dueAt: body.due_at ? new Date(body.due_at) : null,
      critical: body.critical === true,
    },
  });
}

export async function createCorrectiveAction(user, body = {}) {
  requireStaff(user);
  const nc = await prisma.opsNonConformity.findUnique({ where: { id: body.non_conformity_id } });
  if (!nc || nc.companyId !== user.companyId) throw new OpsError('introuvable', 'Non-conformité introuvable.', 404);
  const action = await prisma.opsCorrectiveAction.create({
    data: {
      id: randomUUID(),
      companyId: user.companyId,
      nonConformityId: nc.id,
      description: body.description || 'Action corrective',
      ownerUserId: body.owner_user_id || null,
      dueAt: body.due_at ? new Date(body.due_at) : null,
    },
  });
  await prisma.opsNonConformity.update({ where: { id: nc.id }, data: { status: 'en_cours' } });
  return action;
}

export async function updateCorrectiveAction(user, actionId, body = {}) {
  requireStaff(user);
  const action = await prisma.opsCorrectiveAction.findUnique({ where: { id: actionId } });
  if (!action || action.companyId !== user.companyId) throw new OpsError('introuvable', 'Action introuvable.', 404);
  const status = body.status || action.status;
  return prisma.opsCorrectiveAction.update({
    where: { id: actionId },
    data: {
      status,
      evidence: body.evidence || action.evidence,
      verifiedAt: status === 'a_verifier' || status === 'cloturee' ? new Date() : action.verifiedAt,
      closedAt: status === 'cloturee' ? new Date() : action.closedAt,
    },
  });
}

export async function createChecklistTemplate(user, body = {}) {
  requireStaff(user);
  return prisma.$transaction(async (tx) => {
    const template = await tx.opsChecklistTemplate.create({
      data: {
        id: randomUUID(),
        companyId: user.companyId,
        name: body.name || 'Checklist',
        kind: body.kind || 'poste',
        siteId: body.site_id || null,
        postId: body.post_id || null,
      },
    });
    const version = await tx.opsChecklistTemplateVersion.create({
      data: {
        id: randomUUID(),
        companyId: user.companyId,
        templateId: template.id,
        version: 1,
        items: body.items || [],
        createdBy: user.sub,
      },
    });
    return { template, version };
  });
}

export async function executeChecklist(user, body = {}) {
  requireWrite(user);
  const version = await prisma.opsChecklistTemplateVersion.findFirst({
    where: { companyId: user.companyId, templateId: body.template_id },
    orderBy: { version: 'desc' },
  });
  if (!version) throw new OpsError('modele_introuvable', 'Checklist introuvable.', 404);
  const items = version.items || [];
  const answers = body.answers || {};
  for (const item of items) {
    if (item.mandatory && (answers[item.id] == null || answers[item.id] === '')) {
      throw new OpsError('checklist_incomplete', `Tâche obligatoire manquante : ${item.label || item.id}`, 409);
    }
  }
  const agent = isAgent(user) ? await agentOf(user) : null;
  return prisma.opsChecklistExecution.create({
    data: {
      id: randomUUID(),
      companyId: user.companyId,
      templateId: body.template_id,
      versionId: version.id,
      siteId: body.site_id || null,
      postId: body.post_id || null,
      agentId: agent?.id || body.agent_id || null,
      answers,
      status: 'faite',
      completedAt: new Date(),
    },
  });
}

export async function createTask(user, body = {}) {
  requireStaff(user);
  return prisma.opsOperationalTask.create({
    data: {
      id: randomUUID(),
      companyId: user.companyId,
      siteId: body.site_id || null,
      postId: body.post_id || null,
      assigneeId: body.assignee_id || null,
      title: body.title || 'Tâche',
      kind: body.kind || 'ponctuelle',
      mandatory: body.mandatory === true,
      dueAt: body.due_at ? new Date(body.due_at) : null,
      evidenceRequired: body.evidence_required === true,
    },
  });
}

export async function completeTask(user, taskId) {
  requireWrite(user);
  const task = await prisma.opsOperationalTask.findUnique({ where: { id: taskId } });
  if (!task || task.companyId !== user.companyId) throw new OpsError('introuvable', 'Tâche introuvable.', 404);
  return prisma.opsOperationalTask.update({ where: { id: taskId }, data: { status: 'faite' } });
}

export async function createEquipment(user, body = {}) {
  requireStaff(user);
  return prisma.opsEquipmentAsset.create({
    data: {
      id: randomUUID(),
      companyId: user.companyId,
      siteId: body.site_id || null,
      reference: body.reference,
      name: body.name,
      category: body.category || 'autre',
    },
  });
}

export async function assignEquipment(user, assetId, body = {}) {
  requireWrite(user);
  try {
    return await prisma.$transaction(async (tx) => {
      const asset = await tx.opsEquipmentAsset.findUnique({ where: { id: assetId } });
      if (!asset || asset.companyId !== user.companyId) throw new OpsError('introuvable', 'Matériel introuvable.', 404);
      const assignment = await tx.opsEquipmentAssignment.create({
        data: {
          id: randomUUID(),
          companyId: user.companyId,
          assetId,
          agentId: body.agent_id || null,
          assignedBy: user.sub,
        },
      });
      await tx.opsEquipmentAsset.update({ where: { id: assetId }, data: { status: 'attribue' } });
      await audit(tx, user, 'ops_equipment_assign', 'OpsEquipmentAssignment', assignment.id);
      return assignment;
    });
  } catch (err) {
    if (err.code === 'P2002') throw new OpsError('materiel_deja_attribue', 'Ce matériel est déjà attribué.', 409);
    throw err;
  }
}

export async function returnEquipment(user, assetId, body = {}) {
  requireWrite(user);
  return prisma.$transaction(async (tx) => {
    const assignment = await tx.opsEquipmentAssignment.findFirst({
      where: { companyId: user.companyId, assetId, status: 'attribue' },
    });
    if (!assignment) throw new OpsError('introuvable', 'Aucune attribution active.', 404);
    const lost = body.lost === true;
    await tx.opsEquipmentAssignment.update({
      where: { id: assignment.id },
      data: { status: lost ? 'perdu' : 'restitue', returnedAt: new Date() },
    });
    const asset = await tx.opsEquipmentAsset.update({
      where: { id: assetId },
      data: { status: lost ? 'manquant' : 'disponible', condition: body.condition || undefined },
    });
    if (lost) {
      await logbook(tx, user, {
        sourceKey: `ops-eq-missing:${assetId}`,
        category: 'materiel_manquant',
        description: 'Matériel manquant',
        siteId: asset.siteId,
        clientVisible: false,
        sourceType: 'OpsEquipmentAsset',
        sourceId: assetId,
      });
    }
    await audit(tx, user, lost ? 'ops_equipment_lost' : 'ops_equipment_return', 'OpsEquipmentAsset', assetId);
    return asset;
  });
}

export async function sendInternalMessage(user, body = {}) {
  requireWrite(user);
  if (body.real_send === true) throw new OpsError('envoi_reel_interdit', 'Aucun envoi réel vers des agents ou clients.', 403);
  if (isAgent(user) && body.scope_kind === 'agence' && !isStaff(user)) {
    throw new OpsError('message_interdit', 'Message d’agence non autorisé pour un agent.', 403);
  }
  return prisma.$transaction(async (tx) => {
    const message = await tx.opsInternalMessage.create({
      data: {
        id: randomUUID(),
        companyId: user.companyId,
        senderId: user.sub,
        scopeKind: body.scope_kind || 'individuel',
        scopeId: body.scope_id || null,
        recipientId: body.recipient_id || null,
        urgent: body.urgent === true,
        body: body.body || '',
        attachments: body.attachments || [],
        realSend: false,
      },
    });
    if (body.recipient_id) {
      await tx.opsMessageReceipt.create({
        data: {
          id: randomUUID(),
          companyId: user.companyId,
          messageId: message.id,
          userId: body.recipient_id,
        },
      });
    }
    await audit(tx, user, 'ops_message_send', 'OpsInternalMessage', message.id);
    return { ...message, sent: true, read: false, real_send: false };
  });
}

export async function ackMessage(user, messageId, { read = false } = {}) {
  requireCompany(user);
  const receipt = await prisma.opsMessageReceipt.findFirst({
    where: { companyId: user.companyId, messageId, userId: user.sub },
  });
  if (!receipt) throw new OpsError('introuvable', 'Accusé introuvable.', 404);
  return prisma.opsMessageReceipt.update({
    where: { id: receipt.id },
    data: read ? { readAt: new Date() } : {},
  });
}

export async function listMessages(user) {
  requireCompany(user);
  if (isStaff(user)) {
    return prisma.opsInternalMessage.findMany({ where: { companyId: user.companyId }, orderBy: { sentAt: 'desc' }, take: 100 });
  }
  return prisma.opsInternalMessage.findMany({
    where: {
      companyId: user.companyId,
      OR: [{ recipientId: user.sub }, { senderId: user.sub }, { scopeKind: { in: ['site', 'poste'] } }],
    },
    orderBy: { sentAt: 'desc' },
    take: 100,
  });
}

export async function syncOffline(user, body = {}) {
  requireWrite(user);
  const kind = body.kind;
  try {
    if (kind === 'key_loan') return { status: 'confirme', result: await loanKey(user, body.key_id, body) };
    if (kind === 'badge_assign') return { status: 'confirme', result: await assignBadge(user, body.badge_id, body) };
    if (kind === 'visit_arrive') return { status: 'confirme', result: await arriveVisit(user, body.visit_id, body) };
    throw new OpsError('hors_ligne_inconnu', 'Type hors connexion inconnu.', 400);
  } catch (err) {
    if (err.status === 409) {
      await prisma.opsOfflineConflict.create({
        data: {
          id: randomUUID(),
          companyId: user.companyId,
          kind,
          clientEventId: body.client_event_id || randomUUID(),
          actorId: user.sub,
          payload: body,
          reason: err.message,
        },
      });
      return { status: 'conflit', error: err.message, confirmed: false };
    }
    return { status: 'refuse', error: err.message, confirmed: false };
  }
}

export async function mobileOpsBootstrap(user) {
  requireCompany(user);
  const agent = isAgent(user) ? await agentOf(user) : null;
  const [keys, tasks, messages, interventions] = await Promise.all([
    prisma.opsKeyAsset.findMany({ where: { companyId: user.companyId }, take: 50 }),
    prisma.opsOperationalTask.findMany({ where: { companyId: user.companyId, status: { not: 'faite' } }, take: 50 }),
    listMessages(user),
    prisma.opsFieldIntervention.findMany({
      where: { companyId: user.companyId, ...(agent ? { assigneeAgentId: agent.id } : {}) },
      take: 50,
    }),
  ]);
  return {
    keys,
    tasks,
    messages,
    interventions,
    admin: false,
    offline_assignment_official: false,
  };
}

export { OpsError };
