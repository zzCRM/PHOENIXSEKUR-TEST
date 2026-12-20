import { randomUUID } from 'node:crypto';
import { prisma, getEntityDelegate, toApiRecord } from './prisma.js';
import { writeAuditEvent } from './auditEvent.js';
import { resolveClockingPolicy } from './clockingPolicy.js';
import { verifyClockingProofs } from './clockingProofs.js';
import { evaluateSchedule, plannedWindow } from './clockingTime.js';
import { assertLocalTestDatabase } from './localDbGuard.js';

export const ACTIVE_STATUSES = ['pending', 'derogation_pending', 'open', 'paused'];

export class ClockingError extends Error {
  constructor(code, message, status = 400, details = undefined) {
    super(message);
    this.code = code;
    this.status = status;
    this.details = details;
  }
}

function emailOf(user) {
  return String(user?.email || '').toLowerCase();
}

function isActiveAgent(record) {
  const status = String(record.status || record.statut || 'actif').toLowerCase();
  return !['inactif', 'archive', 'archived', 'suspendu'].includes(status);
}

export async function resolveLinkedAgent(user) {
  if (!user?.companyId) throw new ClockingError('societe_requise', 'Société requise.', 403);
  const rows = await getEntityDelegate('Agent').findMany({ where: { companyId: user.companyId } });
  const records = rows.map(toApiRecord);
  const byUser = records.filter((agent) => agent.user_id && agent.user_id === user.sub);
  const byEmail = records.filter((agent) => String(agent.email || '').toLowerCase() === emailOf(user));
  const matches = byUser.length ? byUser : byEmail;
  if (!matches.length) throw new ClockingError('fiche_absente', 'Aucune fiche agent liée à cet utilisateur.', 403);
  if (matches.length > 1) throw new ClockingError('fiche_ambigue', 'Plusieurs fiches agent correspondent à cet utilisateur.', 409);
  if (!isActiveAgent(matches[0])) throw new ClockingError('agent_inactif', 'La fiche agent n’est pas active.', 403);
  return matches[0];
}

async function loadSite(companyId, siteId) {
  if (!siteId) return null;
  const row = await getEntityDelegate('Site').findUnique({ where: { id: String(siteId) } });
  if (!row || row.companyId !== companyId) return null;
  return toApiRecord(row);
}

async function loadMission(companyId, missionId) {
  if (!missionId) return null;
  const row = await getEntityDelegate('Mission').findUnique({ where: { id: String(missionId) } });
  if (!row || row.companyId !== companyId) return null;
  return toApiRecord(row);
}

function agentAssignedToSite(agent, site) {
  const siteIds = new Set([...(agent.site_ids || []), ...(site.agent_ids || [])]);
  return siteIds.has(site.id) || (site.agent_ids || []).includes(agent.id) || (agent.site_ids || []).includes(site.id);
}

function agencyAllowed(agent, site, mission) {
  const required = site.agency_id || mission?.agency_id || null;
  if (!required) return true;
  const allowed = new Set([agent.agency_id, ...(agent.agency_ids || [])].filter(Boolean));
  return allowed.has(required);
}

async function loadPolicies(companyId, siteId, postId) {
  const sitePolicy = siteId
    ? await prisma.sitePolicy.findUnique({ where: { companyId_siteId: { companyId, siteId } } })
    : null;
  const postPolicy = postId
    ? await prisma.postPolicy.findUnique({ where: { companyId_postId: { companyId, postId } } })
    : null;
  return {
    sitePolicy: sitePolicy?.payload || {},
    postPolicy: postPolicy?.payload || {},
  };
}

