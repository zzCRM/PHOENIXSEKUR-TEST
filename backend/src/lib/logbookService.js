import { randomUUID } from 'node:crypto';
import { prisma } from './prisma.js';
import { writeAuditEvent } from './auditEvent.js';
import { resolveLinkedAgent } from './clockingService.js';

export class LogbookError extends Error {
  constructor(code, message, status = 400) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

const STAFF = new Set(['admin', 'supervisor', 'superadmin']);

function isAgent(user) {
  return user.role === 'agent' || user.role === 'user' || user.role === 'collaborateur';
}

async function audit(tx, user, action, targetId, extra = {}) {
  if (process.env.PHOENIX_TEST_FAIL_AUDIT === '1') {
    throw new LogbookError('audit_echec', 'Échec d’audit.', 500);
  }
  await writeAuditEvent(tx, {
    companyId: user.companyId,
    actorId: user.sub,
    actorEmail: user.email,
    action,
    targetType: extra.targetType || 'MainCouranteEvent',
    targetId,
    reason: extra.reason || null,
    after: extra.after || null,
  });
}

function publicEvent(row, corrections = []) {
  return {
    id: row.id,
    company_id: row.companyId,
    agency_id: row.agencyId,
    client_id: row.clientId,
    site_id: row.siteId,
    post_id: row.postId,
    agent_id: row.agentId,
    author_user_id: row.authorUserId,
    session_id: row.sessionId,
    category: row.category,
    severity: row.severity,
    description: row.description,
    content: row.description,
    occurred_at: row.occurredAt,
    declared_at: row.declaredAt,
    server_at: row.serverAt,
    origin: row.origin,
    attachments: row.attachments,
    client_visible: row.clientVisible,
    source_type: row.sourceType,
    source_id: row.sourceId,
    archived_at: row.archivedAt,
    corrections,
  };
}

async function project(tx, event) {
  await tx.mainCourante.upsert({
    where: { id: event.id },
    create: {
      id: event.id,
      companyId: event.companyId,
      data: {
        company_id: event.companyId,
        site_id: event.siteId,
        agent_id: event.agentId,
        author_user_id: event.authorUserId,
        category: event.category,
        event_type: event.category,
        severity: event.severity,
        content: event.description,
        origin: event.origin,
        client_visible: event.clientVisible,
        session_id: event.sessionId,
        source_key: event.sourceKey,
        date: event.occurredAt.toISOString().slice(0, 10),
      },
    },
    update: {},
  });
}

export async function recordAutomaticEvent(tx, user, payload) {
  const sourceKey = payload.sourceKey;
  if (!sourceKey) throw new LogbookError('source_requise', 'Un événement automatique exige une clé source.', 400);
  const existing = await tx.mainCouranteEvent.findUnique({
    where: { companyId_sourceKey: { companyId: user.companyId, sourceKey } },
  });
  if (existing) return existing;
  const now = new Date();
  const event = await tx.mainCouranteEvent.create({
    data: {
      id: randomUUID(),
      companyId: user.companyId,
      agencyId: payload.agencyId || null,
      clientId: payload.clientId || null,
      siteId: payload.siteId || null,
      postId: payload.postId || null,
      agentId: payload.agentId || null,
      authorUserId: user.sub,
      sessionId: payload.sessionId || null,
      category: payload.category,
      severity: payload.severity || 'info',
      description: payload.description,
      occurredAt: payload.occurredAt ? new Date(payload.occurredAt) : now,
      declaredAt: now,
      origin: 'automatique',
      attachments: payload.attachments || [],
      clientVisible: payload.clientVisible === true,
      sourceType: payload.sourceType || null,
      sourceId: payload.sourceId || null,
      sourceKey,
    },
  });
  await project(tx, event);
  await audit(tx, user, 'logbook_auto', event.id, { after: { category: event.category, sourceKey } });
  return event;
}

export async function createManualEvent(user, body = {}) {
  if (!String(body.description || body.content || '').trim()) {
    throw new LogbookError('description_requise', 'Une description est requise.', 400);
  }
  const agent = isAgent(user) ? await resolveLinkedAgent(user) : null;
  if (isAgent(user) && body.agent_id && body.agent_id !== agent.id) {
    throw new LogbookError('auteur_distinct', 'L’agent concerné ne peut pas être usurpé.', 403);
  }
  if (body.site_id) {
    const site = await prisma.site.findUnique({ where: { id: String(body.site_id) } });
    if (!site || site.companyId !== user.companyId) {
      throw new LogbookError('site_autre_societe', 'Site introuvable dans cette société.', 403);
    }
  }
  const sourceKey = body.client_event_id ? `manual:${body.client_event_id}` : `manual:${randomUUID()}`;
  return prisma.$transaction(async (tx) => {
    const existing = await tx.mainCouranteEvent.findUnique({
      where: { companyId_sourceKey: { companyId: user.companyId, sourceKey } },
    });
    if (existing) return { ...publicEvent(existing), replayed: true };
    const now = new Date();
    const event = await tx.mainCouranteEvent.create({
      data: {
        id: randomUUID(),
        companyId: user.companyId,
        agencyId: body.agency_id || null,
        clientId: body.client_id || null,
        siteId: body.site_id || null,
        postId: body.post_id || null,
        agentId: body.agent_id || agent?.id || null,
        authorUserId: user.sub,
        sessionId: body.session_id || null,
        category: body.category || 'manuel',
        severity: body.severity || 'info',
        description: String(body.description || body.content).trim(),
        occurredAt: body.occurred_at ? new Date(body.occurred_at) : now,
        declaredAt: body.declared_at ? new Date(body.declared_at) : now,
        origin: 'manuel',
        attachments: body.attachments || [],
        clientVisible: body.client_visible === true,
        sourceType: 'manual',
        sourceId: null,
        sourceKey,
      },
    });
    await project(tx, event);
    await audit(tx, user, 'logbook_manual', event.id, { after: { category: event.category } });
    return publicEvent(event);
  }).catch(async (err) => {
    if (err?.code === 'P2002' && body.client_event_id) {
      const existing = await prisma.mainCouranteEvent.findUnique({
        where: { companyId_sourceKey: { companyId: user.companyId, sourceKey } },
      });
      if (existing) return { ...publicEvent(existing), replayed: true };
    }
    throw err;
  });
}

export async function correctEvent(user, eventId, body = {}) {
  if (!STAFF.has(user.role)) throw new LogbookError('correction_interdite', 'La correction est réservée aux responsables autorisés.', 403);
  if (!String(body.reason || body.motif || '').trim()) throw new LogbookError('motif_requis', 'Une correction exige un motif.', 400);
  return prisma.$transaction(async (tx) => {
    const event = await tx.mainCouranteEvent.findUnique({ where: { id: eventId } });
    if (!event || event.companyId !== user.companyId) {
      const historical = await tx.mainCourante.findUnique({ where: { id: eventId } });
      if (!historical || historical.companyId !== user.companyId) throw new LogbookError('introuvable', 'Événement introuvable.', 404);
      const correction = await tx.mainCourante.create({
        data: {
          id: randomUUID(),
          companyId: user.companyId,
          data: {
            company_id: user.companyId,
            correction_of: historical.id,
            motif: String(body.reason || body.motif).trim(),
            content: body.description || `Correction de ${historical.id}`,
            event_type: 'correction',
            category: 'correction',
          },
        },
      });
      await audit(tx, user, 'logbook_correction', historical.id, { reason: body.reason || body.motif });
      return { original: historical, correction, historical: true };
    }
    const correction = await tx.mainCouranteCorrection.create({
      data: {
        id: randomUUID(),
        companyId: user.companyId,
        eventId: event.id,
        authorUserId: user.sub,
        reason: String(body.reason || body.motif).trim(),
        corrected: body.corrected || { description: body.description || event.description },
      },
    });
    await tx.mainCourante.create({
      data: {
        id: correction.id,
        companyId: user.companyId,
        data: {
          company_id: user.companyId,
          correction_of: event.id,
          motif: correction.reason,
          content: `Correction de ${event.id}`,
          event_type: 'correction',
          category: 'correction',
        },
      },
    });
    await audit(tx, user, 'logbook_correction', event.id, { reason: correction.reason, after: correction.corrected });
    return { original: publicEvent(event), correction };
  });
}

export async function listEvents(user, query = {}) {
  const where = { companyId: user.companyId };
  if (query.site_id) where.siteId = String(query.site_id);
  if (query.post_id) where.postId = String(query.post_id);
  if (query.agent_id) where.agentId = String(query.agent_id);
  if (query.category) where.category = String(query.category);
  if (query.severity) where.severity = String(query.severity);
  if (query.from || query.to) {
    where.serverAt = {};
    if (query.from) where.serverAt.gte = new Date(String(query.from));
    if (query.to) where.serverAt.lte = new Date(String(query.to));
  }
  if (user.role === 'client') where.clientVisible = true;
  if (isAgent(user)) {
    const agent = await resolveLinkedAgent(user);
    where.OR = [{ agentId: agent.id }, { authorUserId: user.sub }];
  }
  const rows = await prisma.mainCouranteEvent.findMany({
    where,
    include: { corrections: true },
    orderBy: { serverAt: 'desc' },
    take: 500,
  });
  return rows.map((row) => publicEvent(row, row.corrections));
}

export async function archiveEvent(user, eventId, body = {}) {
  if (!STAFF.has(user.role)) throw new LogbookError('archivage_interdit', 'Archivage réservé aux responsables.', 403);
  if (!String(body.reason || '').trim()) throw new LogbookError('motif_requis', 'Un motif d’archivage est requis.', 400);
  return prisma.$transaction(async (tx) => {
    const event = await tx.mainCouranteEvent.findUnique({ where: { id: eventId } });
    if (!event || event.companyId !== user.companyId) throw new LogbookError('introuvable', 'Événement introuvable.', 404);
    const updated = await tx.mainCouranteEvent.update({
      where: { id: event.id },
      data: { archivedAt: new Date() },
    });
    await audit(tx, user, 'logbook_archive', event.id, { reason: body.reason });
    return publicEvent(updated);
  });
}

export async function listCategories(user, query = {}) {
  return prisma.eventCategory.findMany({
    where: {
      companyId: user.companyId,
      active: true,
      ...(query.site_id ? { OR: [{ siteId: null }, { siteId: String(query.site_id) }] } : {}),
    },
    orderBy: { label: 'asc' },
  });
}

export const FUTURE_EVENT_CONTRACTS = [
  { category: 'retard', operational: false },
  { category: 'absence', operational: false },
  { category: 'poste_non_couvert', operational: false },
  { category: 'perte_connexion', operational: false },
  { category: 'batterie_faible', operational: false },
  { category: 'pti', operational: false },
  { category: 'sos', operational: false },
  { category: 'passation_service', operational: false },
];

export async function createCategory(user, body = {}) {
  if (!STAFF.has(user.role)) throw new LogbookError('categorie_interdite', 'Catégorie réservée aux responsables.', 403);
  if (!body.code || !body.label) throw new LogbookError('categorie_invalide', 'Code et libellé requis.', 400);
  return prisma.eventCategory.create({
    data: {
      id: randomUUID(),
      companyId: user.companyId,
      siteId: body.site_id || null,
      code: String(body.code),
      label: String(body.label),
      severity: body.severity || 'info',
    },
  });
}
