import { prisma } from './prisma.js';
import { upsertAnomaly } from './alertService.js';

const SYSTEM = { sub: 'worker-hr', email: 'worker-hr@lot9.test', role: 'admin' };

function actorFor(companyId) {
  return { ...SYSTEM, companyId };
}

export async function detectHrCompany(companyId, { now = new Date() } = {}) {
  const user = actorFor(companyId);
  const raised = [];

  const vacations = await prisma.vacation.findMany({
    where: { companyId, cancelledAt: null, startsAt: { lte: new Date(now.getTime() + 24 * 3600 * 1000) } },
    include: { assignments: true },
  });
  for (const vacation of vacations) {
    if (vacation.assignments.length < vacation.requiredHeadcount) {
      raised.push(await upsertAnomaly(user, {
        anomalyKey: `hr-vacant:${vacation.id}`,
        alertType: 'poste_vacant',
        severity: 'attention',
        title: 'Poste vacant',
        siteId: vacation.siteId,
        details: { vacationId: vacation.id },
      }));
    }
  }

  const replacements = await prisma.hrReplacementRequest.findMany({
    where: { companyId, status: { in: ['demandee', 'proposee'] } },
  });
  for (const request of replacements) {
    raised.push(await upsertAnomaly(user, {
      anomalyKey: `hr-replacement:${request.id}`,
      alertType: 'remplacement_non_confirme',
      severity: 'attention',
      title: 'Remplacement non confirmé',
      details: { requestId: request.id },
    }));
  }

  const quals = await prisma.agentQualification.findMany({ where: { companyId, expiresAt: { not: null } } });
  for (const qual of quals) {
    if (qual.expiresAt < now) {
      raised.push(await upsertAnomaly(user, {
        anomalyKey: `hr-qual-expired:${qual.id}`,
        alertType: 'qualification_expiree',
        severity: 'attention',
        title: 'Qualification expirée',
        details: { qualificationId: qual.id, agentId: qual.agentId },
      }));
    } else if (qual.expiresAt < new Date(now.getTime() + 30 * 86400000)) {
      raised.push(await upsertAnomaly(user, {
        anomalyKey: `hr-qual-soon:${qual.id}`,
        alertType: 'qualification_bientot_expiree',
        severity: 'attention',
        title: 'Qualification bientôt expirée',
        details: { qualificationId: qual.id, agentId: qual.agentId },
      }));
    }
  }

  const openSessions = await prisma.serviceSession.findMany({
    where: { companyId, closedAt: null, openedAt: { lt: new Date(now.getTime() - 16 * 3600 * 1000) } },
  });
  for (const session of openSessions) {
    raised.push(await upsertAnomaly(user, {
      anomalyKey: `hr-session-open:${session.id}`,
      alertType: 'vacation_non_cloturee',
      severity: 'attention',
      title: 'Vacation non clôturée',
      details: { sessionId: session.id },
    }));
  }

  const sheets = await prisma.hrTimesheet.findMany({ where: { companyId, status: { not: 'validee' } } });
  for (const sheet of sheets) {
    raised.push(await upsertAnomaly(user, {
      anomalyKey: `hr-timesheet:${sheet.id}`,
      alertType: 'feuille_heures_non_validee',
      severity: 'attention',
      title: 'Feuille d’heures non validée',
      details: { timesheetId: sheet.id },
    }));
  }

  return { companyId, raised: raised.length, pti_queue: false };
}

export async function detectHrAllCompanies(options = {}) {
  const companies = await prisma.company.findMany({ select: { id: true } });
  const results = [];
  for (const company of companies) results.push(await detectHrCompany(company.id, options));
  return results;
}
