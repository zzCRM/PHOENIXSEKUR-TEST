import { Router } from 'express';
import {
  ENTITY_MODELS,
  getEntityDelegate,
  toApiRecord,
  splitIncomingRecord,
  matchesFilter,
  generateId,
  sortRecords,
  prisma,
} from '../lib/prisma.js';
import { requireAuth } from '../middleware/auth.js';
import { isSuperAdmin } from '../lib/superadmin.js';
import { PLATFORM_COMPANY_ID, isPlatformCompanyId } from '../lib/tenant.js';
import { buildScope, canRead, canWrite, findAgentFiche, presentRecord } from '../lib/access.js';
import { ROLES_KIND } from '../../../shared/rolePermissions.js';
import { IntegrityError } from '../../../shared/pointeaux.js';
import { beforeWrite, findDuplicateByClientEventId } from '../lib/integrity.js';
import { writeAuditEvent } from '../lib/auditEvent.js';
import { randomUUID } from 'node:crypto';
import { LogbookError, correctEvent, createManualEvent } from '../lib/logbookService.js';

const router = Router();

router.use(requireAuth);

function tenantCompanyId(req, requested) {
  if (isSuperAdmin(req.user)) {
    return requested || null;
  }
  return req.user.companyId || null;
}

function assertCanAccessRow(req, row) {
  if (!row) return false;
  if (isSuperAdmin(req.user)) return true;
  return row.companyId && row.companyId === req.user.companyId;
}

async function scopeFor(req) {
  if (!req.user || isSuperAdmin(req.user) || req.user.role === 'admin') {
    return { ficheAgent: null, ficheClient: null, siteIds: new Set(), roles: [] };
  }
  const companyId = req.user.companyId;
  const [agents, clients, sites, settings] = await Promise.all([
    getEntityDelegate('Agent').findMany({ where: { companyId } }),
    getEntityDelegate('Client').findMany({ where: { companyId } }),
    getEntityDelegate('Site').findMany({ where: { companyId } }),
    getEntityDelegate('CompanySettings').findMany({ where: { companyId } }),
  ]);
  const agentRecords = agents.map(toApiRecord);
  const scope = buildScope(req.user, {
    agents: agentRecords,
    clients: clients.map(toApiRecord),
    sites: sites.map(toApiRecord),
  });
  if (!scope.ficheAgent) scope.ficheAgent = findAgentFiche(req.user, agentRecords);
  const rolesRow = settings.map(toApiRecord).find((row) => row.kind === ROLES_KIND || String(row.id || '').startsWith('roles-acces-'));
  scope.roles = Array.isArray(rolesRow?.roles) ? rolesRow.roles : [];
  return scope;
}

function sendError(res, err, label) {
  if (err instanceof IntegrityError) {
    return res.status(err.status).json({ error: err.message, code: err.code, details: err.details });
  }
  if (err?.code === 'P2002') {
    return res.status(409).json({ error: 'Cet enregistrement existe déjà (valeur unique déjà utilisée).', code: 'unique' });
  }
  console.error(label, err);
  return res.status(500).json({ error: err.message });
}

async function recordAudit(tx, req, action, entity, entityId, companyId, extra = {}) {
  await tx.auditLog.create({
    data: {
      companyId: companyId || req.user?.companyId || 'unknown',
      userId: req.user?.sub || null,
      email: req.user?.email || null,
      action,
      entity,
      entityId: entityId || null,
    },
  });
  await writeAuditEvent(tx, {
    companyId: companyId || req.user?.companyId || 'unknown',
    actorId: req.user?.sub || null,
    actorEmail: req.user?.email || null,
    action,
    targetType: entity,
    targetId: entityId || null,
    reason: extra.reason || null,
    before: extra.before,
    after: extra.after,
  });
}

async function logSuperadminAccess(req, action, entity, entityId, companyId) {
  if (!isSuperAdmin(req.user)) return;
  await prisma.$transaction(async (tx) => {
    await recordAudit(tx, req, action, entity, entityId, companyId || req.user.companyId, {
      reason: 'acces_support_superadmin',
    });
  });
}

function auditActionFor(entityName, record, fallback) {
  if (entityName === 'CompanySettings' && (record?.kind === 'roles_acces' || String(record?.id || '').startsWith('roles-acces-'))) {
    return 'permission_change';
  }
  return fallback;
}

