import { randomUUID } from 'node:crypto';
import { prisma } from './prisma.js';
import { writeAuditEvent } from './auditEvent.js';
import { recordAutomaticEvent } from './logbookService.js';

export class AlertError extends Error {
  constructor(code, message, status = 400) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

const STAFF = new Set(['admin', 'supervisor', 'superadmin']);
const ACTIVE = new Set(['detectee', 'ouverte', 'notifiee', 'acquittee', 'en_cours', 'escaladee']);
const TERMINAL = new Set(['resolue', 'cloturee', 'annulee']);

const TRANSITIONS = {
  detectee: ['ouverte', 'annulee'],
  ouverte: ['notifiee', 'acquittee', 'en_cours', 'escaladee', 'resolue', 'annulee'],
  notifiee: ['acquittee', 'en_cours', 'escaladee', 'resolue', 'annulee'],
  acquittee: ['en_cours', 'escaladee', 'resolue', 'annulee'],
  en_cours: ['escaladee', 'resolue', 'annulee'],
  escaladee: ['acquittee', 'en_cours', 'resolue', 'annulee'],
  resolue: ['cloturee'],
  cloturee: [],
  annulee: [],
};

function requireStaff(user) {
  if (!STAFF.has(user.role)) throw new AlertError('acces_refuse', 'Action réservée à un responsable.', 403);
}

async function audit(tx, user, action, targetId, extra = {}) {
  if (process.env.PHOENIX_TEST_FAIL_AUDIT === '1') {
    throw new AlertError('audit_echec', 'Échec d’audit.', 500);
  }
  await writeAuditEvent(tx, {
    companyId: user.companyId,
    actorId: user.sub,
    actorEmail: user.email,
    action,
    targetType: extra.targetType || 'OperationalAlert',
    targetId,
    reason: extra.reason || null,
    after: extra.after || null,
  });
}

async function appendEvent(tx, alert, { actorId, kind, fromStatus, toStatus, comment, measures, payload }) {
  return tx.alertEvent.create({
    data: {
      id: randomUUID(),
      companyId: alert.companyId,
      alertId: alert.id,
      actorId: actorId || null,
      kind,
      fromStatus: fromStatus || null,
      toStatus: toStatus || null,
      comment: comment || null,
      measures: measures || null,
      payload: payload || {},
    },
  });
}

export function publicAlert(row, extra = {}) {
  return {
    id: row.id,
    company_id: row.companyId,
    anomaly_key: row.anomalyKey,
    generation: row.generation,
    alert_type: row.alertType,
    severity: row.severity,
    status: row.status,
    agency_id: row.agencyId,
    client_id: row.clientId,
    site_id: row.siteId,
    post_id: row.postId,
    agent_id: row.agentId,
    vacation_id: row.vacationId,
    session_id: row.sessionId,
    run_id: row.runId,
    title: row.title,
    details: row.details,
    client_visible: row.clientVisible,
    opened_at: row.openedAt,
    notified_at: row.notifiedAt,
    acknowledged_at: row.acknowledgedAt,
    resolved_at: row.resolvedAt,
    closed_at: row.closedAt,
    cancelled_at: row.cancelledAt,
    cancel_reason: row.cancelReason,
    last_detected_at: row.lastDetectedAt,
    acknowledged_not_resolved: Boolean(row.acknowledgedAt) && !row.resolvedAt,
    ...extra,
  };
}

export async function upsertAnomaly(user, anomaly) {
  const companyId = user.companyId;
  return prisma.$transaction(async (tx) => {
    const active = await tx.operationalAlert.findFirst({
      where: {
        companyId,
        anomalyKey: anomaly.anomalyKey,
        status: { notIn: [...TERMINAL] },
      },
    });
    if (active) {
      const nextType = anomaly.alertType || active.alertType;
      const updated = await tx.operationalAlert.update({
        where: { id: active.id },
        data: {
          lastDetectedAt: new Date(),
          details: { ...(active.details || {}), ...(anomaly.details || {}) },
          title: anomaly.title || active.title,
          severity: anomaly.severity || active.severity,
          alertType: nextType,
        },
      });
      if (nextType !== active.alertType) {
        await appendEvent(tx, updated, {
          actorId: user.sub,
          kind: 'transition_type',
          fromStatus: active.status,
          toStatus: active.status,
          payload: { fromType: active.alertType, toType: nextType },
        });
      }
      return { alert: updated, created: false, replayed: true };
    }

    const last = await tx.operationalAlert.findFirst({
      where: { companyId, anomalyKey: anomaly.anomalyKey },
      orderBy: { generation: 'desc' },
    });
    const generation = last ? last.generation + 1 : 1;
    try {
      const created = await tx.operationalAlert.create({
        data: {
          id: randomUUID(),
          companyId,
          anomalyKey: anomaly.anomalyKey,
          generation,
          alertType: anomaly.alertType,
          severity: anomaly.severity || 'attention',
          status: 'ouverte',
          agencyId: anomaly.agencyId || null,
          clientId: anomaly.clientId || null,
          siteId: anomaly.siteId || null,
          postId: anomaly.postId || null,
          agentId: anomaly.agentId || null,
          vacationId: anomaly.vacationId || null,
          sessionId: anomaly.sessionId || null,
          runId: anomaly.runId || null,
          title: anomaly.title,
          details: anomaly.details || {},
          clientVisible: anomaly.clientVisible === true,
        },
      });
      await appendEvent(tx, created, {
        actorId: user.sub,
        kind: generation > 1 ? 'reapparition' : 'detection',
        fromStatus: 'detectee',
        toStatus: 'ouverte',
        payload: { generation },
      });
      await audit(tx, user, 'alert_opened', created.id, { after: { anomalyKey: created.anomalyKey, generation } });
      if (anomaly.logbookCategory) {
        await recordAutomaticEvent(tx, user, {
          sourceKey: `alert:${created.anomalyKey}:g${generation}:open`,
          category: anomaly.logbookCategory,
          description: created.title,
          severity: created.severity,
          agentId: created.agentId,
          siteId: created.siteId,
          postId: created.postId,
          sessionId: created.sessionId,
          sourceType: 'OperationalAlert',
          sourceId: created.id,
        });
      }
      return { alert: created, created: true, replayed: false };
    } catch (err) {
      if (err.code === 'P2002') {
        const raced = await tx.operationalAlert.findFirst({
          where: { companyId, anomalyKey: anomaly.anomalyKey, status: { notIn: [...TERMINAL] } },
        });
        if (raced) return { alert: raced, created: false, replayed: true };
      }
      throw err;
    }
  });
}

export async function resolveIfCleared(user, anomalyKey, reason = 'Condition métier résolue.') {
  const active = await prisma.operationalAlert.findFirst({
    where: { companyId: user.companyId, anomalyKey, status: { notIn: [...TERMINAL] } },
  });
  if (!active) return null;
  return transitionAlert(user, active.id, 'resolue', { reason, automatic: true });
}

export async function transitionAlert(user, alertId, nextStatus, body = {}) {
  requireStaff(user);
  const alert = await prisma.operationalAlert.findUnique({ where: { id: alertId } });
  if (!alert || alert.companyId !== user.companyId) throw new AlertError('introuvable', 'Alerte introuvable.', 404);
  if (alert.severity === 'critique' && ['resolue', 'cloturee', 'annulee'].includes(nextStatus) && body.automatic !== true) {
    if (!['admin', 'superadmin'].includes(user.role)) {
      throw new AlertError('critique_non_habilitee', 'Une alerte critique ne peut pas être neutralisée sans habilitation.', 403);
    }
  }
  const allowed = TRANSITIONS[alert.status] || [];
  if (!allowed.includes(nextStatus)) {
    throw new AlertError('transition_interdite', `Transition ${alert.status} → ${nextStatus} interdite.`, 409);
  }
  if (nextStatus === 'annulee' && !String(body.reason || '').trim()) {
    throw new AlertError('motif_requis', 'Une annulation exige un motif.', 400);
  }
  if (nextStatus === 'cloturee' && !String(body.reason || body.comment || '').trim()) {
    throw new AlertError('motif_requis', 'Une clôture exige un motif.', 400);
  }
  return prisma.$transaction(async (tx) => {
    const data = { status: nextStatus };
    if (nextStatus === 'notifiee') data.notifiedAt = new Date();
    if (nextStatus === 'acquittee') data.acknowledgedAt = new Date();
    if (nextStatus === 'resolue') data.resolvedAt = new Date();
    if (nextStatus === 'cloturee') data.closedAt = new Date();
    if (nextStatus === 'annulee') {
      data.cancelledAt = new Date();
      data.cancelReason = String(body.reason).trim();
    }
    const updated = await tx.operationalAlert.update({ where: { id: alert.id }, data });
    if (nextStatus === 'acquittee') {
      await tx.alertAcknowledgement.create({
        data: {
          id: randomUUID(),
          companyId: alert.companyId,
          alertId: alert.id,
          actorId: user.sub,
          comment: body.comment || null,
        },
      });
    }
    await appendEvent(tx, updated, {
      actorId: user.sub,
      kind: body.automatic ? 'resolution_auto' : nextStatus,
      fromStatus: alert.status,
      toStatus: nextStatus,
      comment: body.comment || body.reason || null,
      measures: body.measures || null,
    });
    await audit(tx, user, `alert_${nextStatus}`, updated.id, { reason: body.reason, after: { status: nextStatus } });
    if (['acquittee', 'resolue'].includes(nextStatus)) {
      await recordAutomaticEvent(tx, user, {
        sourceKey: `alert:${alert.anomalyKey}:g${alert.generation}:${nextStatus}`,
        category: nextStatus === 'acquittee' ? 'alerte_prise_en_charge' : 'alerte_resolue',
        description: `${alert.title} — ${nextStatus}`,
        agentId: alert.agentId,
        siteId: alert.siteId,
        sourceType: 'OperationalAlert',
        sourceId: alert.id,
      });
    }
    return publicAlert(updated);
  });
}

export async function assignAlert(user, alertId, body = {}) {
  requireStaff(user);
  const alert = await prisma.operationalAlert.findUnique({ where: { id: alertId } });
  if (!alert || alert.companyId !== user.companyId) throw new AlertError('introuvable', 'Alerte introuvable.', 404);
  if (!body.assignee_id) throw new AlertError('destinataire_requis', 'Un responsable est requis.', 400);
  const assignee = await prisma.user.findUnique({ where: { id: String(body.assignee_id) } });
  if (!assignee || assignee.companyId !== user.companyId) throw new AlertError('destinataire_invalide', 'Responsable introuvable.', 404);
  return prisma.$transaction(async (tx) => {
    await tx.alertAssignment.updateMany({
      where: { alertId: alert.id, releasedAt: null },
      data: { releasedAt: new Date() },
    });
    const row = await tx.alertAssignment.create({
      data: {
        id: randomUUID(),
        companyId: alert.companyId,
        alertId: alert.id,
        assigneeId: assignee.id,
        assignedBy: user.sub,
      },
    });
    await appendEvent(tx, alert, {
      actorId: user.sub,
      kind: 'affectation',
      fromStatus: alert.status,
      toStatus: alert.status,
      payload: { assigneeId: assignee.id },
    });
    await audit(tx, user, 'alert_assigned', alert.id, { after: { assigneeId: assignee.id } });
    return row;
  });
}

export async function commentAlert(user, alertId, body = {}) {
  requireStaff(user);
  const alert = await prisma.operationalAlert.findUnique({ where: { id: alertId } });
  if (!alert || alert.companyId !== user.companyId) throw new AlertError('introuvable', 'Alerte introuvable.', 404);
  if (!String(body.comment || '').trim()) throw new AlertError('commentaire_requis', 'Un commentaire est requis.', 400);
  return prisma.$transaction(async (tx) => {
    const event = await appendEvent(tx, alert, {
      actorId: user.sub,
      kind: 'commentaire',
      fromStatus: alert.status,
      toStatus: alert.status,
      comment: String(body.comment).trim(),
      measures: body.measures || null,
    });
    await audit(tx, user, 'alert_commented', alert.id);
    return event;
  });
}

export async function getAlert(user, alertId) {
  requireStaff(user);
  const alert = await prisma.operationalAlert.findUnique({ where: { id: alertId } });
  if (!alert || alert.companyId !== user.companyId) throw new AlertError('introuvable', 'Alerte introuvable.', 404);
  const [events, assignments, acknowledgements, escalations] = await Promise.all([
    prisma.alertEvent.findMany({ where: { alertId }, orderBy: { createdAt: 'asc' } }),
    prisma.alertAssignment.findMany({ where: { alertId }, orderBy: { assignedAt: 'asc' } }),
    prisma.alertAcknowledgement.findMany({ where: { alertId }, orderBy: { acknowledgedAt: 'asc' } }),
    prisma.alertEscalation.findMany({ where: { alertId }, orderBy: { createdAt: 'asc' } }),
  ]);
  return publicAlert(alert, { events, assignments, acknowledgements, escalations });
}

export async function listAlerts(user, query = {}) {
  requireStaff(user);
  const where = { companyId: user.companyId };
  if (query.status) where.status = String(query.status);
  if (query.severity) where.severity = String(query.severity);
  if (query.alert_type) where.alertType = String(query.alert_type);
  if (query.site_id) where.siteId = String(query.site_id);
  if (query.post_id) where.postId = String(query.post_id);
  if (query.agent_id) where.agentId = String(query.agent_id);
  if (query.agency_id) where.agencyId = String(query.agency_id);
  if (query.client_id) where.clientId = String(query.client_id);
  if (query.from || query.to) {
    where.openedAt = {};
    if (query.from) where.openedAt.gte = new Date(query.from);
    if (query.to) where.openedAt.lte = new Date(query.to);
  }
  const rows = await prisma.operationalAlert.findMany({
    where,
    orderBy: { openedAt: 'desc' },
    take: Math.min(500, Number(query.limit) || 200),
  });
  return rows.map((row) => publicAlert(row));
}

export { ACTIVE, TERMINAL, TRANSITIONS };
