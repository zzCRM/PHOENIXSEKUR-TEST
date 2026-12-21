import { randomUUID } from 'node:crypto';
import { prisma } from './prisma.js';
import { writeAuditEvent } from './auditEvent.js';
import { resolveLinkedAgent } from './clockingService.js';
import { plannedWindow, zonedLocalToUtc } from './clockingTime.js';
import { catalog, cannotDisable, VERIFIED_RULES } from './laborRules.js';
import { HrError, minutesBetween, overlaps, moneyFromMinutes } from './hrState.js';
import { buildXlsx } from './xlsxExport.js';

const STAFF = new Set(['admin', 'supervisor', 'superadmin']);
const AGENT = new Set(['agent', 'user', 'collaborateur']);
const SALARY_ROLES = new Set(['admin', 'superadmin']);

function isStaff(user) { return STAFF.has(user?.role); }
function isAgent(user) { return AGENT.has(user?.role); }
function isClient(user) { return user?.role === 'client'; }
function canSeeSalary(user) { return SALARY_ROLES.has(user?.role); }

function requireCompany(user) {
  if (!user?.companyId) throw new HrError('societe_requise', 'Société requise.', 403);
}
function requireStaff(user) {
  requireCompany(user);
  if (!isStaff(user)) throw new HrError('staff_requis', 'Action réservée aux responsables.', 403);
}
function requireAdmin(user) {
  requireCompany(user);
  if (!canSeeSalary(user)) throw new HrError('rh_interdit', 'Droit RH ou salaire requis.', 403);
}

async function audit(tx, user, action, targetType, targetId, extra = {}) {
  if (process.env.PHOENIX_TEST_FAIL_AUDIT === '1') {
    throw new HrError('audit_echec', 'Échec d’audit.', 500);
  }
  await writeAuditEvent(tx, {
    companyId: user.companyId,
    actorId: user.sub,
    actorEmail: user.email,
    action,
    targetType,
    targetId,
    reason: extra.reason || null,
    after: extra.after || null,
  });
}

async function logSensitive(user, targetType, targetId) {
  await prisma.hrSensitiveAccess.create({
    data: { id: randomUUID(), companyId: user.companyId, actorId: user.sub, targetType, targetId },
  });
}

async function ensureRules(companyId) {
  const existing = await prisma.hrLaborRuleVersion.count({ where: { companyId } });
  if (existing) return;
  for (const rule of VERIFIED_RULES) {
    await prisma.hrLaborRuleVersion.create({
      data: {
        id: randomUUID(),
        companyId,
        code: rule.code,
        source: rule.source,
        article: rule.article,
        appliedFrom: new Date(rule.appliedFrom),
        scope: rule.scope,
        exceptions: rule.exceptions,
        conditions: rule.conditions,
        version: rule.version,
        validation: rule.validation,
        imperative: rule.imperative,
        payload: rule.payload,
      },
    });
  }
  await prisma.hrWorkTimePolicy.upsert({
    where: { companyId },
    create: { id: randomUUID(), companyId },
    update: {},
  });
}

async function policyOf(companyId) {
  await ensureRules(companyId);
  return prisma.hrWorkTimePolicy.findUnique({ where: { companyId } });
}

async function agentRecord(companyId, agentId) {
  const agent = await prisma.agent.findFirst({ where: { companyId, id: agentId } });
  if (!agent) throw new HrError('agent_introuvable', 'Agent introuvable.', 404);
  return agent;
}

function hideSalary(row, user) {
  if (!row) return row;
  if (canSeeSalary(user)) return row;
  const { hourlyRateCents, hourly_rate_cents, ...rest } = row;
  return { ...rest, salary_hidden: true };
}

export async function hrCatalog(user) {
  requireStaff(user);
  const [sites, posts, agents] = await Promise.all([
    prisma.site.findMany({ where: { companyId: user.companyId } }),
    prisma.securityPost.findMany({ where: { companyId: user.companyId } }),
    prisma.agent.findMany({ where: { companyId: user.companyId } }),
  ]);
  return {
    sites: sites.map((row) => ({ id: row.id, name: row.data?.name || row.id })),
    posts: posts.map((row) => ({ id: row.id, name: row.name, siteId: row.siteId })),
    agents: agents.map((row) => ({ id: row.id, name: row.data?.first_name || row.data?.email || row.id })),
  };
}

export async function hrOverview(user) {
  requireCompany(user);
  if (isClient(user)) return hrClientPortal(user);
  const companyId = user.companyId;
  await ensureRules(companyId);
  const [contracts, leaves, replacements, timesheets, periods, vacations] = await Promise.all([
    prisma.hrEmploymentContract.count({ where: { companyId } }),
    prisma.hrLeaveRequest.count({ where: { companyId, status: 'demandee' } }),
    prisma.hrReplacementRequest.count({ where: { companyId, status: { in: ['demandee', 'proposee'] } } }),
    prisma.hrTimesheet.count({ where: { companyId, status: { not: 'validee' } } }),
    prisma.hrPayrollPeriod.count({ where: { companyId, status: 'ouverte' } }),
    prisma.vacation.count({ where: { companyId, cancelledAt: null } }),
  ]);
  return {
    contracts, leaves_pending: leaves, replacements_open: replacements,
    timesheets_open: timesheets, payroll_open: periods, vacations,
    legal_payslip: false, dsn: false, cnaps_checked: false,
  };
}

export async function createContract(user, body) {
  requireAdmin(user);
  await agentRecord(user.companyId, body.agent_id);
  if (body.legal_document === true) throw new HrError('contrat_juridique', 'Le module ne génère pas un contrat juridiquement conforme.', 400);
  const row = await prisma.$transaction(async (tx) => {
    const created = await tx.hrEmploymentContract.create({
      data: {
        id: randomUUID(),
        companyId: user.companyId,
        agentId: body.agent_id,
        kind: body.kind,
        timeMode: body.time_mode,
        startsOn: new Date(body.starts_on),
        endsOn: body.ends_on ? new Date(body.ends_on) : null,
        weeklyMinutes: Number(body.weekly_minutes || (body.time_mode === 'temps_partiel' ? 1200 : 2100)),
        classification: body.classification || null,
        coefficient: body.coefficient || null,
        hourlyRateCents: body.hourly_rate_cents == null ? null : Number(body.hourly_rate_cents),
        status: 'actif',
        legalDocument: false,
      },
    });
    await audit(tx, user, 'hr.contract.create', 'HrEmploymentContract', created.id, { after: { kind: created.kind } });
    return created;
  });
  await logSensitive(user, 'HrEmploymentContract', row.id);
  return hideSalary(row, user);
}

