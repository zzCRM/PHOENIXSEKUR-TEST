import { randomUUID } from 'node:crypto';
import { prisma, getEntityDelegate, toApiRecord } from './prisma.js';
import { writeAuditEvent } from './auditEvent.js';
import { resolveClockingPolicy } from './clockingPolicy.js';
import { verifyClockingProofs } from './clockingProofs.js';
import { consumeChallenge, issueChallenge } from './proofChallenge.js';
import { evaluateSchedule, plannedWindow } from './clockingTime.js';
import { assertLocalTestDatabase } from './localDbGuard.js';
import { recordAutomaticEvent } from './logbookService.js';
import { missingRequiredAcknowledgements } from './instructionService.js';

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
  const link = await prisma.agentUserLink.findUnique({
    where: { companyId_userId: { companyId: user.companyId, userId: user.sub } },
  });
  const rows = await getEntityDelegate('Agent').findMany({ where: { companyId: user.companyId } });
  const records = rows.map(toApiRecord);
  let matches = [];
  if (link) {
    matches = records.filter((agent) => agent.id === link.agentId);
  } else {
    matches = records.filter((agent) => agent.user_id && agent.user_id === user.sub);
  }
  if (!matches.length) {
    const byEmail = records.filter((agent) => String(agent.email || '').toLowerCase() === emailOf(user));
    if (byEmail.length === 1 && !byEmail[0].user_id) {
      const agent = byEmail[0];
      await prisma.agentUserLink.create({
        data: {
          id: randomUUID(),
          companyId: user.companyId,
          userId: user.sub,
          agentId: agent.id,
          linkedBy: user.sub,
        },
      }).catch(() => null);
      const row = await getEntityDelegate('Agent').findUnique({ where: { id: agent.id } });
      if (row) {
        await getEntityDelegate('Agent').update({
          where: { id: agent.id },
          data: { data: { ...(row.data || {}), user_id: user.sub } },
        });
      }
      matches = [{ ...agent, user_id: user.sub }];
    } else if (byEmail.length > 1) {
      throw new ClockingError('fiche_ambigue', 'Plusieurs fiches agent correspondent à cet utilisateur.', 409);
    }
  }
  if (!matches.length) throw new ClockingError('fiche_absente', 'Aucune fiche agent liée à cet utilisateur.', 403);
  if (matches.length > 1) throw new ClockingError('fiche_ambigue', 'Plusieurs fiches agent correspondent à cet utilisateur.', 409);
  if (!isActiveAgent(matches[0])) throw new ClockingError('agent_inactif', 'La fiche agent n’est pas active.', 403);
  return matches[0];
}

export async function expireDuePendingSessions(companyId = null, agentId = null) {
  const now = new Date();
  const expired = await prisma.serviceSession.findMany({
    where: {
      ...(companyId ? { companyId } : {}),
      ...(agentId ? { agentId } : {}),
      status: { in: ['pending', 'derogation_pending'] },
      pendingExpiresAt: { lte: now },
    },
  });
  for (const session of expired) {
    await prisma.$transaction(async (tx) => {
      const updated = await tx.serviceSession.update({
        where: { id: session.id },
        data: { status: 'refused', refusalReason: 'Demande expirée.' },
      });
      await writeProjection(tx, updated);
      await writeAuditEvent(tx, {
        companyId: session.companyId,
        actorId: session.actorUserId,
        action: 'clocking_pending_expired',
        targetType: 'ServiceSession',
        targetId: session.id,
        reason: 'Demande expirée.',
        after: { status: 'refused', policyVersion: session.policyVersion },
      });
    });
  }
  return { expired: expired.length };
}

