import { randomUUID } from 'node:crypto';

const SECRET_KEYS = /pass(word)?|token|jwt|secret|iban|bic|numero_securite_sociale/i;

export function sanitizeAuditValue(value) {
  if (value == null) return value;
  if (Array.isArray(value)) return value.map(sanitizeAuditValue);
  if (typeof value !== 'object') return value;
  const out = {};
  for (const [key, item] of Object.entries(value)) {
    if (SECRET_KEYS.test(key)) continue;
    out[key] = sanitizeAuditValue(item);
  }
  return out;
}

export async function writeAuditEvent(tx, {
  companyId,
  actorId,
  actorEmail,
  action,
  targetType,
  targetId,
  reason,
  before,
  after,
}) {
  return tx.auditEvent.create({
    data: {
      id: randomUUID(),
      companyId,
      actorId: actorId || null,
      actorEmail: actorEmail || null,
      action,
      targetType,
      targetId: targetId || null,
      reason: reason || null,
      before: before == null ? undefined : sanitizeAuditValue(before),
      after: after == null ? undefined : sanitizeAuditValue(after),
    },
  });
}