export async function amendContract(user, contractId, body) {
  requireAdmin(user);
  if (!body.reason) throw new HrError('motif_requis', 'Un avenant exige un motif.', 400);
  const contract = await prisma.hrEmploymentContract.findFirst({ where: { companyId: user.companyId, id: contractId } });
  if (!contract) throw new HrError('contrat_introuvable', 'Contrat introuvable.', 404);
  const amendment = await prisma.$transaction(async (tx) => {
    const created = await tx.hrContractAmendment.create({
      data: {
        id: randomUUID(),
        companyId: user.companyId,
        contractId,
        effectiveFrom: new Date(body.effective_from),
        hourlyRateCents: body.hourly_rate_cents == null ? null : Number(body.hourly_rate_cents),
        weeklyMinutes: body.weekly_minutes == null ? null : Number(body.weekly_minutes),
        classification: body.classification || null,
        coefficient: body.coefficient || null,
        reason: body.reason,
      },
    });
    await audit(tx, user, 'hr.contract.amend', 'HrContractAmendment', created.id, { reason: body.reason });
    return created;
  });
  return hideSalary(amendment, user);
}

export async function rateAt(companyId, agentId, at) {
  const contract = await prisma.hrEmploymentContract.findFirst({
    where: { companyId, agentId, status: 'actif', startsOn: { lte: at } },
    orderBy: { startsOn: 'desc' },
  });
  if (!contract) return null;
  const amendments = await prisma.hrContractAmendment.findMany({
    where: { companyId, contractId: contract.id, effectiveFrom: { lte: at } },
    orderBy: { effectiveFrom: 'asc' },
  });
  let rate = contract.hourlyRateCents;
  let weekly = contract.weeklyMinutes;
  for (const amendment of amendments) {
    if (amendment.hourlyRateCents != null) rate = amendment.hourlyRateCents;
    if (amendment.weeklyMinutes != null) weekly = amendment.weeklyMinutes;
  }
  return { contract, rate, weekly, timeMode: contract.timeMode };
}

export async function listContracts(user, { agentId } = {}) {
  requireCompany(user);
  if (isClient(user) || (isAgent(user) && !isStaff(user))) {
    const linked = isAgent(user) ? await resolveLinkedAgent(user) : null;
    if (!linked) throw new HrError('rh_interdit', 'Consultation RH non autorisée.', 403);
    agentId = linked.id;
  } else if (!isStaff(user)) {
    throw new HrError('rh_interdit', 'Consultation RH non autorisée.', 403);
  }
  if (!canSeeSalary(user) && isStaff(user)) {
    // superviseur : contrats sans salaire
  } else if (canSeeSalary(user)) {
    await logSensitive(user, 'HrEmploymentContract', agentId || 'liste');
  }
  const rows = await prisma.hrEmploymentContract.findMany({
    where: { companyId: user.companyId, ...(agentId ? { agentId } : {}) },
    include: { amendments: true },
  });
  return rows.map((row) => hideSalary(row, user));
}

export async function recordCard(user, body) {
  requireAdmin(user);
  if (body.cnaps_checked === true) throw new HrError('cnaps_interdit', 'Aucune vérification CNAPS n’est effectuée sans canal autorisé.', 400);
  await agentRecord(user.companyId, body.agent_id);
  return prisma.hrProfessionalCard.create({
    data: {
      id: randomUUID(),
      companyId: user.companyId,
      agentId: body.agent_id,
      number: body.number,
      activities: body.activities || [],
      issuedAt: body.issued_at ? new Date(body.issued_at) : null,
      expiresAt: body.expires_at ? new Date(body.expires_at) : null,
      declarationStatus: body.declaration_status || 'declaree',
      verificationStatus: body.verification_status || 'non_verifiee',
      cnapsChecked: false,
    },
  });
}

export async function recordTraining(user, body) {
  requireStaff(user);
  await agentRecord(user.companyId, body.agent_id);
  if (!body.validity_rule) throw new HrError('validite_requise', 'Chaque qualification a sa propre règle de validité.', 400);
  const row = await prisma.hrTrainingRecord.create({
    data: {
      id: randomUUID(),
      companyId: user.companyId,
      agentId: body.agent_id,
      qualificationId: body.qualification_id || null,
      kind: body.kind,
      obtainedAt: new Date(body.obtained_at),
      expiresAt: body.expires_at ? new Date(body.expires_at) : null,
      validityRule: body.validity_rule,
      verificationStatus: body.verification_status || 'declaree',
    },
  });
  if (body.qualification_id) {
    await prisma.agentQualification.upsert({
      where: { companyId_agentId_qualificationId: { companyId: user.companyId, agentId: body.agent_id, qualificationId: body.qualification_id } },
      create: {
        id: randomUUID(),
        companyId: user.companyId,
        agentId: body.agent_id,
        qualificationId: body.qualification_id,
        expiresAt: row.expiresAt,
      },
      update: { expiresAt: row.expiresAt },
    });
  }
  return row;
}

export async function agentDossier(user, agentId) {
  requireCompany(user);
  const linked = isAgent(user) ? await resolveLinkedAgent(user) : null;
  if (isClient(user)) throw new HrError('rh_interdit', 'Le client ne consulte pas le dossier RH.', 403);
  if (isAgent(user) && linked?.id !== agentId) throw new HrError('rh_interdit', 'Un agent ne consulte pas le dossier d’un autre agent.', 403);
  if (!isStaff(user) && !isAgent(user)) throw new HrError('rh_interdit', 'Consultation RH non autorisée.', 403);
  const agent = await agentRecord(user.companyId, agentId);
  const [contracts, cards, trainings, leaves, absences, assignments] = await Promise.all([
    prisma.hrEmploymentContract.findMany({ where: { companyId: user.companyId, agentId }, include: { amendments: true } }),
    prisma.hrProfessionalCard.findMany({ where: { companyId: user.companyId, agentId } }),
    prisma.hrTrainingRecord.findMany({ where: { companyId: user.companyId, agentId } }),
    prisma.hrLeaveRequest.findMany({ where: { companyId: user.companyId, agentId } }),
    prisma.hrAbsenceRecord.findMany({ where: { companyId: user.companyId, agentId } }),
    prisma.vacationAssignment.findMany({ where: { companyId: user.companyId, agentId } }),
  ]);
  if (canSeeSalary(user)) await logSensitive(user, 'dossier', agentId);
  return {
    agent: { id: agent.id, data: { status: agent.data?.status, agency: agent.data?.agency } },
    contracts: contracts.map((row) => hideSalary(row, user)),
    cards,
    trainings,
    leaves: canSeeSalary(user) || isAgent(user) ? leaves : leaves.map((row) => ({ ...row, reason: null })),
    absences: absences.map((row) => (row.sensitive && !canSeeSalary(user) && !isAgent(user) ? { ...row, kind: 'absence' } : row)),
    assignments,
    salary_visible: canSeeSalary(user),
  };
}