async function expirePendingSessions(companyId, agentId) {
  return expireDuePendingSessions(companyId, agentId);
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

  await expirePendingSessions(companyId, agent.id);

  const historical = await historicalOpenBlock(companyId, agent.id);
  if (historical) {
    const regularized = await prisma.historicalRegularization.findUnique({
      where: { companyId_priseId: { companyId, priseId: historical.id } },
    });
    if (!regularized) {
      throw new ClockingError('service_historique_ouvert', 'Un ancien service ouvert doit être traité avant toute nouvelle prise.', 409);
    }
  }

  if (policy.valid === false) {
    throw new ClockingError('politique_invalide', (policy.validationErrors || []).join(' ') || 'Politique invalide.', 403);
  }
  if (policy.requireInstructionAck) {
    const missing = await missingRequiredAcknowledgements(companyId, agent.id, site.id, post?.id);
    if (missing.length) {
      throw new ClockingError('consigne_non_lue', 'Une consigne obligatoire n’a pas d’accusé de lecture serveur.', 403);
    }
  }

  const storedFile = await findStoredPhoto(companyId, user.sub, body.photo_url);
  if (body.photo_url && storedFile && storedFile.uploadedById !== user.sub) {
    throw new ClockingError('preuve_personnelle_interdite', 'Un administrateur ne peut pas créer une preuve de présence personnelle fictive.', 403);
  }
  const geofence = await prisma.siteGeofence.findUnique({
    where: { companyId_siteId: { companyId, siteId: site.id } },
  });
  const previousPoint = await prisma.serviceGpsPoint.findFirst({
    where: { companyId, agentId: agent.id },
    orderBy: { capturedAt: 'desc' },
  });
  const proofCheck = await verifyClockingProofs({
    policy,
    site,
    proofs: body,
    storedFile,
    moment: 'start',
    companyId,
    postId: post?.id,
    geofence,
    previousPoint,
  });
  const derogationRequested = body.request_derogation === true;
  if (derogationRequested) {
    if (!policy.derogationAllowed) throw new ClockingError('derogation_interdite', 'Dérogation interdite par la politique.', 403);
    if (!String(body.reason || '').trim()) throw new ClockingError('motif_requis', 'Une dérogation exige un motif.', 400);
  }
  if (!proofCheck.ok && !derogationRequested) {
    throw new ClockingError(proofCheck.code, proofCheck.reason, 403, proofCheck.gps || undefined);
  }

  const offline = body.offline === true;
  if (offline && !policy.offlinePendingAllowed) {
    throw new ClockingError('hors_connexion_interdit', 'Une demande hors connexion n’est pas autorisée.', 403);
  }

  const status = offline ? 'pending' : derogationRequested || !proofCheck.ok ? 'derogation_pending' : 'open';
  const sessionId = randomUUID();
  const pendingExpiresAt = status === 'pending' || status === 'derogation_pending'
    ? new Date(Date.now() + (policy.pendingTtlMinutes || 30) * 60 * 1000)
    : null;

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

      if (policy.requireNonce || policy.requireAntiReplay) {
        const consumed = await consumeChallenge(tx, {
          challengeId: body.challenge_id,
          nonce: body.nonce,
          companyId,
          userId: user.sub,
          agentId: agent.id,
          siteId: site.id,
          postId: post?.id || null,
          operation: 'start',
          policyVersion: policy.version,
        });
        if (!consumed.ok) throw new ClockingError(consumed.code, consumed.reason, 403);
      }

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
          refusalReason: !proofCheck.ok ? proofCheck.reason : null,
          capturedAt: body.captured_at ? new Date(body.captured_at) : null,
          pendingExpiresAt,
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
            payload: { result: proof.result, assurance: proof.details?.assurance || null },
            sha256: proof.details?.sha256 || null,
            challengeId: body.challenge_id || null,
          },
        });
      }
      if (proofCheck.verified.some((proof) => proof.kind === 'qr' && proof.details?.credential?.id)) {
        const qr = proofCheck.verified.find((proof) => proof.kind === 'qr');
        await tx.siteQrUsage.create({
          data: {
            id: randomUUID(),
            companyId,
            credentialId: qr.details.credential.id,
            sessionId: session.id,
            actorId: user.sub,
          },
        });
      }
      await writeProjection(tx, session, { fields: { site_name: site.name || null } });
      await audit(tx, user, offline ? 'clocking_pending' : status === 'derogation_pending' ? 'clocking_derogation_requested' : 'clocking_start', session, {
        result: status,
        proofs: proofCheck.verified,
        reason: body.reason || null,
      });
      if (status === 'open') {
        await recordAutomaticEvent(tx, user, {
          sourceKey: `clocking:${session.id}:start`,
          category: 'debut_service',
          description: 'Prise de service',
          agentId: agent.id,
          siteId: site.id,
          postId: post?.id || null,
          sessionId: session.id,
          sourceType: 'ServiceSession',
          sourceId: session.id,
        });
      }
      if (status === 'derogation_pending') {
        await recordAutomaticEvent(tx, user, {
          sourceKey: `clocking:${session.id}:derogation`,
          category: 'derogation',
          description: body.reason || 'Dérogation demandée',
          agentId: agent.id,
          siteId: site.id,
          sessionId: session.id,
          sourceType: 'ServiceSession',
          sourceId: session.id,
        });
      }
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
    await recordAutomaticEvent(tx, user, {
      sourceKey: `clocking:${updated.id}:pause:${pause.id}`,
      category: 'debut_pause',
      description: 'Début de pause',
      agentId: updated.agentId,
      siteId: updated.siteId,
      sessionId: updated.id,
      sourceType: 'ServicePause',
      sourceId: pause.id,
    });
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
    await recordAutomaticEvent(tx, user, {
      sourceKey: `clocking:${updated.id}:resume:${pause.id}`,
      category: 'reprise_service',
      description: 'Reprise de service',
      agentId: updated.agentId,
      siteId: updated.siteId,
      sessionId: updated.id,
      sourceType: 'ServicePause',
      sourceId: pause.id,
    });
    return { session: updated };
  });
}

