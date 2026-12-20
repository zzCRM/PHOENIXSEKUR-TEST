import { randomUUID } from 'node:crypto';
import { prisma } from './prisma.js';
import { writeAuditEvent } from './auditEvent.js';

export class OnCallError extends Error {
  constructor(code, message, status = 400) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

const STAFF = new Set(['admin', 'supervisor', 'superadmin']);
const LEVELS = [
  'responsable_site',
  'superviseur',
  'responsable_exploitation',
  'responsable_agence',
  'astreinte',
  'secours',
];

function requireStaff(user) {
  if (!STAFF.has(user.role)) throw new OnCallError('acces_refuse', 'Action réservée à un responsable.', 403);
}

export async function upsertOnCall(user, body = {}) {
  requireStaff(user);
  if (!body.user_id || !body.role || !body.starts_at || !body.ends_at) {
    throw new OnCallError('astreinte_incomplete', 'Rôle, destinataire et horaires requis.', 400);
  }
  if (!LEVELS.includes(body.role)) throw new OnCallError('role_invalide', 'Rôle d’astreinte inconnu.', 400);
  const target = await prisma.user.findUnique({ where: { id: String(body.user_id) } });
  if (!target || target.companyId !== user.companyId) throw new OnCallError('destinataire_invalide', 'Destinataire introuvable.', 404);
  const row = await prisma.onCallSchedule.create({
    data: {
      id: randomUUID(),
      companyId: user.companyId,
      agencyId: body.agency_id || null,
      siteId: body.site_id || null,
      role: body.role,
      userId: target.id,
      backupUserId: body.backup_user_id || null,
      startsAt: new Date(body.starts_at),
      endsAt: new Date(body.ends_at),
      available: body.available !== false,
    },
  });
  await prisma.$transaction(async (tx) => {
    await writeAuditEvent(tx, {
      companyId: user.companyId,
      actorId: user.sub,
      actorEmail: user.email,
      action: 'on_call_created',
      targetType: 'OnCallSchedule',
      targetId: row.id,
      after: { role: row.role, userId: row.userId },
    });
  });
  return row;
}

export async function listOnCall(user, query = {}) {
  requireStaff(user);
  return prisma.onCallSchedule.findMany({
    where: {
      companyId: user.companyId,
      ...(query.site_id ? { siteId: String(query.site_id) } : {}),
    },
    orderBy: { startsAt: 'asc' },
    take: 200,
  });
}

export async function resolveRecipient(companyId, { siteId, agencyId, level = 0, now = new Date() } = {}) {
  const role = LEVELS[Math.min(level, LEVELS.length - 1)];
  const rows = await prisma.onCallSchedule.findMany({
    where: {
      companyId,
      role,
      available: true,
      startsAt: { lte: now },
      endsAt: { gt: now },
      ...(siteId ? { OR: [{ siteId }, { siteId: null }] } : {}),
    },
    orderBy: { startsAt: 'desc' },
  });
  const match = rows.find((row) => !siteId || !row.siteId || row.siteId === siteId)
    || rows.find((row) => !agencyId || !row.agencyId || row.agencyId === agencyId);
  if (match) {
    const user = await prisma.user.findUnique({ where: { id: match.userId } });
    if (user?.isActive) return { user, schedule: match, role, missing: false };
    if (match.backupUserId) {
      const backup = await prisma.user.findUnique({ where: { id: match.backupUserId } });
      if (backup?.isActive) return { user: backup, schedule: match, role, missing: false, backup: true };
    }
  }
  return { user: null, schedule: match || null, role, missing: true };
}

export { LEVELS };