async function activeContract(companyId, agentId, at) {
  const contract = await prisma.hrEmploymentContract.findFirst({
    where: {
      companyId,
      agentId,
      status: 'actif',
      startsOn: { lte: at },
      OR: [{ endsOn: null }, { endsOn: { gte: at } }],
    },
  });
  return contract;
}

export async function detectConflicts(user, { agentId, vacation, ignoreVacationId } = {}) {
  const companyId = user.companyId;
  const policy = await policyOf(companyId);
  const findings = [];
  const start = new Date(vacation.startsAt || vacation.starts_at);
  const end = new Date(vacation.endsAt || vacation.ends_at);
  const duration = minutesBetween(start, end);

  const contract = await activeContract(companyId, agentId, start);
  if (!contract) findings.push({ level: 'blocage', code: 'contrat_inactif', message: 'Contrat inactif.' });

  const leaves = await prisma.hrLeaveRequest.findMany({
    where: { companyId, agentId, status: 'validee' },
  });
  if (leaves.some((row) => overlaps(start, end, row.startsAt, row.endsAt))) {
    findings.push({ level: 'blocage', code: 'agent_indisponible', message: 'Agent en congé validé.' });
  }
  const absences = await prisma.hrAbsenceRecord.findMany({ where: { companyId, agentId } });
  if (absences.some((row) => overlaps(start, end, row.startsAt, row.endsAt || end))) {
    findings.push({ level: 'blocage', code: 'absence', message: 'Absence enregistrée.' });
  }
  const unavailabilities = await prisma.hrAgentAvailability.findMany({
    where: { companyId, agentId, kind: { in: ['indisponible', 'indisponibilite'] } },
  });
  if (unavailabilities.some((row) => overlaps(start, end, row.startsAt, row.endsAt))) {
    findings.push({ level: 'blocage', code: 'agent_indisponible', message: 'Agent indisponible.' });
  }

  if (vacation.requiredQualification || vacation.required_qualification) {
    const code = vacation.requiredQualification || vacation.required_qualification;
    const qual = await prisma.qualification.findFirst({ where: { companyId, code } });
    const held = qual ? await prisma.agentQualification.findFirst({
      where: { companyId, agentId, qualificationId: qual.id },
    }) : null;
    if (!held) findings.push({ level: 'blocage', code: 'qualification_manquante', message: 'Qualification manquante.' });
    else if (held.expiresAt && held.expiresAt < start) findings.push({ level: 'blocage', code: 'qualification_expiree', message: 'Qualification expirée.' });
  }

  const occupancies = await prisma.hrAgentOccupancy.findMany({
    where: { companyId, agentId, status: 'active', ...(ignoreVacationId ? { vacationId: { not: ignoreVacationId } } : {}) },
  });
  if (occupancies.some((row) => overlaps(start, end, row.startsAt, row.endsAt))) {
    findings.push({ level: 'blocage', code: 'chevauchement', message: 'Chevauchement de vacations.' });
  }

  const previous = occupancies.filter((row) => row.endsAt <= start).sort((a, b) => b.endsAt - a.endsAt)[0];
  if (previous) {
    const rest = minutesBetween(previous.endsAt, start);
    if (rest < policy.dailyRestMinutes) {
      findings.push({ level: 'blocage', code: 'repos_quotidien', message: 'Repos quotidien insuffisant selon L3131-1.', rule: 'L3131-1' });
    }
  }

  const dailyMax = policy.derogation12h ? 720 : policy.dailyMaxMinutes;
  if (duration > dailyMax) {
    findings.push({
      level: duration > 720 ? 'blocage' : 'alerte',
      code: 'duree_quotidienne',
      message: duration > 600
        ? 'Une vacation de plus de 10 heures n’est pas automatiquement conforme.'
        : 'Durée quotidienne incompatible.',
      rule: duration > 600 ? 'L3121-18/L3121-19' : 'L3121-18',
    });
    if (duration > 600 && !policy.derogation12h) findings[findings.length - 1].level = 'blocage';
  }

  const weekStart = new Date(start);
  weekStart.setUTCDate(weekStart.getUTCDate() - ((weekStart.getUTCDay() + 6) % 7));
  weekStart.setUTCHours(0, 0, 0, 0);
  const weekEnd = new Date(weekStart.getTime() + 7 * 86400000);
  const weekRows = occupancies.filter((row) => row.startsAt >= weekStart && row.startsAt < weekEnd);
  const weekMinutes = weekRows.reduce((sum, row) => sum + minutesBetween(row.startsAt, row.endsAt), 0) + duration;
  if (weekMinutes > policy.weeklyMaxMinutes) {
    findings.push({ level: 'blocage', code: 'duree_hebdomadaire', message: 'Durée hebdomadaire supérieure à 48 heures.', rule: 'L3121-20' });
  }

  const workedDays = new Set(weekRows.map((row) => row.startsAt.toISOString().slice(0, 10)));
  workedDays.add(start.toISOString().slice(0, 10));
  if (workedDays.size > 6) {
    findings.push({ level: 'blocage', code: 'jours_semaine', message: 'Plus de six jours de travail dans la semaine.', rule: 'L3132-1' });
  }

  const startHour = start.getUTCHours();
  if (startHour >= 21 || startHour < 5 || end.getUTCHours() <= 5) {
    findings.push({ level: 'alerte', code: 'travail_nuit', message: 'Vacation de nuit. Définition L3122-2 vérifiée ; contreparties de branche à valider.', rule: 'L3122-2' });
  }

  if (contract?.timeMode === 'temps_partiel' && duration > contract.weeklyMinutes) {
    findings.push({ level: 'alerte', code: 'temps_partiel', message: 'Vacation supérieure à la durée contractuelle de temps partiel. Règle à valider.' });
  }

  return findings;
}

function blocking(findings) {
  return findings.filter((row) => row.level === 'blocage');
}