export async function endService(user, sessionId, body = {}) {
  return transition(user, sessionId, 'end', body, async (tx, session) => {
    if (session.status === 'closed') return { session };
    if (session.status === 'paused') throw new ClockingError('fin_pendant_pause', 'Terminez la pause avant de clôturer le service.', 409);
    if (session.status !== 'open') throw new ClockingError('transition_interdite', 'Seul un service ouvert peut être clôturé.', 409);
    const linked = await resolveLinkedAgent(user).catch(() => null);
    const personal = linked && linked.id === session.agentId;
    if (!personal) {
      throw new ClockingError('preuve_personnelle_interdite', 'Une fin de service personnelle ne peut pas être simulée par un autre acteur.', 403);
    }
    const site = await loadSite(session.companyId, session.siteId);
    const policy = session.policySnapshot || {};
    const storedFile = await findStoredPhoto(session.companyId, user.sub, body.photo_url);
    const geofence = session.siteId
      ? await prisma.siteGeofence.findUnique({ where: { companyId_siteId: { companyId: session.companyId, siteId: session.siteId } } })
      : null;
    const proofCheck = await verifyClockingProofs({
      policy,
      site: site || {},
      proofs: body,
      storedFile,
      moment: 'end',
      companyId: session.companyId,
      postId: session.postId,
      geofence,
    });
    if (!proofCheck.ok) throw new ClockingError(proofCheck.code, proofCheck.reason, 403);
    if ((policy.requireNonce || policy.requireAntiReplay) && (policy.endGpsRequired || policy.endNfcRequired || policy.endQrRequired || policy.endPhotoRequired)) {
      const consumed = await consumeChallenge(tx, {
        challengeId: body.challenge_id,
        nonce: body.nonce,
        companyId: session.companyId,
        userId: user.sub,
        agentId: session.agentId,
        siteId: session.siteId,
        postId: session.postId || null,
        operation: 'end',
        policyVersion: session.policyVersion,
      });
      if (!consumed.ok) throw new ClockingError(consumed.code, consumed.reason, 403);
    }
    const updated = await tx.serviceSession.update({
      where: { id: session.id },
      data: { status: 'closed', closedAt: new Date() },
    });
    await writeProjection(tx, updated);
    await audit(tx, user, 'clocking_end', updated, { result: 'closed', proofs: proofCheck.verified });
    await recordAutomaticEvent(tx, user, {
      sourceKey: `clocking:${updated.id}:end`,
      category: 'fin_service',
      description: 'Fin de service',
      agentId: updated.agentId,
      siteId: updated.siteId,
      sessionId: updated.id,
      sourceType: 'ServiceSession',
      sourceId: updated.id,
    });
    const { noteWorkSessionEnded } = await import('./ptiEngine.js');
    const pti = await noteWorkSessionEnded(updated.companyId, updated.agentId);
    return { session: updated, pti };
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
    await recordAutomaticEvent(tx, user, {
      sourceKey: `clocking:${session.id}:correction:${body.idempotency_key || body.reason}`,
      category: 'correction',
      description: String(body.reason).trim(),
      agentId: session.agentId,
      siteId: session.siteId,
      sessionId: session.id,
      sourceType: 'ServiceSession',
      sourceId: session.id,
    });
    return { session };
  });
}