async function findStoredPhoto(companyId, actorId, photoUrl) {
  if (!photoUrl) return null;
  const key = String(photoUrl).replace(/^\/uploads\//, '');
  return prisma.storedFile.findFirst({
    where: {
      companyId,
      OR: [{ storageKey: key }, { storageKey: { endsWith: key.split('/').pop() } }],
      uploadedById: actorId,
    },
  });
}

async function historicalOpenBlock(companyId, agentId) {
  const rows = await getEntityDelegate('PriseDeService').findMany({ where: { companyId } });
  return rows.map(toApiRecord).find((record) => {
    if (record.session_id) return false;
    if (record.agent_id !== agentId) return false;
    return !record.heure_fin && !record.ended_at && record.status !== 'termine' && record.status !== 'closed' && record.statut !== 'termine';
  }) || null;
}

function parisStamp(value) {
  if (!value) return { date: null, time: null };
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return { date: null, time: null };
  const bag = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Paris',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(date).map((part) => [part.type, part.value]));
  return { date: `${bag.year}-${bag.month}-${bag.day}`, time: `${bag.hour}:${bag.minute}` };
}

function projectionData(session, extra = {}) {
  const confirmed = session.status === 'open' || session.status === 'paused';
  const opened = parisStamp(session.openedAt);
  const closed = parisStamp(session.closedAt);
  return {
    session_id: session.id,
    agent_id: session.agentId,
    site_id: session.siteId,
    mission_id: session.missionId,
    post_id: session.postId,
    status: session.status === 'closed' ? 'termine' : confirmed ? 'en_service' : session.status,
    clocking_status: session.status,
    pause_started_at: extra.pauseStartedAt || null,
    pause_started_time: extra.pauseStartedAt ? parisStamp(extra.pauseStartedAt).time : null,
    refusal_reason: session.refusalReason || null,
    date: opened.date,
    actual_start: opened.time,
    actual_end: closed.time,
    started_at: session.openedAt?.toISOString?.() || session.openedAt,
    ended_at: session.closedAt?.toISOString?.() || session.closedAt || null,
    policy_version: session.policyVersion,
    ...extra.fields,
  };
}

async function writeProjection(tx, session, extra = {}) {
  const existing = await tx.priseDeService.findUnique({ where: { id: session.id } });
  const data = { ...(existing?.data && typeof existing.data === 'object' ? existing.data : {}), ...projectionData(session, extra) };
  await tx.priseDeService.upsert({
    where: { id: session.id },
    update: { companyId: session.companyId, data },
    create: { id: session.id, companyId: session.companyId, data },
  });
}

async function audit(tx, user, action, session, extra = {}) {
  if (process.env.PHOENIX_TEST_FAIL_AUDIT === '1') {
    assertLocalTestDatabase();
    throw new ClockingError('audit_impossible', 'Audit critique impossible.', 500);
  }
  await writeAuditEvent(tx, {
    companyId: session.companyId,
    actorId: user.sub,
    actorEmail: user.email,
    action,
    targetType: 'ServiceSession',
    targetId: session.id,
    reason: extra.reason || session.refusalReason || null,
    after: {
      agentId: session.agentId,
      siteId: session.siteId,
      postId: session.postId,
      vacationId: session.vacationId,
      status: session.status,
      policyVersion: session.policyVersion,
      result: extra.result || session.status,
      proofs: extra.proofs || [],
    },
  });
}

async function replayOrStore(tx, { companyId, actorId, operation, key, sessionId, response }) {
  if (!key) throw new ClockingError('idempotence_requise', 'Clé d’idempotence requise.', 400);
  const existing = await tx.clockingIdempotency.findUnique({
    where: {
      companyId_actorId_operation_idempotencyKey: {
        companyId,
        actorId,
        operation,
        idempotencyKey: key,
      },
    },
  });
  if (existing) return existing.response;
  await tx.clockingIdempotency.create({
    data: {
      id: randomUUID(),
      companyId,
      actorId,
      operation,
      idempotencyKey: key,
      sessionId: sessionId || null,
      response,
    },
  });
  return null;
}

function publicSession(session, extra = {}) {
  return {
    id: session.id,
    status: session.status,
    confirmed: session.status === 'open' || session.status === 'paused',
    agent_id: session.agentId,
    site_id: session.siteId,
    post_id: session.postId,
    vacation_id: session.vacationId,
    mission_id: session.missionId,
    refusal_reason: session.refusalReason,
    policy_version: session.policyVersion,
    opened_at: session.openedAt,
    closed_at: session.closedAt,
    pause_started_at: extra.pauseStartedAt || null,
  };
}

async function loadSession(companyId, id) {
  const session = await prisma.serviceSession.findUnique({ where: { id } });
  if (!session || session.companyId !== companyId) throw new ClockingError('session_introuvable', 'Service introuvable.', 404);
  return session;
}

export async function prepareStart(user, body = {}) {
  const agent = await resolveLinkedAgent(user);
  if (body.agent_id && body.agent_id !== agent.id) {
    throw new ClockingError('agent_non_rattache', 'L’identifiant agent ne correspond pas à l’utilisateur authentifié.', 403);
  }
  return { agent };
}

export async function startService(user, body = {}) {
  const { agent } = await prepareStart(user, body);
  const companyId = user.companyId;
  const site = await loadSite(companyId, body.site_id);
  if (!site) throw new ClockingError('site_non_autorise', 'Site non autorisé.', 403);
  if (!agentAssignedToSite(agent, site) && user.role === 'agent') {
    throw new ClockingError('site_non_autorise', 'Site non autorisé pour cet agent.', 403);
  }

  const mission = await loadMission(companyId, body.mission_id);
  if (body.mission_id && !mission) {
    throw new ClockingError('vacation_inexistante', 'Vacation inexistante.', 404);
  }

  let vacation = null;
  if (body.vacation_id) {
    vacation = await prisma.vacation.findUnique({
      where: { id: String(body.vacation_id) },
      include: { assignments: true },
    });
    if (!vacation || vacation.companyId !== companyId) {
      throw new ClockingError('vacation_inexistante', 'Vacation inexistante.', 404);
    }
    if (vacation.siteId !== site.id) {
      throw new ClockingError('site_non_autorise', 'Le site ne correspond pas à la vacation.', 403);
    }
    const assigned = (vacation.assignments || []).some((row) => row.agentId === agent.id);
    if (!assigned) {
      throw new ClockingError('agent_non_affecte', 'Agent non affecté à cette vacation.', 403);
    }
  }

  let post = null;
  const postId = body.post_id || vacation?.postId || null;
  if (postId) {
    post = await prisma.securityPost.findUnique({ where: { id: String(postId) } });
    if (!post || post.companyId !== companyId || post.siteId !== site.id) {
      throw new ClockingError('poste_non_autorise', 'Poste non autorisé.', 403);
    }
  }
  if (vacation && post && vacation.postId !== post.id) {
    throw new ClockingError('poste_non_autorise', 'Le poste ne correspond pas à la vacation.', 403);
  }

  if (!agencyAllowed(agent, site, mission)) {
    throw new ClockingError('agence_non_autorisee', 'Agence non autorisée.', 403);
  }

  const policies = await loadPolicies(companyId, site.id, post?.id);
  const policy = resolveClockingPolicy({ site, ...policies });
  if (policy.vacationRequired && !policy.freeMode && !mission && !vacation) {
    throw new ClockingError('vacation_obligatoire', 'Une vacation est obligatoire.', 400);
  }
  if (mission) {
    const assigned = [mission.agent_id, ...(mission.agent_ids || [])].filter(Boolean);
    if (assigned.length && !assigned.includes(agent.id)) {
      throw new ClockingError('agent_non_affecte', 'Agent non affecté à cette vacation.', 403);
    }
    if (mission.site_id && mission.site_id !== site.id) {
      throw new ClockingError('site_non_autorise', 'Le site ne correspond pas à la vacation.', 403);
    }
  }

  if (policy.qualifications?.length) {
    const held = await prisma.agentQualification.findMany({
      where: { companyId, agentId: agent.id },
      include: {},
    });
    const now = new Date();
    for (const required of policy.qualifications) {
      const row = held.find((item) => item.qualificationId === required);
      if (!row) throw new ClockingError('qualification_manquante', 'Qualification exigée manquante.', 403);
      if (row.expiresAt && row.expiresAt < now) throw new ClockingError('qualification_expiree', 'Qualification expirée.', 403);
    }
  }

  if (vacation || (mission && !mission.unplanned)) {
    const window = vacation
      ? plannedWindow({ startsAt: vacation.startsAt, endsAt: vacation.endsAt })
      : plannedWindow({
        date: mission.date,
        startTime: mission.start_time,
        endTime: mission.end_time,
      });
    const schedule = evaluateSchedule({
      window,
      earlyToleranceMinutes: policy.earlyToleranceMinutes,
      lateThresholdMinutes: policy.lateThresholdMinutes,
    });
    if (!schedule.ok && schedule.code === 'prise_trop_anticipee') {
      throw new ClockingError(schedule.code, schedule.reason, 403);
    }
    if (!schedule.ok) throw new ClockingError(schedule.code, schedule.reason, 403);
    if (schedule.late && body.request_derogation !== true) {
      throw new ClockingError('retard', 'Retard au-delà du seuil autorisé. Une dérogation est requise.', 403);
    }
  }

  const historical = await historicalOpenBlock(companyId, agent.id);
  if (historical) {
    throw new ClockingError('service_historique_ouvert', 'Un ancien service ouvert doit être traité avant toute nouvelle prise.', 409);
  }

  const storedFile = await findStoredPhoto(companyId, user.sub, body.photo_url);
  const proofCheck = verifyClockingProofs({ policy, site, proofs: body, storedFile, moment: 'start' });
  if (!proofCheck.ok) throw new ClockingError(proofCheck.code, proofCheck.reason, 403);

  const offline = body.offline === true;
  if (offline && !policy.offlinePendingAllowed) {
    throw new ClockingError('hors_connexion_interdit', 'Une demande hors connexion n’est pas autorisée.', 403);
  }
  if (body.request_derogation === true) {
    if (!policy.derogationAllowed) throw new ClockingError('derogation_interdite', 'Dérogation interdite par la politique.', 403);
    if (!String(body.reason || '').trim()) throw new ClockingError('motif_requis', 'Une dérogation exige un motif.', 400);
  }

  const status = offline ? 'pending' : body.request_derogation === true ? 'derogation_pending' : 'open';
  const sessionId = randomUUID();

  try {
    return await prisma.$transaction(async (tx) => {
      const replay = await replayOrStore(tx, {
        companyId,
        actorId: user.sub,
        operation: 'start',
        key: body.idempotency_key,
        sessionId,
        response: {},
      });
      if (replay) return replay;

      const session = await tx.serviceSession.create({
        data: {
          id: sessionId,
          companyId,
          agentId: agent.id,
          vacationId: vacation?.id || null,
          siteId: site.id,
          postId: post?.id || null,
          agencyId: site.agency_id || agent.agency_id || null,
          missionId: mission?.id || vacation?.missionId || null,
          actorUserId: user.sub,
          status,
          policySnapshot: policy,
          policyVersion: policy.version,
          refusalReason: null,
          capturedAt: body.captured_at ? new Date(body.captured_at) : null,
        },
      });
      for (const proof of proofCheck.verified) {
        await tx.serviceProof.create({
          data: {
            id: randomUUID(),
            companyId,
            sessionId: session.id,
            kind: proof.kind,
            capturedAt: body.captured_at ? new Date(body.captured_at) : new Date(),
            payload: { result: proof.result },
          },
        });
      }
      await writeProjection(tx, session, { fields: { site_name: site.name || null } });
      await audit(tx, user, offline ? 'clocking_pending' : status === 'derogation_pending' ? 'clocking_derogation_requested' : 'clocking_start', session, {
        result: status,
        proofs: proofCheck.verified,
        reason: body.reason || null,
      });
      const response = publicSession(session);
      await tx.clockingIdempotency.update({
        where: {
          companyId_actorId_operation_idempotencyKey: {
            companyId,
            actorId: user.sub,
            operation: 'start',
            idempotencyKey: body.idempotency_key,
          },
        },
        data: { sessionId: session.id, response },
      });
      return response;
    });
  } catch (err) {
    if (err?.code === 'P2002') throw new ClockingError('service_deja_actif', 'Un service actif existe déjà pour cet agent.', 409);
    throw err;
  }
}

async function transition(user, sessionId, operation, body, mutator) {
  const companyId = user.companyId;
  const agent = user.role === 'agent' || user.role === 'user' || user.role === 'collaborateur'
    ? await resolveLinkedAgent(user)
    : null;
  return prisma.$transaction(async (tx) => {
    const replay = await replayOrStore(tx, {
      companyId,
      actorId: user.sub,
      operation,
      key: body.idempotency_key,
      sessionId,
      response: {},
    });
    if (replay) return replay;
    const session = await tx.serviceSession.findUnique({ where: { id: sessionId } });
    if (!session || session.companyId !== companyId) throw new ClockingError('session_introuvable', 'Service introuvable.', 404);
    if (agent && session.agentId !== agent.id) throw new ClockingError('acces_refuse', 'Ce service n’appartient pas à cet agent.', 403);
    const updated = await mutator(tx, session);
    const response = publicSession(updated.session, updated.extra || {});
    await tx.clockingIdempotency.update({
      where: {
        companyId_actorId_operation_idempotencyKey: {
          companyId,
          actorId: user.sub,
          operation,
          idempotencyKey: body.idempotency_key,
        },
      },
      data: { sessionId: updated.session.id, response },
    });
    return response;
  });
}

export async function startPause(user, sessionId, body = {}) {
  return transition(user, sessionId, 'pause_start', body, async (tx, session) => {
    if (session.status !== 'open') throw new ClockingError('transition_interdite', 'Une pause ne peut commencer que sur un service ouvert.', 409);
    const policy = session.policySnapshot || {};
    if (policy.pauseAllowed === false) throw new ClockingError('pause_interdite', 'Les pauses sont interdites par la politique.', 403);
    const pause = await tx.servicePause.create({
      data: { id: randomUUID(), companyId: session.companyId, sessionId: session.id },
    });
    const updated = await tx.serviceSession.update({ where: { id: session.id }, data: { status: 'paused' } });
    await writeProjection(tx, updated, { pauseStartedAt: pause.startedAt.toISOString() });
    await audit(tx, user, 'clocking_pause_start', updated, { result: 'paused' });
    return { session: updated, extra: { pauseStartedAt: pause.startedAt.toISOString() } };
  });
}

export async function endPause(user, sessionId, body = {}) {
  return transition(user, sessionId, 'pause_end', body, async (tx, session) => {
    if (session.status !== 'paused') throw new ClockingError('transition_interdite', 'Aucune pause en cours.', 409);
    const pause = await tx.servicePause.findFirst({
      where: { companyId: session.companyId, sessionId: session.id, endedAt: null },
    });
    if (!pause) throw new ClockingError('transition_interdite', 'Aucune pause ouverte.', 409);
    await tx.servicePause.update({ where: { id: pause.id }, data: { endedAt: new Date() } });
    const updated = await tx.serviceSession.update({ where: { id: session.id }, data: { status: 'open' } });
    await writeProjection(tx, updated, { pauseStartedAt: null });
    await audit(tx, user, 'clocking_pause_end', updated, { result: 'open' });
    return { session: updated };
  });
}

export async function endService(user, sessionId, body = {}) {
  return transition(user, sessionId, 'end', body, async (tx, session) => {
    if (session.status === 'closed') return { session };
    if (session.status === 'paused') throw new ClockingError('fin_pendant_pause', 'Terminez la pause avant de clôturer le service.', 409);
    if (session.status !== 'open') throw new ClockingError('transition_interdite', 'Seul un service ouvert peut être clôturé.', 409);
    const site = await loadSite(session.companyId, session.siteId);
    const policy = session.policySnapshot || {};
    const storedFile = await findStoredPhoto(session.companyId, user.sub, body.photo_url);
    const proofCheck = verifyClockingProofs({ policy, site: site || {}, proofs: body, storedFile, moment: 'end' });
    if (!proofCheck.ok) throw new ClockingError(proofCheck.code, proofCheck.reason, 403);
    const updated = await tx.serviceSession.update({
      where: { id: session.id },
      data: { status: 'closed', closedAt: new Date() },
    });
    await writeProjection(tx, updated);
    await audit(tx, user, 'clocking_end', updated, { result: 'closed', proofs: proofCheck.verified });
    return { session: updated };
  });
}

export async function requestDerogation(user, sessionId, body = {}) {
  if (!String(body.reason || '').trim()) throw new ClockingError('motif_requis', 'Une dérogation exige un motif.', 400);
  return transition(user, sessionId, 'derogation', body, async (tx, session) => {
    if (!['pending', 'refused', 'derogation_pending'].includes(session.status) && session.status !== 'open') {
      throw new ClockingError('transition_interdite', 'Dérogation impossible dans cet état.', 409);
    }
    const policy = session.policySnapshot || {};
    if (policy.derogationAllowed === false) throw new ClockingError('derogation_interdite', 'Dérogation interdite.', 403);
    const updated = await tx.serviceSession.update({
      where: { id: session.id },
      data: { status: 'derogation_pending', refusalReason: String(body.reason).trim() },
    });
    await writeProjection(tx, updated);
    await audit(tx, user, 'clocking_derogation_requested', updated, { result: 'derogation_pending', reason: body.reason });
    return { session: updated };
  });
}

export async function decideDerogation(user, sessionId, body = {}) {
  if (!['admin', 'supervisor', 'superadmin'].includes(user.role)) {
    throw new ClockingError('derogation_non_habilitee', 'Seul un responsable autorisé peut valider une dérogation.', 403);
  }
  if (user.role === 'supervisor') {
    const agent = await resolveLinkedAgent(user).catch(() => null);
    if (!agent) throw new ClockingError('fiche_absente', 'Superviseur sans fiche métier.', 403);
  }
  const decision = body.decision === 'refuse' ? 'refuse' : 'approve';
  if (!String(body.reason || '').trim()) throw new ClockingError('motif_requis', 'Un motif est requis.', 400);
  return transition(user, sessionId, 'derogation_decide', body, async (tx, session) => {
    if (session.status !== 'derogation_pending') throw new ClockingError('transition_interdite', 'Aucune dérogation en attente.', 409);
    const updated = await tx.serviceSession.update({
      where: { id: session.id },
      data: {
        status: decision === 'approve' ? 'open' : 'refused',
        refusalReason: decision === 'approve' ? null : String(body.reason).trim(),
        openedAt: decision === 'approve' ? new Date() : session.openedAt,
      },
    });
    await writeProjection(tx, updated);
    await audit(tx, user, decision === 'approve' ? 'clocking_derogation_approved' : 'clocking_derogation_refused', updated, {
      result: updated.status,
      reason: body.reason,
    });
    return { session: updated };
  });
}

export async function correctService(user, sessionId, body = {}) {
  if (!['admin', 'supervisor', 'superadmin'].includes(user.role)) {
    throw new ClockingError('correction_non_habilitee', 'Correction réservée à un responsable.', 403);
  }
  if (!String(body.reason || '').trim()) throw new ClockingError('motif_requis', 'Une correction exige un motif.', 400);
  return transition(user, sessionId, 'correction', body, async (tx, session) => {
    await tx.serviceCorrection.create({
      data: {
        id: randomUUID(),
        companyId: session.companyId,
        sessionId: session.id,
        targetType: 'ServiceSession',
        targetId: session.id,
        authorId: user.sub,
        reason: String(body.reason).trim(),
      },
    });
    await audit(tx, user, 'clocking_correction', session, { result: session.status, reason: body.reason });
    return { session };
  });
}

export async function currentService(user) {
  const agent = await resolveLinkedAgent(user);
  const session = await prisma.serviceSession.findFirst({
    where: { companyId: user.companyId, agentId: agent.id, status: { in: ACTIVE_STATUSES } },
    orderBy: { openedAt: 'desc' },
  });
  if (!session) return null;
  const pause = session.status === 'paused'
    ? await prisma.servicePause.findFirst({ where: { companyId: session.companyId, sessionId: session.id, endedAt: null } })
    : null;
  return publicSession(session, { pauseStartedAt: pause?.startedAt?.toISOString() || null });
}

// Passation future : une session clôturée reste consultable et n’est jamais rouverte.
// Un module ultérieur pourra référencer closedSessionId sans modifier cet état.

export { loadSession };