export async function createVacation(user, body) {
  requireStaff(user);
  const window = plannedWindow({
    date: body.date,
    startTime: body.start_time || body.startTime,
    endTime: body.end_time || body.endTime,
    startsAt: body.starts_at || body.startsAt,
    endsAt: body.ends_at || body.endsAt,
  });
  if (!window?.start || !window?.end) throw new HrError('horaire_requis', 'Horaires requis.', 400);
  const post = await prisma.securityPost.findFirst({ where: { companyId: user.companyId, id: body.post_id } });
  if (!post) throw new HrError('poste_introuvable', 'Poste introuvable.', 404);
  const vacation = await prisma.$transaction(async (tx) => {
    const created = await tx.vacation.create({
      data: {
        id: randomUUID(),
        companyId: user.companyId,
        siteId: body.site_id || post.siteId,
        postId: post.id,
        startsAt: window.start,
        endsAt: window.end,
        requiredHeadcount: Number(body.required_headcount || 1),
        status: 'planifiee',
        planningStatus: body.planning_status || 'brouillon',
        source: body.source || 'manuel',
        requiredQualification: body.required_qualification || null,
        versionId: body.version_id || null,
      },
    });
    await audit(tx, user, 'hr.vacation.create', 'Vacation', created.id);
    return created;
  });
  return vacation;
}

export async function assignVacation(user, vacationId, body) {
  requireStaff(user);
  const vacation = await prisma.vacation.findFirst({ where: { companyId: user.companyId, id: vacationId } });
  if (!vacation) throw new HrError('vacation_introuvable', 'Vacation introuvable.', 404);
  if (vacation.realized) throw new HrError('vacation_realisee', 'Une vacation déjà réalisée ne se modifie pas silencieusement.', 409);
  await agentRecord(user.companyId, body.agent_id);
  const findings = await detectConflicts(user, { agentId: body.agent_id, vacation });
  if (blocking(findings).length) {
    throw new HrError('affectation_interdite', blocking(findings)[0].message, 409);
  }
  try {
    const assignment = await prisma.$transaction(async (tx) => {
      const created = await tx.vacationAssignment.create({
        data: { id: randomUUID(), companyId: user.companyId, vacationId, agentId: body.agent_id },
      });
      await tx.hrAgentOccupancy.create({
        data: {
          id: randomUUID(),
          companyId: user.companyId,
          agentId: body.agent_id,
          vacationId,
          startsAt: vacation.startsAt,
          endsAt: vacation.endsAt,
          status: 'active',
        },
      });
      if (vacation.planningStatus === 'publie') {
        await tx.vacation.update({ where: { id: vacation.id }, data: { planningStatus: 'modifie_apres_publication' } });
      }
      await audit(tx, user, 'hr.vacation.assign', 'VacationAssignment', created.id, { after: { findings } });
      return created;
    });
    return { assignment, findings };
  } catch (err) {
    if (String(err.message || '').includes('hr_agent_occupancies_no_overlap') || err.code === 'P2002') {
      throw new HrError('chevauchement', 'Chevauchement concurrent interdit.', 409);
    }
    throw err;
  }
}

export async function listPlanning(user, query = {}) {
  requireCompany(user);
  if (isClient(user)) return hrClientPortal(user);
  const where = { companyId: user.companyId, cancelledAt: null };
  if (query.site_id) where.siteId = query.site_id;
  if (query.post_id) where.postId = query.post_id;
  if (isAgent(user) && !isStaff(user)) {
    const linked = await resolveLinkedAgent(user);
    const assignments = await prisma.vacationAssignment.findMany({ where: { companyId: user.companyId, agentId: linked.id } });
    where.id = { in: assignments.map((row) => row.vacationId) };
    where.planningStatus = { in: ['publie', 'modifie_apres_publication'] };
  }
  const vacations = await prisma.vacation.findMany({ where, include: { assignments: true }, orderBy: { startsAt: 'asc' } });
  return { vacations, views: ['jour', 'semaine', 'mois', 'agent', 'client', 'site', 'poste', 'agence', 'vacants'] };
}

export async function createPeriod(user, body) {
  requireStaff(user);
  return prisma.hrPlanningPeriod.create({
    data: { id: randomUUID(), companyId: user.companyId, startsOn: new Date(body.starts_on), endsOn: new Date(body.ends_on), status: 'brouillon' },
  });
}

export async function snapshotVersion(user, body) {
  requireStaff(user);
  const vacations = await prisma.vacation.findMany({
    where: { companyId: user.companyId },
    include: { assignments: true },
  });
  return prisma.hrPlanningVersion.create({
    data: {
      id: randomUUID(),
      companyId: user.companyId,
      periodId: body.period_id,
      label: body.label || 'version',
      status: body.status || 'brouillon',
      snapshot: { vacations: vacations.map((row) => ({ id: row.id, startsAt: row.startsAt, endsAt: row.endsAt, assignments: row.assignments.map((a) => a.agentId), planningStatus: row.planningStatus })) },
    },
  });
}

export async function compareVersions(user, leftId, rightId) {
  requireStaff(user);
  const left = await prisma.hrPlanningVersion.findFirst({ where: { companyId: user.companyId, id: leftId } });
  const right = await prisma.hrPlanningVersion.findFirst({ where: { companyId: user.companyId, id: rightId } });
  if (!left || !right) throw new HrError('version_introuvable', 'Version introuvable.', 404);
  return { left: left.snapshot, right: right.snapshot };
}

export async function publishPlanning(user, body) {
  requireStaff(user);
  if (body.real_send === true) throw new HrError('envoi_reel', 'Aucun envoi réel pendant le développement.', 400);
  const version = await prisma.hrPlanningVersion.findFirst({ where: { companyId: user.companyId, id: body.version_id } });
  if (!version) throw new HrError('version_introuvable', 'Version introuvable.', 404);
  const publication = await prisma.$transaction(async (tx) => {
    const created = await tx.hrPlanningPublication.create({
      data: {
        id: randomUUID(),
        companyId: user.companyId,
        versionId: version.id,
        scope: body.scope || 'globale',
        targetId: body.target_id || null,
        notified: false,
        realSend: false,
      },
    });
    await tx.hrPlanningVersion.update({ where: { id: version.id }, data: { status: 'publie' } });
    await tx.vacation.updateMany({
      where: { companyId: user.companyId, realized: false },
      data: { planningStatus: 'publie', publishedAt: new Date(), versionId: version.id },
    });
    await audit(tx, user, 'hr.planning.publish', 'HrPlanningPublication', created.id);
    return created;
  });
  return { publication, notified: false, consulted: false, real_send: false };
}

