import { randomUUID } from 'node:crypto';
import { prisma, ENTITY_MODELS, getEntityDelegate, toApiRecord } from './prisma.js';
import { assertLocalTestDatabase } from './localDbGuard.js';

function issueId(entity, entityId, reason) {
  return `${entity}:${entityId}:${reason}`;
}

async function quarantine(tx, { companyId, entity, entityId, reason, details }) {
  await tx.historicalIssue.upsert({
    where: { entity_entityId_reason: { entity, entityId, reason } },
    update: { details: details || {}, status: 'quarantine' },
    create: {
      id: issueId(entity, entityId, reason) || randomUUID(),
      companyId: companyId || null,
      entity,
      entityId,
      reason,
      status: 'quarantine',
      details: details || {},
    },
  });
}

export async function runHistoricalRecovery({ applyCompanies = true } = {}) {
  assertLocalTestDatabase();
  const report = {
    scanned: 0,
    companiesObserved: [],
    quarantined: [],
    openServices: [],
    duplicates: [],
    reconciliation: {
      assignedCompanies: 0,
      assignedAgents: 0,
      deletedRows: 0,
    },
  };

  const companyIds = new Set();
  for (const entity of Object.keys(ENTITY_MODELS)) {
    const rows = await getEntityDelegate(entity).findMany();
    for (const row of rows) {
      if (row.companyId) companyIds.add(row.companyId);
    }
  }

  await prisma.$transaction(async (tx) => {
    if (applyCompanies) {
      for (const companyId of companyIds) {
        const existing = await tx.company.findUnique({ where: { id: companyId } });
        if (!existing) {
          try {
            await tx.company.create({ data: { id: companyId, name: null } });
          } catch (err) {
            if (err?.code !== 'P2002') throw err;
          }
        }
        report.companiesObserved.push(companyId);
      }
    }

    for (const entity of Object.keys(ENTITY_MODELS)) {
      const rows = await getEntityDelegate(entity).findMany();
      const seenEvents = new Map();
      for (const row of rows) {
        report.scanned += 1;
        const record = toApiRecord(row);
        if (!row.companyId) {
          await quarantine(tx, {
            companyId: null,
            entity,
            entityId: row.id,
            reason: 'company_missing',
            details: { id: row.id },
          });
          report.quarantined.push({ entity, id: row.id, reason: 'company_missing' });
        }
        if (entity === 'PriseDeService' && !record.agent_id) {
          await quarantine(tx, {
            companyId: row.companyId,
            entity,
            entityId: row.id,
            reason: 'agent_missing',
            details: { id: row.id },
          });
          report.quarantined.push({ entity, id: row.id, reason: 'agent_missing' });
        }
        if (entity === 'PriseDeService' && record.agent_id && row.companyId) {
          const agent = await tx.agent.findUnique({ where: { id: String(record.agent_id) } });
          if (!agent || agent.companyId !== row.companyId) {
            await quarantine(tx, {
              companyId: row.companyId,
              entity,
              entityId: row.id,
              reason: 'agent_unresolved',
              details: { agent_id: record.agent_id },
            });
            report.quarantined.push({ entity, id: row.id, reason: 'agent_unresolved' });
          }
        }
        if (entity === 'PriseDeService' && record.pause_started_at && !record.heure_fin && record.status !== 'termine') {
          await quarantine(tx, {
            companyId: row.companyId,
            entity,
            entityId: row.id,
            reason: 'service_paused',
            details: { agent_id: record.agent_id || null },
          });
          report.quarantined.push({ entity, id: row.id, reason: 'service_paused' });
        }
        if (entity === 'PriseDeService' && !record.started_at && !record.actual_start && !record.date) {
          await quarantine(tx, {
            companyId: row.companyId,
            entity,
            entityId: row.id,
            reason: 'timestamp_incomplete',
            details: { id: row.id },
          });
          report.quarantined.push({ entity, id: row.id, reason: 'timestamp_incomplete' });
        }
        if (entity === 'PriseDeService' && record.site_id && row.companyId) {
          const site = await tx.site.findUnique({ where: { id: String(record.site_id) } });
          if (site && site.companyId !== row.companyId) {
            await quarantine(tx, {
              companyId: row.companyId,
              entity,
              entityId: row.id,
              reason: 'cross_company_site',
              details: { site_id: record.site_id },
            });
            report.quarantined.push({ entity, id: row.id, reason: 'cross_company_site' });
          }
        }
        if (entity === 'PriseDeService' && !record.heure_fin && !record.ended_at && record.statut !== 'termine' && record.status !== 'closed' && record.status !== 'termine') {
          report.openServices.push({ id: row.id, companyId: row.companyId, agent_id: record.agent_id || null });
          await quarantine(tx, {
            companyId: row.companyId,
            entity,
            entityId: row.id,
            reason: 'service_open',
            details: { agent_id: record.agent_id || null },
          });
        }
        const eventId = record.client_event_id;
        if (eventId) {
          const key = `${entity}:${row.companyId || ''}:${eventId}`;
          if (seenEvents.has(key)) {
            report.duplicates.push({ entity, id: row.id, other: seenEvents.get(key), client_event_id: eventId });
            await quarantine(tx, {
              companyId: row.companyId,
              entity,
              entityId: row.id,
              reason: 'duplicate_client_event',
              details: { client_event_id: eventId, other: seenEvents.get(key) },
            });
          } else {
            seenEvents.set(key, row.id);
          }
        }
        if (entity === 'Site' && record.client_id && row.companyId) {
          const client = await tx.client.findUnique({ where: { id: String(record.client_id) } });
          if (!client || client.companyId !== row.companyId) {
            await quarantine(tx, {
              companyId: row.companyId,
              entity,
              entityId: row.id,
              reason: 'client_unresolved',
              details: { client_id: record.client_id },
            });
            report.quarantined.push({ entity, id: row.id, reason: 'client_unresolved' });
          }
        }
        if (entity === 'Mission' && row.companyId) {
          if (record.site_id) {
            const site = await tx.site.findUnique({ where: { id: String(record.site_id) } });
            if (!site || site.companyId !== row.companyId) {
              await quarantine(tx, {
                companyId: row.companyId,
                entity,
                entityId: row.id,
                reason: 'site_unresolved',
                details: { site_id: record.site_id },
              });
              report.quarantined.push({ entity, id: row.id, reason: 'site_unresolved' });
            }
          }
          const assigned = [...new Set([record.agent_id, ...(Array.isArray(record.agent_ids) ? record.agent_ids : [])].filter(Boolean).map(String))];
          for (const agentId of assigned) {
            const agent = await tx.agent.findUnique({ where: { id: agentId } });
            if (!agent || agent.companyId !== row.companyId) {
              await quarantine(tx, {
                companyId: row.companyId,
                entity,
                entityId: row.id,
                reason: 'agent_unresolved',
                details: { agent_id: agentId },
              });
              report.quarantined.push({ entity, id: row.id, reason: 'agent_unresolved' });
            }
          }
        }
        if (entity === 'MainCourante' && record.correction_of && row.companyId) {
          const original = await tx.mainCourante.findUnique({ where: { id: String(record.correction_of) } });
          if (!original || original.companyId !== row.companyId) {
            await quarantine(tx, {
              companyId: row.companyId,
              entity,
              entityId: row.id,
              reason: 'correction_orphan',
              details: { correction_of: record.correction_of },
            });
            report.quarantined.push({ entity, id: row.id, reason: 'correction_orphan' });
          }
        }
      }
    }
  });

  return report;
}
