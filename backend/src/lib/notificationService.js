import { randomUUID } from 'node:crypto';
import { prisma } from './prisma.js';

const TEST_RECIPIENT = /@(lot7\.test|lot6\.test|example\.test|phoenix\.test)$/i;
const BLOCKED_CHANNELS_WITHOUT_CERTS = new Set(['apns', 'fcm']);

export class NotificationError extends Error {
  constructor(code, message, status = 400) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

function isFictionalRecipient(recipient) {
  const value = String(recipient || '');
  return TEST_RECIPIENT.test(value) || value.startsWith('interne:') || value.startsWith('user:');
}

export async function enqueueNotification({
  companyId,
  alertId,
  channel,
  recipient,
  payload = {},
  idempotencyKey,
}) {
  if (!companyId || !channel || !recipient || !idempotencyKey) {
    throw new NotificationError('notification_invalide', 'Notification incomplète.', 400);
  }
  if (channel === 'sms') {
    return prisma.notificationDelivery.upsert({
      where: { companyId_idempotencyKey: { companyId, idempotencyKey } },
      create: {
        id: randomUUID(),
        companyId,
        alertId: alertId || null,
        idempotencyKey,
        channel,
        recipient,
        status: 'echec',
        lastError: 'SMS préparé seulement. Aucun crédit acheté, aucun envoi.',
        payload,
      },
      update: {},
    });
  }
  if (!isFictionalRecipient(recipient) && channel !== 'interne') {
    throw new NotificationError('destinataire_reel_interdit', 'Aucun envoi vers un destinataire réel dans ce lot.', 403);
  }
  const existing = await prisma.notificationDelivery.findUnique({
    where: { companyId_idempotencyKey: { companyId, idempotencyKey } },
  });
  if (existing) return existing;
  return prisma.notificationDelivery.create({
    data: {
      id: randomUUID(),
      companyId,
      alertId: alertId || null,
      idempotencyKey,
      channel,
      recipient,
      payload,
      status: 'en_attente',
    },
  });
}

async function attemptDelivery(row) {
  if (row.channel === 'interne') {
    return { status: 'livree', accepted: true, delivered: true };
  }
  if (BLOCKED_CHANNELS_WITHOUT_CERTS.has(row.channel)) {
    const hasCerts = Boolean(process.env.APNS_TEST_CERT || process.env.FCM_TEST_CERT);
    if (!hasCerts) {
      return {
        status: 'echec',
        error: 'Certificats de test APNs/FCM indisponibles. Livraison bloquée.',
        definitive: true,
      };
    }
  }
  if (row.channel === 'email') {
    if (!process.env.SMTP_HOST) {
      return { status: 'echec', error: 'SMTP de test absent.', retry: true };
    }
    return { status: 'acceptee_fournisseur', accepted: true, delivered: false };
  }
  if (row.channel === 'sms') {
    return { status: 'echec', error: 'SMS non activé.', definitive: true };
  }
  return { status: 'echec', error: `Canal inconnu ${row.channel}`, definitive: true };
}

export async function processNotificationQueue({ limit = 50, now = new Date() } = {}) {
  const due = await prisma.notificationDelivery.findMany({
    where: {
      status: { in: ['en_attente', 'echec'] },
      nextAttemptAt: { lte: now },
      attempts: { lt: 8 },
    },
    orderBy: { nextAttemptAt: 'asc' },
    take: limit,
  });
  const results = [];
  for (const row of due) {
    if (row.status === 'echec' && /Certificats de test|SMS/.test(row.lastError || '')) {
      results.push({ id: row.id, status: row.status, skipped: true });
      continue;
    }
    const attempts = row.attempts + 1;
    await prisma.notificationDelivery.update({
      where: { id: row.id },
      data: { status: 'tentative', attempts },
    });
    try {
      if (process.env.PHOENIX_TEST_FAIL_NOTIFY === '1') {
        throw new Error('Échec de notification simulé.');
      }
      const outcome = await attemptDelivery(row);
      const data = {
        attempts,
        lastError: outcome.error || null,
      };
      if (outcome.status === 'livree') {
        data.status = 'livree';
        data.acceptedAt = new Date();
        data.deliveredAt = new Date();
      } else if (outcome.status === 'acceptee_fournisseur') {
        data.status = 'acceptee_fournisseur';
        data.acceptedAt = new Date();
      } else {
        data.status = 'echec';
        data.nextAttemptAt = outcome.definitive
          ? new Date(now.getTime() + 365 * 24 * 3600 * 1000)
          : new Date(now.getTime() + Math.min(60_000, 1000 * (2 ** attempts)));
      }
      const updated = await prisma.notificationDelivery.update({ where: { id: row.id }, data });
      results.push({ id: updated.id, status: updated.status });
    } catch (err) {
      const updated = await prisma.notificationDelivery.update({
        where: { id: row.id },
        data: {
          status: 'echec',
          attempts,
          lastError: err.message,
          nextAttemptAt: new Date(now.getTime() + Math.min(60_000, 1000 * (2 ** attempts))),
        },
      });
      results.push({ id: updated.id, status: updated.status, error: err.message });
    }
  }
  return results;
}

export async function markConsulted(user, deliveryId) {
  const row = await prisma.notificationDelivery.findUnique({ where: { id: deliveryId } });
  if (!row || row.companyId !== user.companyId) throw new NotificationError('introuvable', 'Notification introuvable.', 404);
  if (row.status !== 'livree' && row.status !== 'acceptee_fournisseur') {
    throw new NotificationError('non_livree', 'La consultation n’est enregistrée que si une livraison ou une acceptation est déjà connue.', 409);
  }
  return prisma.notificationDelivery.update({
    where: { id: row.id },
    data: { status: 'consultee', consultedAt: new Date() },
  });
}