export async function consultPlanning(user, publicationId) {
  requireCompany(user);
  const linked = await resolveLinkedAgent(user);
  if (!linked) throw new HrError('agent_requis', 'Agent requis.', 403);
  const publication = await prisma.hrPlanningPublication.findFirst({ where: { companyId: user.companyId, id: publicationId } });
  if (!publication) throw new HrError('publication_introuvable', 'Publication introuvable.', 404);
  return prisma.hrPlanningAck.upsert({
    where: { companyId_publicationId_agentId: { companyId: user.companyId, publicationId, agentId: linked.id } },
    create: { id: randomUUID(), companyId: user.companyId, publicationId, agentId: linked.id, consultedAt: new Date() },
    update: { consultedAt: new Date() },
  });
}

export async function confirmVacation(user, vacationId) {
  const linked = await resolveLinkedAgent(user);
  if (!linked) throw new HrError('agent_requis', 'Agent requis.', 403);
  const assignment = await prisma.vacationAssignment.findFirst({
    where: { companyId: user.companyId, vacationId, agentId: linked.id },
  });
  if (!assignment) throw new HrError('vacation_introuvable', 'Vacation non affectée.', 404);
  return { confirmed: true, vacationId, agentId: linked.id };
}

export async function applyRecurrence(user, body) {
  requireStaff(user);
  const template = await prisma.hrRecurrenceTemplate.create({
    data: {
      id: randomUUID(),
      companyId: user.companyId,
      siteId: body.site_id,
      postId: body.post_id,
      startTime: body.start_time,
      endTime: body.end_time,
      weekdays: body.weekdays || [1, 2, 3, 4, 5],
      cycle: body.cycle || 'semaine',
    },
  });
  const created = [];
  const start = new Date(body.from);
  const end = new Date(body.to);
  for (let day = new Date(start); day <= end; day.setUTCDate(day.getUTCDate() + 1)) {
    const iso = day.toISOString().slice(0, 10);
    const weekday = day.getUTCDay();
    if (!(template.weekdays || []).includes(weekday) && !(template.weekdays || []).includes(weekday === 0 ? 7 : weekday)) continue;
    const windowStart = zonedLocalToUtc(iso, template.startTime);
    let windowEnd = zonedLocalToUtc(iso, template.endTime);
    if (windowEnd <= windowStart) windowEnd = new Date(windowEnd.getTime() + 86400000);
    created.push(await createVacation(user, {
      site_id: template.siteId,
      post_id: template.postId,
      starts_at: windowStart.toISOString(),
      ends_at: windowEnd.toISOString(),
      source: 'recurrent',
    }));
  }
  return { template, created, copied_clocking: false };
}

export async function duplicateWeek(user, body) {
  requireStaff(user);
  const from = new Date(body.from);
  const to = new Date(body.to);
  const source = await prisma.vacation.findMany({
    where: { companyId: user.companyId, startsAt: { gte: from, lt: new Date(from.getTime() + 7 * 86400000) } },
  });
  const created = [];
  for (const vacation of source) {
    const shift = to.getTime() - from.getTime();
    created.push(await createVacation(user, {
      site_id: vacation.siteId,
      post_id: vacation.postId,
      starts_at: new Date(vacation.startsAt.getTime() + shift).toISOString(),
      ends_at: new Date(vacation.endsAt.getTime() + shift).toISOString(),
      source: 'duplication',
      required_qualification: vacation.requiredQualification,
    }));
  }
  return { created, copied_clocking: false, copied_proofs: false };
}

async function loadConflictContext(companyId) {
  const policy = await policyOf(companyId);
  const [contracts, leaves, absences, qualifications, held, occupancies, unavailabilities] = await Promise.all([
    prisma.hrEmploymentContract.findMany({ where: { companyId, status: 'actif' } }),
    prisma.hrLeaveRequest.findMany({ where: { companyId, status: 'validee' } }),
    prisma.hrAbsenceRecord.findMany({ where: { companyId } }),
    prisma.qualification.findMany({ where: { companyId } }),
    prisma.agentQualification.findMany({ where: { companyId } }),
    prisma.hrAgentOccupancy.findMany({ where: { companyId, status: 'active' } }),
    prisma.hrAgentAvailability.findMany({ where: { companyId, kind: { in: ['indisponible', 'indisponibilite'] } } }),
  ]);
  const qualByCode = Object.fromEntries(qualifications.map((row) => [row.code, row]));
  return { policy, contracts, leaves, absences, qualByCode, held, occupancies, unavailabilities };
}

function evaluateConflicts(ctx, agentId, vacation, ignoreVacationId) {
  const findings = [];
  const start = new Date(vacation.startsAt || vacation.starts_at);
  const end = new Date(vacation.endsAt || vacation.ends_at);
  const duration = minutesBetween(start, end);
  const contract = ctx.contracts.find((row) => row.agentId === agentId && row.startsOn <= start && (!row.endsOn || row.endsOn >= start));
  if (!contract) findings.push({ level: 'blocage', code: 'contrat_inactif', message: 'Contrat inactif.' });
  if (ctx.leaves.some((row) => row.agentId === agentId && overlaps(start, end, row.startsAt, row.endsAt))) {
    findings.push({ level: 'blocage', code: 'agent_indisponible', message: 'Agent en congé validé.' });
  }
  if (ctx.absences.some((row) => row.agentId === agentId && overlaps(start, end, row.startsAt, row.endsAt || end))) {
    findings.push({ level: 'blocage', code: 'absence', message: 'Absence enregistrée.' });
  }
  if ((ctx.unavailabilities || []).some((row) => row.agentId === agentId && overlaps(start, end, row.startsAt, row.endsAt))) {
    findings.push({ level: 'blocage', code: 'agent_indisponible', message: 'Agent indisponible.' });
  }
  const required = vacation.requiredQualification || vacation.required_qualification;
  if (required) {
    const qual = ctx.qualByCode[required];
    const held = qual ? ctx.held.find((row) => row.agentId === agentId && row.qualificationId === qual.id) : null;
    if (!held) findings.push({ level: 'blocage', code: 'qualification_manquante', message: 'Qualification manquante.' });
    else if (held.expiresAt && held.expiresAt < start) findings.push({ level: 'blocage', code: 'qualification_expiree', message: 'Qualification expirée.' });
  }
  const occupancies = ctx.occupancies.filter((row) => row.agentId === agentId && (!ignoreVacationId || row.vacationId !== ignoreVacationId));
  if (occupancies.some((row) => overlaps(start, end, row.startsAt, row.endsAt))) {
    findings.push({ level: 'blocage', code: 'chevauchement', message: 'Chevauchement de vacations.' });
  }
  const previous = occupancies.filter((row) => row.endsAt <= start).sort((a, b) => b.endsAt - a.endsAt)[0];
  if (previous && minutesBetween(previous.endsAt, start) < ctx.policy.dailyRestMinutes) {
    findings.push({ level: 'blocage', code: 'repos_quotidien', message: 'Repos quotidien insuffisant selon L3131-1.', rule: 'L3131-1' });
  }
  const dailyMax = ctx.policy.derogation12h ? 720 : ctx.policy.dailyMaxMinutes;
  if (duration > dailyMax) {
    findings.push({
      level: duration > 600 && !ctx.policy.derogation12h ? 'blocage' : (duration > 720 ? 'blocage' : 'alerte'),
      code: 'duree_quotidienne',
      message: 'Une vacation de plus de 10 heures n’est pas automatiquement conforme.',
      rule: 'L3121-18/L3121-19',
    });
  }
  if (contract?.timeMode === 'temps_partiel' && duration > contract.weeklyMinutes) {
    findings.push({ level: 'alerte', code: 'temps_partiel', message: 'Vacation supérieure à la durée contractuelle de temps partiel. Règle à valider.' });
  }
  return { findings, load: occupancies.length };
}

