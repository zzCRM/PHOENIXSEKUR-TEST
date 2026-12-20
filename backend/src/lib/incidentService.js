import { randomUUID } from 'node:crypto';
import { prisma } from './prisma.js';
import { writeAuditEvent } from './auditEvent.js';
import { LogbookError } from './logbookService.js';

const STAFF = new Set(['admin', 'supervisor', 'superadmin']);
const TRANSITIONS = {
  ouvert: ['pris_en_charge'],
  pris_en_charge: ['en_cours'],
  en_cours: ['resolu'],
  resolu: ['cloture'],
  cloture: [],
};

async function audit(tx, user, action, targetId, extra = {}) {
  if (process.env.PHOENIX_TEST_FAIL_AUDIT === '1') throw new LogbookError('audit_echec', 'Échec d’audit.', 500);
  await writeAuditEvent(tx, {
    companyId: user.companyId,
    actorId: user.sub,
    action,
    targetType: 'IncidentCase',
    targetId,
    reason: extra.reason || null,
    after: extra.after || null,
  });
}

export async function openIncident(user, body = {}) {
  if (!body.event_id) throw new LogbookError('evenement_requis', 'Un incident exige un événement d’origine.', 400);
  return prisma.$transaction(async (tx) => {
    const event = await tx.mainCouranteEvent.findUnique({ where: { id: String(body.event_id) } });
    if (!event || event.companyId !== user.companyId) throw new LogbookError('introuvable', 'Événement introuvable.', 404);
    const incident = await tx.incidentCase.create({
      data: {
        id: randomUUID(),
        companyId: user.companyId,
        reference: `INC-${Date.now().toString(36).toUpperCase()}-${randomUUID().slice(0, 4)}`,
        eventId: event.id,
        siteId: body.site_id || event.siteId,
        postId: body.post_id || event.postId,
        category: body.category || event.category,
        severity: body.severity || event.severity,
        ownerUserId: body.owner_user_id || null,
        description: body.description || event.description,
        attachments: body.attachments || event.attachments || [],
        status: 'ouvert',
      },
    });
    await tx.incidentAction.create({
      data: {
        id: randomUUID(),
        companyId: user.companyId,
        incidentId: incident.id,
        authorUserId: user.sub,
        kind: 'ouverture',
        toStatus: 'ouvert',
        comment: body.comment || null,
      },
    });
    await audit(tx, user, 'incident_open', incident.id, { after: { status: 'ouvert', eventId: event.id } });
    return incident;
  });
}

export async function assignIncident(user, incidentId, body = {}) {
  if (!STAFF.has(user.role)) throw new LogbookError('action_interdite', 'Affectation réservée aux responsables.', 403);
  if (!body.owner_user_id) throw new LogbookError('responsable_requis', 'Un responsable est requis.', 400);
  return prisma.$transaction(async (tx) => {
    const incident = await tx.incidentCase.findUnique({ where: { id: incidentId } });
    if (!incident || incident.companyId !== user.companyId) throw new LogbookError('introuvable', 'Incident introuvable.', 404);
    const updated = await tx.incidentCase.update({
      where: { id: incident.id },
      data: { ownerUserId: String(body.owner_user_id) },
    });
    await tx.incidentAction.create({
      data: {
        id: randomUUID(),
        companyId: user.companyId,
        incidentId: incident.id,
        authorUserId: user.sub,
        kind: 'affectation',
        comment: body.comment || null,
      },
    });
    await audit(tx, user, 'incident_assign', incident.id, { after: { owner: updated.ownerUserId } });
    return updated;
  });
}

export async function changeIncidentStatus(user, incidentId, body = {}) {
  if (!STAFF.has(user.role)) throw new LogbookError('action_interdite', 'Changement de statut réservé aux responsables.', 403);
  const next = String(body.status || '');
  return prisma.$transaction(async (tx) => {
    const incident = await tx.incidentCase.findUnique({ where: { id: incidentId } });
    if (!incident || incident.companyId !== user.companyId) throw new LogbookError('introuvable', 'Incident introuvable.', 404);
    if (!(TRANSITIONS[incident.status] || []).includes(next)) {
      throw new LogbookError('transition_interdite', 'Transition de statut interdite.', 409);
    }
    const updated = await tx.incidentCase.update({
      where: { id: incident.id },
      data: { status: next, closedAt: next === 'cloture' ? new Date() : incident.closedAt },
    });
    await tx.incidentAction.create({
      data: {
        id: randomUUID(),
        companyId: user.companyId,
        incidentId: incident.id,
        authorUserId: user.sub,
        kind: 'statut',
        fromStatus: incident.status,
        toStatus: next,
        comment: body.comment || null,
        measures: body.measures || null,
      },
    });
    await audit(tx, user, 'incident_status', incident.id, { after: { from: incident.status, to: next } });
    return updated;
  });
}

export async function getIncident(user, incidentId) {
  const incident = await prisma.incidentCase.findUnique({
    where: { id: incidentId },
    include: { actions: { orderBy: { createdAt: 'asc' } } },
  });
  if (!incident || incident.companyId !== user.companyId) throw new LogbookError('introuvable', 'Incident introuvable.', 404);
  if (user.role === 'client') throw new LogbookError('acces_refuse', 'Incident interne.', 403);
  return incident;
}

export async function listIncidents(user) {
  if (user.role === 'client') return [];
  return prisma.incidentCase.findMany({
    where: { companyId: user.companyId },
    include: { actions: true },
    orderBy: { createdAt: 'desc' },
    take: 200,
  });
}