export async function prepareChallenge(user, body = {}) {
  const { agent } = await prepareStart(user, body);
  const site = await loadSite(user.companyId, body.site_id);
  if (!site) throw new ClockingError('site_non_autorise', 'Site non autorisé.', 403);
  const policies = await loadPolicies(user.companyId, site.id, body.post_id);
  const policy = resolveClockingPolicy({ site, ...policies });
  if (policy.valid === false) throw new ClockingError('politique_invalide', (policy.validationErrors || []).join(' '), 403);
  return issueChallenge({
    companyId: user.companyId,
    userId: user.sub,
    agentId: agent.id,
    siteId: site.id,
    postId: body.post_id || null,
    vacationId: body.vacation_id || body.mission_id || null,
    operation: body.operation === 'end' ? 'end' : 'start',
    policyVersion: policy.version,
    ttlSeconds: policy.challengeTtlSeconds || 300,
  });
}

export async function extendService(user, sessionId, body = {}) {
  if (!String(body.reason || '').trim()) throw new ClockingError('motif_requis', 'Une prolongation exige un motif.', 400);
  if (!body.planned_end_at) throw new ClockingError('heure_requise', 'Une heure prévisionnelle est requise.', 400);
  return transition(user, sessionId, 'extend', body, async (tx, session) => {
    if (!['open', 'paused'].includes(session.status)) {
      throw new ClockingError('transition_interdite', 'Seul un service en cours peut être prolongé.', 409);
    }
    const plannedEndAt = new Date(body.planned_end_at);
    if (Number.isNaN(plannedEndAt.getTime())) throw new ClockingError('heure_requise', 'Heure prévisionnelle invalide.', 400);
    await tx.serviceExtension.create({
      data: {
        id: randomUUID(),
        companyId: session.companyId,
        sessionId: session.id,
        authorId: user.sub,
        reason: String(body.reason).trim(),
        plannedEndAt,
      },
    });
    const updated = await tx.serviceSession.update({
      where: { id: session.id },
      data: { plannedEndAt },
    });
    await writeProjection(tx, updated, { fields: { prolongation_motif: String(body.reason).trim(), planned_end_at: plannedEndAt.toISOString() } });
    await audit(tx, user, 'clocking_extend', updated, { result: updated.status, reason: body.reason });
    await recordAutomaticEvent(tx, user, {
      sourceKey: `clocking:${updated.id}:extend:${plannedEndAt.toISOString()}`,
      category: 'prolongation',
      description: String(body.reason).trim(),
      agentId: updated.agentId,
      siteId: updated.siteId,
      sessionId: updated.id,
      sourceType: 'ServiceSession',
      sourceId: updated.id,
    });
    return { session: updated };
  });
}