export async function proposePlanning(user, body = {}) {
  requireStaff(user);
  const started = Date.now();
  const memBefore = process.memoryUsage().heapUsed;
  const vacations = await prisma.vacation.findMany({
    where: {
      companyId: user.companyId,
      cancelledAt: null,
      ...(body.from ? { startsAt: { gte: new Date(body.from) } } : {}),
      ...(body.to ? { startsAt: { lt: new Date(body.to) } } : {}),
    },
    include: { assignments: true },
    orderBy: { startsAt: 'asc' },
  });
  const agents = body.agents || (await prisma.agent.findMany({ where: { companyId: user.companyId } })).map((row) => row.id);
  const ctx = await loadConflictContext(user.companyId);
  const proposals = [];
  const uncovered = [];
  for (const vacation of vacations) {
    if (vacation.assignments.length >= vacation.requiredHeadcount) continue;
    const ranked = [];
    for (let i = 0; i < agents.length; i += 1) {
      const agentId = agents[i];
      const evaluated = evaluateConflicts(ctx, agentId, vacation);
      if (blocking(evaluated.findings).length) continue;
      ranked.push({
        agentId,
        score: evaluated.load,
        findings: evaluated.findings,
        explanation: 'Agent éligible, score = charge actuelle. Aucun critère discriminatoire.',
      });
      if (i % 200 === 0) await new Promise((resolve) => setImmediate(resolve));
    }
    ranked.sort((a, b) => a.score - b.score || a.agentId.localeCompare(b.agentId));
    if (!ranked.length) uncovered.push({ vacationId: vacation.id, reason: 'aucun_agent_eligible' });
    else proposals.push({ vacationId: vacation.id, proposal: ranked[0], alternatives: ranked.slice(1, 4), published: false });
  }
  return {
    proposals,
    uncovered,
    applied: false,
    published: false,
    elapsed_ms: Date.now() - started,
    memory_bytes: process.memoryUsage().heapUsed - memBefore,
    agents: agents.length,
    vacations: vacations.length,
    sites: new Set(vacations.map((row) => row.siteId)).size,
    posts: new Set(vacations.map((row) => row.postId)).size,
  };
}

export async function applyProposal(user, body) {
  requireStaff(user);
  if (body.published === true) throw new HrError('publication_separee', 'La publication reste distincte de la proposition.', 400);
  return assignVacation(user, body.vacation_id, { agent_id: body.agent_id });
}

export async function requestLeave(user, body) {
  requireCompany(user);
  const linked = isAgent(user) ? await resolveLinkedAgent(user) : null;
  const agentId = isStaff(user) ? body.agent_id : linked?.id;
  if (!agentId) throw new HrError('agent_requis', 'Agent requis.', 403);
  if (body.medical === true || body.diagnostic) throw new HrError('donnee_medicale', 'Aucun diagnostic médical n’est collecté.', 400);
  return prisma.hrLeaveRequest.create({
    data: {
      id: randomUUID(),
      companyId: user.companyId,
      agentId,
      kind: body.kind || 'conge',
      startsAt: new Date(body.starts_at),
      endsAt: new Date(body.ends_at),
      status: 'demandee',
      reason: body.reason || null,
      medical: false,
    },
  });
}

export async function decideLeave(user, id, body) {
  requireStaff(user);
  const row = await prisma.hrLeaveRequest.findFirst({ where: { companyId: user.companyId, id } });
  if (!row) throw new HrError('conge_introuvable', 'Demande introuvable.', 404);
  const status = body.status;
  if (!['validee', 'refusee', 'annulee'].includes(status)) throw new HrError('statut_interdit', 'Statut interdit.', 400);
  return prisma.hrLeaveRequest.update({ where: { id }, data: { status } });
}

export async function recordAbsence(user, body) {
  requireStaff(user);
  if (body.diagnostic) throw new HrError('donnee_medicale', 'Aucun diagnostic médical n’est collecté.', 400);
  return prisma.hrAbsenceRecord.create({
    data: {
      id: randomUUID(),
      companyId: user.companyId,
      agentId: body.agent_id,
      kind: body.kind || 'imprevue',
      startsAt: new Date(body.starts_at),
      endsAt: body.ends_at ? new Date(body.ends_at) : null,
      justified: Boolean(body.justified),
      sensitive: Boolean(body.sensitive),
    },
  });
}

export async function requestReplacement(user, body) {
  requireStaff(user);
  return prisma.hrReplacementRequest.create({
    data: {
      id: randomUUID(),
      companyId: user.companyId,
      vacationId: body.vacation_id,
      absentAgentId: body.absent_agent_id || null,
      reason: body.reason || 'poste_decouvert',
      status: 'demandee',
    },
  });
}

export async function eligibleReplacements(user, requestId) {
  requireStaff(user);
  const request = await prisma.hrReplacementRequest.findFirst({ where: { companyId: user.companyId, id: requestId } });
  if (!request) throw new HrError('remplacement_introuvable', 'Demande introuvable.', 404);
  const vacation = await prisma.vacation.findFirst({ where: { companyId: user.companyId, id: request.vacationId } });
  const agents = await prisma.agent.findMany({ where: { companyId: user.companyId } });
  const ranked = [];
  for (const agent of agents) {
    if (agent.id === request.absentAgentId) continue;
    const findings = await detectConflicts(user, { agentId: agent.id, vacation, ignoreVacationId: vacation.id });
    if (blocking(findings).length) continue;
    ranked.push({ agentId: agent.id, findings, explanation: 'Éligible selon contrat, qualification, repos et disponibilité.' });
  }
  return { request, ranked, confirmed: false };
}

