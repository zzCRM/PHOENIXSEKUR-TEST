import { prisma } from './prisma.js';
import { upsertAnomaly } from './alertService.js';

const SYSTEM = { sub: 'worker-ops', email: 'worker-ops@lot8.test', role: 'admin' };

function actorFor(companyId) {
  return { ...SYSTEM, companyId };
}

export async function detectOpsCompany(companyId, { now = new Date() } = {}) {
  const user = actorFor(companyId);
  const raised = [];

  const overdueKeys = await prisma.opsKeyLoan.findMany({
    where: { companyId, status: { in: ['emprunte', 'en_retard'] }, dueAt: { lt: now } },
  });
  for (const loan of overdueKeys) {
    if (loan.status !== 'en_retard') {
      await prisma.opsKeyLoan.update({ where: { id: loan.id }, data: { status: 'en_retard' } });
    }
    raised.push(await upsertAnomaly(user, {
      anomalyKey: `ops-key-late:${loan.id}`,
      alertType: 'cle_non_restituee',
      severity: 'attention',
      title: 'Clé non restituée',
      siteId: loan.siteId,
      details: { loanId: loan.id, keyId: loan.keyId },
    }));
  }

  const overdueBadges = await prisma.opsBadgeAssignment.findMany({
    where: { companyId, status: 'attribue', assignedAt: { lt: new Date(now.getTime() - 12 * 3600 * 1000) } },
  });
  for (const assignment of overdueBadges) {
    raised.push(await upsertAnomaly(user, {
      anomalyKey: `ops-badge-late:${assignment.id}`,
      alertType: 'badge_non_restitue',
      severity: 'attention',
      title: 'Badge visiteur non restitué',
      details: { assignmentId: assignment.id, badgeId: assignment.badgeId },
    }));
  }

  const pendingHandovers = await prisma.opsServiceHandover.findMany({
    where: { companyId, status: { in: ['en_attente_transmission', 'transmise', 'en_attente_validation', 'incomplete'] } },
  });
  for (const handover of pendingHandovers) {
    raised.push(await upsertAnomaly(user, {
      anomalyKey: `ops-handover:${handover.id}`,
      alertType: 'passation_non_effectuee',
      severity: 'attention',
      title: 'Passation non effectuée',
      siteId: handover.siteId,
      details: { handoverId: handover.id, status: handover.status },
    }));
  }

  const missingEquipment = await prisma.opsEquipmentAsset.findMany({
    where: { companyId, status: { in: ['perdu', 'manquant'] } },
  });
  for (const asset of missingEquipment) {
    raised.push(await upsertAnomaly(user, {
      anomalyKey: `ops-equipment:${asset.id}`,
      alertType: 'materiel_manquant',
      severity: 'attention',
      title: 'Matériel manquant',
      siteId: asset.siteId,
      details: { assetId: asset.id },
    }));
  }

  const unassigned = await prisma.opsFieldIntervention.findMany({
    where: { companyId, status: 'demandee' },
  });
  for (const intervention of unassigned) {
    raised.push(await upsertAnomaly(user, {
      anomalyKey: `ops-int-open:${intervention.id}`,
      alertType: 'intervention_non_prise',
      severity: intervention.priority === 'urgente' ? 'critique' : 'attention',
      title: 'Intervention non prise en charge',
      siteId: intervention.siteId,
      details: { interventionId: intervention.id },
    }));
  }

  const lateInterventions = await prisma.opsFieldIntervention.findMany({
    where: {
      companyId,
      status: { in: ['affectee', 'acceptee', 'en_deplacement'] },
      requestedAt: { lt: new Date(now.getTime() - 2 * 3600 * 1000) },
    },
  });
  for (const intervention of lateInterventions) {
    raised.push(await upsertAnomaly(user, {
      anomalyKey: `ops-int-late:${intervention.id}`,
      alertType: 'intervention_en_retard',
      severity: 'attention',
      title: 'Intervention en retard',
      siteId: intervention.siteId,
      details: { interventionId: intervention.id },
    }));
  }

  const overdueTasks = await prisma.opsOperationalTask.findMany({
    where: { companyId, mandatory: true, status: { not: 'faite' }, dueAt: { lt: now } },
  });
  for (const task of overdueTasks) {
    raised.push(await upsertAnomaly(user, {
      anomalyKey: `ops-task:${task.id}`,
      alertType: 'tache_obligatoire',
      severity: 'attention',
      title: 'Tâche obligatoire non effectuée',
      siteId: task.siteId,
      details: { taskId: task.id },
    }));
  }

  const criticalNc = await prisma.opsNonConformity.findMany({
    where: { companyId, critical: true, status: { not: 'cloturee' } },
  });
  for (const nc of criticalNc) {
    raised.push(await upsertAnomaly(user, {
      anomalyKey: `ops-nc:${nc.id}`,
      alertType: 'non_conformite_critique',
      severity: 'critique',
      title: 'Non-conformité critique',
      siteId: nc.siteId,
      details: { ncId: nc.id },
    }));
  }

  const overdueActions = await prisma.opsCorrectiveAction.findMany({
    where: { companyId, status: { notIn: ['cloturee'] }, dueAt: { lt: now } },
  });
  for (const action of overdueActions) {
    raised.push(await upsertAnomaly(user, {
      anomalyKey: `ops-capa:${action.id}`,
      alertType: 'action_corrective_echue',
      severity: 'attention',
      title: 'Action corrective échue',
      details: { actionId: action.id },
    }));
  }

  return { companyId, raised: raised.length, pti_queue: false };
}

export async function detectOpsAllCompanies(options = {}) {
  const companies = await prisma.company.findMany({ select: { id: true } });
  const results = [];
  for (const company of companies) results.push(await detectOpsCompany(company.id, options));
  return results;
}