router.get('/:entityName', async (req, res) => {
  try {
    const { entityName } = req.params;
    if (!ENTITY_MODELS[entityName]) {
      return res.status(404).json({ error: `Unknown entity: ${entityName}` });
    }

    const delegate = getEntityDelegate(entityName);
    const { q, sort, limit, skip } = req.query;
    const query = q ? JSON.parse(q) : {};

    const requestedCompany = query.company_id || null;
    const companyId = tenantCompanyId(req, requestedCompany);

    if (!isSuperAdmin(req.user) && !companyId) {
      return res.status(403).json({ error: 'Société requise' });
    }

    // Un admin société ne peut pas spoof company_id
    if (!isSuperAdmin(req.user) && requestedCompany && requestedCompany !== req.user.companyId) {
      return res.status(403).json({ error: 'Accès refusé' });
    }

    const where = {};
    if (companyId) {
      where.companyId = companyId;
    } else if (isSuperAdmin(req.user)) {
      // Super Admin sans filtre : exclure la société plateforme technique
      where.companyId = { not: PLATFORM_COMPANY_ID };
    }

    const rows = await delegate.findMany({
      where: Object.keys(where).length ? where : undefined,
      orderBy: { createdAt: 'desc' },
    });

    let records = rows.map(toApiRecord);

    const extraFilters = { ...query };
    delete extraFilters.company_id;
    if (Object.keys(extraFilters).length > 0) {
      records = records.filter((r) => matchesFilter(r, extraFilters));
    }

    records = sortRecords(records, sort || '-created_date');
    const scope = await scopeFor(req);
    records = records
      .filter((record) => canRead(req.user, entityName, record, scope))
      .map((record) => presentRecord(req.user, entityName, record));
    if (isSuperAdmin(req.user) && (entityName === 'Geolocation' || entityName === 'FicheDePaie' || entityName === 'Agent')) {
      await logSuperadminAccess(req, 'sensitive_read', entityName, null, companyId);
    }

    const skipN = skip ? parseInt(skip, 10) : 0;
    const takeN = limit ? parseInt(limit, 10) : undefined;
    if (skipN > 0) records = records.slice(skipN);
    if (takeN && !isNaN(takeN)) records = records.slice(0, takeN);

    res.json(records);
  } catch (err) {
    console.error('Entity list error:', err);
    res.status(500).json({ error: err.message });
  }
});