export async function proposeReplacement(user, requestId, body) {
  requireStaff(user);
  const request = await prisma.hrReplacementRequest.update({
    where: { id: requestId },
    data: { status: 'proposee', proposedAgentId: body.agent_id },
  });
  return { request, confirmed: false };
}

export async function answerReplacement(user, requestId, body) {
  const linked = await resolveLinkedAgent(user);
  const request = await prisma.hrReplacementRequest.findFirst({ where: { companyId: user.companyId, id: requestId } });
  if (!request || request.proposedAgentId !== linked?.id) throw new HrError('remplacement_interdit', 'Proposition non destinée à cet agent.', 403);
  if (body.accept) {
    await assignVacation({ ...user, role: 'admin' }, request.vacationId, { agent_id: linked.id });
    return prisma.hrReplacementRequest.update({ where: { id: requestId }, data: { status: 'acceptee' } });
  }
  return prisma.hrReplacementRequest.update({ where: { id: requestId }, data: { status: 'refusee' } });
}

export async function buildTimesheet(user, body) {
  requireStaff(user);
  const sessions = await prisma.serviceSession.findMany({
    where: {
      companyId: user.companyId,
      agentId: body.agent_id,
      openedAt: { gte: new Date(body.period_start), lt: new Date(body.period_end) },
    },
    include: { pauses: true },
  });
  const vacations = await prisma.vacation.findMany({
    where: {
      companyId: user.companyId,
      startsAt: { gte: new Date(body.period_start), lt: new Date(body.period_end) },
      assignments: { some: { agentId: body.agent_id } },
    },
  });
  const policy = await policyOf(user.companyId);
  let actual = 0;
  for (const session of sessions) {
    if (!session.closedAt) continue;
    let minutes = minutesBetween(session.openedAt, session.closedAt);
    if (!policy.pausePaid) {
      for (const pause of session.pauses) {
        if (pause.endedAt) minutes -= minutesBetween(pause.startedAt, pause.endedAt);
      }
    }
    actual += Math.max(0, minutes);
  }
  const planned = vacations.reduce((sum, row) => sum + minutesBetween(row.startsAt, row.endsAt), 0);
  return prisma.hrTimesheet.create({
    data: {
      id: randomUUID(),
      companyId: user.companyId,
      agentId: body.agent_id,
      periodStart: new Date(body.period_start),
      periodEnd: new Date(body.period_end),
      status: 'brouillon',
      plannedMinutes: planned,
      actualMinutes: actual,
      validatedMinutes: 0,
    },
  });
}

export async function validateTimesheet(user, id) {
  requireStaff(user);
  const row = await prisma.hrTimesheet.findFirst({ where: { companyId: user.companyId, id } });
  if (!row) throw new HrError('feuille_introuvable', 'Feuille introuvable.', 404);
  return prisma.hrTimesheet.update({ where: { id }, data: { status: 'validee', validatedMinutes: row.actualMinutes } });
}

export async function correctTimesheet(user, id, body) {
  requireStaff(user);
  if (!body.reason) throw new HrError('motif_requis', 'Toute correction doit être motivée.', 400);
  const row = await prisma.hrTimesheet.findFirst({ where: { companyId: user.companyId, id } });
  if (!row) throw new HrError('feuille_introuvable', 'Feuille introuvable.', 404);
  return prisma.$transaction(async (tx) => {
    const updated = await tx.hrTimesheet.update({
      where: { id },
      data: { actualMinutes: Number(body.actual_minutes), status: 'corrigee' },
    });
    await tx.hrTimesheetCorrection.create({
      data: {
        id: randomUUID(),
        companyId: user.companyId,
        timesheetId: id,
        reason: body.reason,
        before: { actualMinutes: row.actualMinutes },
        after: { actualMinutes: updated.actualMinutes },
        actorId: user.sub,
      },
    });
    await audit(tx, user, 'hr.timesheet.correct', 'HrTimesheet', id, { reason: body.reason });
    return updated;
  });
}

export async function openPayroll(user, body) {
  requireAdmin(user);
  return prisma.hrPayrollPeriod.create({
    data: { id: randomUUID(), companyId: user.companyId, startsOn: new Date(body.starts_on), endsOn: new Date(body.ends_on), status: 'ouverte' },
  });
}

export async function computePayroll(user, periodId, { agentId, validatedOnly = false } = {}) {
  requireAdmin(user);
  const period = await prisma.hrPayrollPeriod.findFirst({ where: { companyId: user.companyId, id: periodId } });
  if (!period) throw new HrError('periode_introuvable', 'Période introuvable.', 404);
  if (period.status === 'cloturee' && validatedOnly) {
    throw new HrError('periode_cloturee', 'Une période clôturée ne se réécrit pas. Utiliser une régularisation.', 409);
  }
  const timesheets = await prisma.hrTimesheet.findMany({
    where: {
      companyId: user.companyId,
      agentId,
      periodStart: { gte: period.startsOn },
      periodEnd: { lte: period.endsOn },
      ...(validatedOnly ? { status: 'validee' } : {}),
    },
  });
  const variables = [];
  for (const sheet of timesheets) {
    const mid = new Date((sheet.periodStart.getTime() + sheet.periodEnd.getTime()) / 2);
    const rated = await rateAt(user.companyId, agentId, mid);
    const minutes = validatedOnly ? sheet.validatedMinutes : sheet.actualMinutes;
    const amount = moneyFromMinutes(minutes, rated?.rate || 0);
    const created = await prisma.hrPayrollVariable.create({
      data: {
        id: randomUUID(),
        companyId: user.companyId,
        periodId,
        agentId,
        code: 'heures_normales',
        quantity: minutes / 60,
        amountCents: amount,
        rateCents: rated?.rate || 0,
        ruleVersionId: rated?.contract?.id || null,
        source: { timesheetId: sheet.id, minutes, planned_not_used: true },
        status: validatedOnly ? 'valide' : 'previsionnel',
      },
    });
    variables.push(created);
  }
  return { period, variables, legal_payslip: false, dsn: false };
}

export async function closePayroll(user, periodId) {
  requireAdmin(user);
  return prisma.hrPayrollPeriod.update({
    where: { id: periodId },
    data: { status: 'cloturee', closedAt: new Date(), payslipClaim: false, dsnSent: false },
  });
}

