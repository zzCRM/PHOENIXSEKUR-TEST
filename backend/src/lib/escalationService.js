import { randomUUID } from 'node:crypto';
import { prisma } from './prisma.js';
import { resolveRecipient, LEVELS } from './onCallService.js';
import { enqueueNotification } from './notificationService.js';
import { upsertAnomaly } from './alertService.js';
import { resolveSupervisionPolicy } from './supervisionPolicy.js';

export async function escalateDueAlerts({ now = new Date() } = {}) {
  const alerts = await prisma.operationalAlert.findMany({
    where: { status: { in: ['ouverte', 'notifiee', 'acquittee', 'en_cours'] } },
    take: 200,
  });
  const results = [];
  for (const alert of alerts) {
    const policies = await prisma.supervisionPolicy.findMany({
      where: { companyId: alert.companyId, active: true },
    });
    const company = policies.find((row) => !row.agencyId && !row.siteId && !row.postId && (row.alertType === '*' || row.alertType === alert.alertType));
    const policy = resolveSupervisionPolicy({ company: company?.payload }).resolved;
    const age = (now.getTime() - alert.openedAt.getTime()) / 1000;
    const ackLate = !alert.acknowledgedAt && age >= (policy.ackDelaySeconds || 300);
    const escalateLate = age >= (policy.escalateDelaySeconds || 900);
    if (!ackLate && !escalateLate) continue;
    const last = await prisma.alertEscalation.findFirst({
      where: { alertId: alert.id },
      orderBy: { toLevel: 'desc' },
    });
    const nextLevel = (last?.toLevel ?? -1) + 1;
    if (nextLevel >= LEVELS.length) continue;
    const recipient = await resolveRecipient(alert.companyId, {
      siteId: alert.siteId,
      agencyId: alert.agencyId,
      level: nextLevel,
      now,
    });
    await prisma.alertEscalation.create({
      data: {
        id: randomUUID(),
        companyId: alert.companyId,
        alertId: alert.id,
        fromLevel: Math.max(0, nextLevel - 1),
        toLevel: nextLevel,
        reason: ackLate ? 'Délai d’acquittement dépassé' : 'Délai d’escalade dépassé',
        recipientId: recipient.user?.id || null,
      },
    });
    await prisma.operationalAlert.update({
      where: { id: alert.id },
      data: { status: 'escaladee' },
    });
    await prisma.alertEvent.create({
      data: {
        id: randomUUID(),
        companyId: alert.companyId,
        alertId: alert.id,
        kind: 'escalade',
        fromStatus: alert.status,
        toStatus: 'escaladee',
        payload: { level: nextLevel, missing: recipient.missing },
      },
    });
    if (recipient.missing) {
      await upsertAnomaly(
        { sub: 'worker-supervision', email: 'worker@lot6.test', role: 'admin', companyId: alert.companyId },
        {
          anomalyKey: `no-recipient:${alert.id}:${nextLevel}`,
          alertType: 'absence_destinataire',
          severity: 'critique',
          title: 'Absence de destinataire d’escalade',
          siteId: alert.siteId,
          details: { alertId: alert.id, level: nextLevel },
        },
      );
    } else {
      await enqueueNotification({
        companyId: alert.companyId,
        alertId: alert.id,
        channel: 'interne',
        recipient: `user:${recipient.user.id}`,
        payload: { alertId: alert.id, escalation: nextLevel },
        idempotencyKey: `escalate:${alert.id}:${nextLevel}`,
      });
    }
    results.push({ alertId: alert.id, level: nextLevel, missing: recipient.missing });
  }
  return results;
}

export async function escalateAlertManually(user, alertId, body = {}) {
  const alert = await prisma.operationalAlert.findUnique({ where: { id: alertId } });
  if (!alert || alert.companyId !== user.companyId) {
    const error = new Error('Alerte introuvable.');
    error.status = 404;
    throw error;
  }
  const last = await prisma.alertEscalation.findFirst({ where: { alertId }, orderBy: { toLevel: 'desc' } });
  const nextLevel = (last?.toLevel ?? -1) + 1;
  const recipient = await resolveRecipient(alert.companyId, { siteId: alert.siteId, level: nextLevel });
  const row = await prisma.alertEscalation.create({
    data: {
      id: randomUUID(),
      companyId: alert.companyId,
      alertId,
      fromLevel: Math.max(0, nextLevel - 1),
      toLevel: nextLevel,
      reason: body.reason || 'Escalade manuelle',
      recipientId: recipient.user?.id || null,
    },
  });
  await prisma.operationalAlert.update({ where: { id: alertId }, data: { status: 'escaladee' } });
  return { escalation: row, missing_recipient: recipient.missing };
}