router.get('/:entityName/:id', async (req, res) => {
  try {
    const { entityName, id } = req.params;
    const delegate = getEntityDelegate(entityName);
    const row = await delegate.findUnique({ where: { id } });
    const record = row ? toApiRecord(row) : null;
    const scope = await scopeFor(req);
    if (!row || !assertCanAccessRow(req, row) || !canRead(req.user, entityName, record, scope)) {
      return res.status(404).json({ error: 'Not found' });
    }
    if (isSuperAdmin(req.user) && (entityName === 'Geolocation' || entityName === 'FicheDePaie' || entityName === 'Agent')) {
      await logSuperadminAccess(req, 'sensitive_read', entityName, id, row.companyId);
    }
    res.json(presentRecord(req.user, entityName, record));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

const inflightCreates = new Map();

async function serializeByEventId(key, task) {
  if (!key) return task();
  const previous = inflightCreates.get(key) || Promise.resolve();
  const current = previous.catch(() => {}).then(task);
  inflightCreates.set(key, current);
  try {
    return await current;
  } finally {
    if (inflightCreates.get(key) === current) inflightCreates.delete(key);
  }
}

router.post('/:entityName', async (req, res) => {
  try {
    const { entityName } = req.params;
    if (entityName === 'PriseDeService') {
      return res.status(403).json({ error: 'La prise de service passe uniquement par le moteur de pointage.' });
    }
    if (entityName === 'RondeExecution') {
      return res.status(403).json({ error: 'Une ronde passe uniquement par le moteur de rondes.' });
    }
    if (entityName === 'Alerte' && (req.body?.pti === true || req.body?.type === 'sos')) {
      return res.status(403).json({ error: 'Une alerte PTI passe uniquement par le moteur PTI.' });
    }
    if (entityName === 'PretMateriel' && req.body?.ops_inventory === true) {
      return res.status(403).json({ error: 'L’inventaire opérationnel passe uniquement par le moteur d’exploitation.' });
    }
    if (entityName === 'BonIntervention' && req.body?.field_ops === true) {
      return res.status(403).json({ error: 'Une intervention terrain passe uniquement par le moteur d’exploitation.' });
    }
    if (['Contrat', 'Conge', 'FicheDePaie', 'PostePlanning'].includes(entityName) && req.body?.hr_engine === true) {
      return res.status(403).json({ error: 'Le planning et la RH passent uniquement par le moteur planning RH.' });
    }
    if (entityName === 'MainCourante') {
      try {
        if (req.body?.correction_of) {
          const result = await correctEvent(req.user, String(req.body.correction_of), {
            reason: req.body.motif || req.body.reason,
            description: req.body.content || req.body.description,
            corrected: { description: req.body.content || req.body.description },
          });
          return res.status(201).json({
            id: result.correction.id,
            correction_of: result.original.id,
            motif: result.correction.reason || req.body.motif,
            content: req.body.content || `Correction de ${result.original.id}`,
            event_type: 'correction',
            category: 'correction',
          });
        }
        const created = await createManualEvent(req.user, req.body || {});
        return res.status(created.replayed ? 200 : 201).json(created);
      } catch (err) {
        if (err instanceof LogbookError) return res.status(err.status).json({ error: err.message, code: err.code });
        throw err;
      }
    }
    const delegate = getEntityDelegate(entityName);
    const parsed = splitIncomingRecord(req.body);
    const id = parsed.id || generateId();

    const requested = parsed.companyId || parsed.data?.company_id || null;
    let companyId = tenantCompanyId(req, requested);
    if (!isSuperAdmin(req.user)) {
      companyId = req.user.companyId;
    }
    if (!companyId || isPlatformCompanyId(companyId)) {
      return res.status(400).json({ error: 'Société requise' });
    }

    const scope = await scopeFor(req);
    if (entityName === 'MainCourante' && parsed.data?.correction_of) {
      const original = await delegate.findUnique({ where: { id: String(parsed.data.correction_of) } });
      if (!original || original.companyId !== companyId) {
        return res.status(404).json({ error: 'Événement original introuvable' });
      }
      const originalRecord = toApiRecord(original);
      parsed.data.site_id = parsed.data.site_id || originalRecord.site_id;
      parsed.data.agent_id = parsed.data.agent_id || originalRecord.agent_id;
      if (req.user.role === 'agent' || req.user.role === 'user' || req.user.role === 'collaborateur') {
        const ownIds = new Set([req.user.sub, scope.ficheAgent?.id].filter(Boolean));
        if (!ownIds.has(originalRecord.agent_id) && original.createdById !== req.user.sub) {
          return res.status(403).json({ error: 'Un agent ne corrige pas l’événement d’un collègue' });
        }
      }
    }
    const preview = { ...parsed.data, id, company_id: companyId };
    if (!canWrite(req.user, entityName, preview, 'create', scope)) {
      return res.status(403).json({ error: 'Accès refusé' });
    }

    const eventId = parsed.data?.client_event_id;
    const lockKey = eventId ? `${entityName}:${companyId}:${eventId}` : null;
    const outcome = await serializeByEventId(lockKey, async () => {
      const duplicate = await findDuplicateByClientEventId(entityName, companyId, parsed.data);
      if (duplicate) return { status: 200, row: duplicate };

      const guard = await beforeWrite({
        entityName,
        operation: 'create',
        companyId,
        id,
        incoming: parsed.data,
        previous: null,
      });

      const created = await prisma.$transaction(async (tx) => {
        const row = await tx[ENTITY_MODELS[entityName]].create({
          data: {
            id,
            companyId,
            ...(guard.columns || {}),
            data: { ...(guard.data || parsed.data), company_id: companyId },
            createdById: parsed.createdById || req.user?.sub,
            createdBy: parsed.createdBy,
            isSample: parsed.isSample,
          },
        });
        if (entityName === 'MainCourante' && parsed.data?.correction_of) {
          await tx.serviceCorrection.create({
            data: {
              id: randomUUID(),
              companyId,
              targetType: 'MainCourante',
              targetId: String(parsed.data.correction_of),
              authorId: req.user?.sub || 'unknown',
              reason: String(parsed.data.motif || parsed.data.reason),
            },
          });
        }
        await recordAudit(tx, req, parsed.data?.correction_of ? 'correction' : auditActionFor(entityName, toApiRecord(row), 'create'), entityName, row.id, companyId, {
          reason: parsed.data?.motif || parsed.data?.reason || null,
          after: toApiRecord(row),
        });
        return row;
      });
      return { status: 201, row: created };
    });
    res.status(outcome.status).json(toApiRecord(outcome.row));
  } catch (err) {
    sendError(res, err, 'Entity create error:');
  }
});

router.put('/:entityName/:id', async (req, res) => {
  try {
    const { entityName, id } = req.params;
    if (entityName === 'MainCourante') {
      return res.status(403).json({ error: 'Un événement de main courante ne se modifie pas. Ajoutez une correction.' });
    }
    if (entityName === 'PriseDeService') {
      return res.status(403).json({ error: 'Un service ne se modifie pas par l’API générique. Utilisez le moteur de pointage.' });
    }
    if (entityName === 'RondeExecution') {
      return res.status(403).json({ error: 'Une ronde ne se modifie pas par l’API générique. Utilisez le moteur de rondes.' });
    }
    if (entityName === 'Alerte') {
      const current = await getEntityDelegate('Alerte').findUnique({ where: { id } });
      if (current?.data?.pti === true || req.body?.pti === true) {
        return res.status(403).json({ error: 'Une alerte PTI ne se modifie pas par l’API générique. Utilisez le moteur PTI.' });
      }
    }
    const delegate = getEntityDelegate(entityName);
    const parsed = splitIncomingRecord({ ...req.body, id });

    const existing = await delegate.findUnique({ where: { id } });
    const scope = await scopeFor(req);
    if (!existing || !assertCanAccessRow(req, existing) || !canRead(req.user, entityName, toApiRecord(existing), scope)) {
      return res.status(404).json({ error: 'Not found' });
    }

    const mergedData = {
      ...(typeof existing.data === 'object' ? existing.data : {}),
      ...parsed.data,
    };

    // Empêcher un admin société de changer companyId
    const nextCompanyId = isSuperAdmin(req.user)
      ? (parsed.companyId ?? existing.companyId)
      : existing.companyId;
    const nextRecord = { ...mergedData, id, company_id: nextCompanyId };
    if (!canWrite(req.user, entityName, nextRecord, 'update', scope)) {
      return res.status(403).json({ error: 'Accès refusé' });
    }

    const guard = await beforeWrite({
      entityName,
      operation: 'update',
      companyId: nextCompanyId,
      id,
      incoming: parsed.data,
      previous: existing,
    });

    const row = await prisma.$transaction(async (tx) => {
      const updated = await tx[ENTITY_MODELS[entityName]].update({
        where: { id },
        data: {
          companyId: nextCompanyId,
          ...(guard.columns || {}),
          data: { ...(guard.data || mergedData), company_id: nextCompanyId },
          createdById: parsed.createdById ?? existing.createdById,
          createdBy: parsed.createdBy ?? existing.createdBy,
          isSample: parsed.isSample ?? existing.isSample,
        },
      });
      await recordAudit(tx, req, auditActionFor(entityName, toApiRecord(updated), 'update'), entityName, updated.id, nextCompanyId, {
        before: toApiRecord(existing),
        after: toApiRecord(updated),
      });
      return updated;
    });
    res.json(toApiRecord(row));
  } catch (err) {
    sendError(res, err, 'Entity update error:');
  }
});

router.delete('/:entityName/:id', async (req, res) => {
  try {
    const { entityName, id } = req.params;
    if (entityName === 'MainCourante') {
      return res.status(403).json({ error: 'Une ligne de main courante ne se supprime pas. Ajoutez une correction.' });
    }
    if (entityName === 'PriseDeService') {
      return res.status(403).json({ error: 'Un service ne se supprime pas. Utilisez le moteur de pointage.' });
    }
    if (entityName === 'RondeExecution') {
      return res.status(403).json({ error: 'Une ronde ne se supprime pas. Utilisez le moteur de rondes.' });
    }
    if (entityName === 'Alerte') {
      const current = await getEntityDelegate('Alerte').findUnique({ where: { id } });
      if (current?.data?.pti === true) {
        return res.status(403).json({ error: 'Une alerte PTI ne se supprime pas. Utilisez le moteur PTI.' });
      }
    }
    const delegate = getEntityDelegate(entityName);
    const existing = await delegate.findUnique({ where: { id } });
    const scope = await scopeFor(req);
    const record = existing ? toApiRecord(existing) : null;
    if (!existing || !assertCanAccessRow(req, existing) || !canRead(req.user, entityName, record, scope)) {
      return res.status(404).json({ error: 'Not found' });
    }
    if (!canWrite(req.user, entityName, record, 'delete', scope)) {
      return res.status(403).json({ error: 'Accès refusé' });
    }
    await beforeWrite({
      entityName,
      operation: 'delete',
      companyId: existing.companyId,
      id,
      incoming: {},
      previous: existing,
    });
    await prisma.$transaction(async (tx) => {
      await tx[ENTITY_MODELS[entityName]].delete({ where: { id } });
      await recordAudit(tx, req, 'delete', entityName, id, existing.companyId, {
        before: record,
      });
    });
    res.json({ success: true });
  } catch (err) {
    sendError(res, err, 'Entity delete error:');
  }
});

export default router;