export async function cancelPending(user, sessionId, body = {}) {
  return transition(user, sessionId, 'cancel', body, async (tx, session) => {
    if (!['pending', 'derogation_pending'].includes(session.status)) {
      throw new ClockingError('transition_interdite', 'Seule une demande en attente peut être annulée.', 409);
    }
    const updated = await tx.serviceSession.update({
      where: { id: session.id },
      data: { status: 'refused', refusalReason: String(body.reason || 'Demande annulée.') },
    });
    await writeProjection(tx, updated);
    await audit(tx, user, 'clocking_cancel', updated, { result: 'refused', reason: body.reason || 'annulation' });
    return { session: updated };
  });
}

export async function regularizeHistorical(user, priseId, body = {}) {
  if (!['admin', 'supervisor', 'superadmin'].includes(user.role)) {
    throw new ClockingError('regularisation_non_habilitee', 'Régularisation réservée à un responsable.', 403);
  }
  if (!String(body.reason || '').trim()) throw new ClockingError('motif_requis', 'Une régularisation exige un motif.', 400);
  const row = await prisma.priseDeService.findUnique({ where: { id: String(priseId) } });
  if (!row || row.companyId !== user.companyId) throw new ClockingError('service_introuvable', 'Service historique introuvable.', 404);
  const record = toApiRecord(row);
  if (record.session_id) throw new ClockingError('deja_moteur', 'Ce service relève déjà du moteur.', 409);
  return prisma.$transaction(async (tx) => {
    await tx.historicalRegularization.create({
      data: {
        id: randomUUID(),
        companyId: user.companyId,
        priseId: row.id,
        authorId: user.sub,
        reason: String(body.reason).trim(),
      },
    });
    await tx.priseDeService.update({
      where: { id: row.id },
      data: {
        data: {
          ...(row.data || {}),
          status: 'termine',
          statut: 'termine',
          regularized: true,
          regularization_reason: String(body.reason).trim(),
        },
      },
    });
    await writeAuditEvent(tx, {
      companyId: user.companyId,
      actorId: user.sub,
      actorEmail: user.email,
      action: 'clocking_historical_regularize',
      targetType: 'PriseDeService',
      targetId: row.id,
      reason: body.reason,
      after: { priseId: row.id, agent_id: record.agent_id || null },
    });
    return { id: row.id, regularized: true };
  });
}

export async function closeServiceAdministratively(user, sessionId, body = {}) {
  if (!['admin', 'supervisor', 'superadmin'].includes(user.role)) {
    throw new ClockingError('correction_non_habilitee', 'Clôture administrative réservée à un responsable.', 403);
  }
  if (!String(body.reason || '').trim()) throw new ClockingError('motif_requis', 'Une clôture administrative exige un motif.', 400);
  return transition(user, sessionId, 'admin_close', body, async (tx, session) => {
    if (session.status === 'closed') return { session };
    const updated = await tx.serviceSession.update({
      where: { id: session.id },
      data: { status: 'closed', closedAt: new Date(), refusalReason: String(body.reason).trim() },
    });
    await writeProjection(tx, updated);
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
    await audit(tx, user, 'clocking_admin_close', updated, { result: 'closed', reason: body.reason });
    await recordAutomaticEvent(tx, user, {
      sourceKey: `clocking:${session.id}:admin-close`,
      category: 'correction',
      description: `Clôture administrative : ${String(body.reason).trim()}`,
      agentId: session.agentId,
      siteId: session.siteId,
      sessionId: session.id,
      sourceType: 'ServiceSession',
      sourceId: session.id,
    });
    const { noteWorkSessionEnded } = await import('./ptiEngine.js');
    const pti = await noteWorkSessionEnded(updated.companyId, updated.agentId);
    return { session: updated, closed_administratively: true, pti };
  });
}

export async function currentService(user) {
  const agent = await resolveLinkedAgent(user);
  await expirePendingSessions(user.companyId, agent.id);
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

// Passation lot 8 : une session clôturée reste consultable et n’est jamais rouverte.
// Le moteur d’exploitation référence closedSessionId sans modifier les horaires réels.
// Une absence de passation ne bloque jamais une alerte SOS.

export { loadSession };