export async function regularizePayroll(user, periodId, body) {
  requireAdmin(user);
  if (!body.reason) throw new HrError('motif_requis', 'Une régularisation exige un motif.', 400);
  const period = await prisma.hrPayrollPeriod.findFirst({ where: { companyId: user.companyId, id: periodId } });
  if (!period) throw new HrError('periode_introuvable', 'Période introuvable.', 404);
  return prisma.hrPayrollVariable.create({
    data: {
      id: randomUUID(),
      companyId: user.companyId,
      periodId,
      agentId: body.agent_id,
      code: 'regularisation',
      quantity: Number(body.quantity || 0),
      amountCents: Number(body.amount_cents || 0),
      source: { reason: body.reason, previous_period_closed: period.status === 'cloturee' },
      status: 'regularisation',
    },
  });
}

export async function exportPayroll(user, periodId, body = {}) {
  requireAdmin(user);
  if (body.real_send === true) throw new HrError('envoi_reel', 'Aucune transmission réelle vers un logiciel de paie.', 400);
  const variables = await prisma.hrPayrollVariable.findMany({ where: { companyId: user.companyId, periodId } });
  const mapping = body.mapping || { matricule: 'agent_id', code: 'code', quantity: 'quantity', amount: 'amount_cents' };
  const header = 'matricule,code,quantity,amount_cents,period_id';
  const lines = variables.map((row) => `${row.agentId},${row.code},${row.quantity},${row.amountCents},${periodId}`);
  const csv = [header, ...lines].join('\n');
  const format = body.format || 'csv';
  const xlsx = format === 'xlsx'
    ? buildXlsx([['matricule', 'code', 'quantity', 'amount_cents', 'period_id'], ...variables.map((row) => [row.agentId, row.code, String(row.quantity), String(row.amountCents), periodId])])
    : null;
  const exported = await prisma.hrPayrollExport.create({
    data: { id: randomUUID(), companyId: user.companyId, periodId, format, mapping, realSend: false },
  });
  return { export: exported, csv, xlsx: xlsx ? xlsx.toString('base64') : null, silae: false, real_send: false };
}

export async function estimateCost(user, body) {
  requireAdmin(user);
  const rate = await prisma.hrCostRate.create({
    data: {
      id: randomUUID(),
      companyId: user.companyId,
      agentId: body.agent_id || null,
      hourlyCostCents: Number(body.hourly_cost_cents),
      chargesRate: body.charges_rate || 0,
      estimated: true,
      effectiveFrom: new Date(body.effective_from || Date.now()),
    },
  });
  return { rate, accounting_actual: false, lot10: false };
}

export async function disableRule(user, code) {
  requireAdmin(user);
  const rule = await prisma.hrLaborRuleVersion.findFirst({ where: { companyId: user.companyId, code } });
  if (rule && cannotDisable(rule)) {
    throw new HrError('regle_imperative', 'Une règle impérative vérifiée ne peut pas être désactivée par un paramètre.', 409);
  }
  throw new HrError('regle_introuvable', 'Règle introuvable ou non désactivable.', 404);
}

export async function listRules(user) {
  requireCompany(user);
  await ensureRules(user.companyId);
  const stored = await prisma.hrLaborRuleVersion.findMany({ where: { companyId: user.companyId } });
  return { stored, catalog: catalog() };
}

export async function hrClientPortal(user) {
  requireCompany(user);
  if (!isClient(user) && !isStaff(user)) throw new HrError('portail_interdit', 'Portail non autorisé.', 403);
  const vacations = await prisma.vacation.findMany({
    where: { companyId: user.companyId, planningStatus: { in: ['publie', 'modifie_apres_publication'] } },
    include: { assignments: true },
  });
  return {
    vacations: vacations.map((row) => ({
      id: row.id,
      siteId: row.siteId,
      postId: row.postId,
      startsAt: row.startsAt,
      endsAt: row.endsAt,
      covered: row.assignments.length >= row.requiredHeadcount,
    })),
    salary: undefined,
    contracts: undefined,
    medical: undefined,
    pti: undefined,
  };
}

export async function mobileHrBootstrap(user) {
  requireCompany(user);
  const linked = await resolveLinkedAgent(user);
  if (!linked) throw new HrError('agent_requis', 'Agent requis.', 403);
  const assignments = await prisma.vacationAssignment.findMany({ where: { companyId: user.companyId, agentId: linked.id } });
  const vacations = await prisma.vacation.findMany({
    where: { companyId: user.companyId, id: { in: assignments.map((row) => row.vacationId) }, planningStatus: { in: ['publie', 'modifie_apres_publication'] } },
  });
  const trainings = await prisma.hrTrainingRecord.findMany({ where: { companyId: user.companyId, agentId: linked.id } });
  const timesheets = await prisma.hrTimesheet.findMany({ where: { companyId: user.companyId, agentId: linked.id } });
  return { vacations, trainings, timesheets, others_hidden: true, sos_unchanged: true };
}

export async function listTimesheets(user) {
  requireCompany(user);
  if (isClient(user)) throw new HrError('rh_interdit', 'Le client ne consulte pas les feuilles d’heures individuelles.', 403);
  if (isAgent(user) && !isStaff(user)) {
    const linked = await resolveLinkedAgent(user);
    return prisma.hrTimesheet.findMany({ where: { companyId: user.companyId, agentId: linked.id } });
  }
  requireStaff(user);
  return prisma.hrTimesheet.findMany({ where: { companyId: user.companyId } });
}

export async function listReplacements(user) {
  requireStaff(user);
  return prisma.hrReplacementRequest.findMany({ where: { companyId: user.companyId }, orderBy: { createdAt: 'desc' } });
}

export async function recordAvailability(user, body) {
  requireCompany(user);
  const linked = isAgent(user) ? await resolveLinkedAgent(user) : null;
  const agentId = isStaff(user) ? body.agent_id : linked?.id;
  if (!agentId) throw new HrError('agent_requis', 'Agent requis.', 403);
  return prisma.hrAgentAvailability.create({
    data: {
      id: randomUUID(),
      companyId: user.companyId,
      agentId,
      startsAt: new Date(body.starts_at),
      endsAt: new Date(body.ends_at),
      kind: body.kind || 'indisponible',
    },
  });
}

export async function listLeaves(user) {
  requireCompany(user);
  if (isAgent(user) && !isStaff(user)) {
    const linked = await resolveLinkedAgent(user);
    return prisma.hrLeaveRequest.findMany({ where: { companyId: user.companyId, agentId: linked.id } });
  }
  requireStaff(user);
  return prisma.hrLeaveRequest.findMany({ where: { companyId: user.companyId } });
}
