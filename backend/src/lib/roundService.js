import { randomUUID } from 'node:crypto';
import { prisma, toApiRecord } from './prisma.js';
import { writeAuditEvent } from './auditEvent.js';
import { resolveLinkedAgent } from './clockingService.js';
import { verifyGpsProof } from './proofGps.js';
import { verifyNfcProof } from './proofNfc.js';
import { verifyQrProof } from './proofQr.js';
import { inspectPhotoFile } from './proofPhoto.js';
import { recordAutomaticEvent, LogbookError } from './logbookService.js';
import { nfcTagsMatch } from '../../../shared/pointeaux.js';

export class RoundError extends Error {
  constructor(code, message, status = 400) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

const STAFF = new Set(['admin', 'supervisor', 'superadmin']);
const ACTIVE = ['en_cours', 'suspendue'];

function isAgent(user) {
  return user.role === 'agent' || user.role === 'user' || user.role === 'collaborateur';
}

async function audit(tx, user, action, run, extra = {}) {
  if (process.env.PHOENIX_TEST_FAIL_AUDIT === '1') throw new RoundError('audit_echec', 'Échec d’audit.', 500);
  await writeAuditEvent(tx, {
    companyId: user.companyId,
    actorId: user.sub,
    action,
    targetType: 'RoundRun',
    targetId: run.id,
    reason: extra.reason || null,
    after: extra.after || { status: run.status },
  });
}

async function replayOrStore(tx, { companyId, actorId, operation, key, runId, response }) {
  if (!key) throw new RoundError('idempotence_requise', 'Une clé d’idempotence est requise.', 400);
  const existing = await tx.roundIdempotency.findUnique({
    where: { companyId_actorId_operation_idempotencyKey: { companyId, actorId, operation, idempotencyKey: key } },
  });
  if (existing) {
    if (existing.response && existing.response.id) return existing.response;
    throw new RoundError('operation_en_cours', 'Cette opération est déjà en cours.', 409);
  }
  await tx.roundIdempotency.create({
    data: { id: randomUUID(), companyId, actorId, operation, idempotencyKey: key, runId, response },
  });
  return null;
}

async function readIdempotent(companyId, actorId, operation, key) {
  if (!key) throw new RoundError('idempotence_requise', 'Une clé d’idempotence est requise.', 400);
  const existing = await prisma.roundIdempotency.findUnique({
    where: { companyId_actorId_operation_idempotencyKey: { companyId, actorId, operation, idempotencyKey: key } },
  });
  if (existing?.response?.id) return existing.response;
  return null;
}

function publicRun(run, extra = {}) {
  return {
    id: run.id,
    status: run.status,
    agent_id: run.agentId,
    site_id: run.siteId,
    template_id: run.templateId,
    template_version: run.templateVersion,
    session_id: run.sessionId,
    started_at: run.startedAt,
    ended_at: run.endedAt,
    rules: run.rulesSnapshot,
    complete: run.status === 'terminee',
    ...extra,
  };
}

async function projectExecution(tx, run, status) {
  await tx.rondeExecution.upsert({
    where: { id: run.id },
    create: {
      id: run.id,
      companyId: run.companyId,
      data: {
        company_id: run.companyId,
        ronde_id: run.templateId,
        site_id: run.siteId,
        agent_id: run.agentId,
        status,
        started_at: run.startedAt,
        ended_at: run.endedAt,
      },
    },
    update: {
      data: {
        company_id: run.companyId,
        ronde_id: run.templateId,
        site_id: run.siteId,
        agent_id: run.agentId,
        status,
        started_at: run.startedAt,
        ended_at: run.endedAt,
      },
    },
  });
}

export async function createTemplate(user, body = {}) {
  if (!STAFF.has(user.role)) throw new RoundError('modele_interdit', 'Création de modèle réservée aux responsables.', 403);
  if (!body.site_id || !body.name) throw new RoundError('modele_invalide', 'Site et nom requis.', 400);
  const site = await prisma.site.findUnique({ where: { id: String(body.site_id) } });
  if (!site || site.companyId !== user.companyId) throw new RoundError('site_autre_societe', 'Site introuvable dans cette société.', 403);
  const rules = normalizeRules(body);
  return prisma.$transaction(async (tx) => {
    const template = await tx.roundTemplate.create({
      data: {
        id: randomUUID(),
        companyId: user.companyId,
        siteId: String(body.site_id),
        postId: body.post_id || null,
        name: String(body.name),
        currentVersion: 1,
      },
    });
    const version = await tx.roundTemplateVersion.create({
      data: {
        id: randomUUID(),
        companyId: user.companyId,
        templateId: template.id,
        version: 1,
        rules,
        createdBy: user.sub,
      },
    });
    const checkpoints = Array.isArray(body.checkpoints) ? body.checkpoints : [];
    for (const [index, checkpoint] of checkpoints.entries()) {
      await tx.roundCheckpoint.create({
        data: {
          id: randomUUID(),
          companyId: user.companyId,
          versionId: version.id,
          pointeauId: checkpoint.pointeau_id || null,
          name: checkpoint.name || `Point ${index + 1}`,
          required: checkpoint.required !== false,
          sequence: checkpoint.sequence || index + 1,
          rules: checkpoint.rules || {},
        },
      });
    }
    return { ...template, rules, version: 1 };
  });
}

function normalizeRules(body = {}) {
  const rules = {
    free: body.free === true || body.type === 'libre',
    planned: body.planned === true,
    mandatory: body.mandatory === true,
    optional: body.optional === true,
    fixedTime: body.fixed_time === true,
    window: body.window === true,
    recurring: body.recurring === true,
    random: body.random === true,
    ordered: body.ordered === true,
    directed: body.directed === true,
    direction: body.direction || 'forward',
    requireService: body.require_service !== false,
    allowSkip: body.allow_skip === true,
    allowSuspend: body.allow_suspend !== false,
    minDurationSeconds: Number(body.min_duration_seconds || 0),
    maxDurationSeconds: Number(body.max_duration_seconds || 0),
    nfcRequired: body.nfc_required === true,
    qrRequired: body.qr_required === true,
    gpsRequired: body.gps_required === true,
    photoRequired: body.photo_required === true,
    startsAt: body.starts_at || null,
    endsAt: body.ends_at || null,
  };
  if (rules.mandatory && rules.optional) throw new RoundError('regles_contradictoires', 'Une ronde ne peut pas être obligatoire et facultative.', 400);
  if (rules.fixedTime && rules.window) throw new RoundError('regles_contradictoires', 'Horaire fixe et fenêtre horaire sont incompatibles.', 400);
  if (rules.random) rules.randomNotice = 'Une ronde aléatoire n’est pas réellement imprévisible si l’agent connaît déjà toutes ses affectations.';
  return rules;
}

export async function publishTemplateVersion(user, templateId, body = {}) {
  if (!STAFF.has(user.role)) throw new RoundError('modele_interdit', 'Version réservée aux responsables.', 403);
  const template = await prisma.roundTemplate.findUnique({ where: { id: templateId } });
  if (!template || template.companyId !== user.companyId) throw new RoundError('introuvable', 'Modèle introuvable.', 404);
  const rules = normalizeRules({ ...body, site_id: template.siteId, name: template.name });
  return prisma.$transaction(async (tx) => {
    const versionNumber = template.currentVersion + 1;
    const version = await tx.roundTemplateVersion.create({
      data: {
        id: randomUUID(),
        companyId: user.companyId,
        templateId: template.id,
        version: versionNumber,
        rules,
        createdBy: user.sub,
      },
    });
    for (const [index, checkpoint] of (body.checkpoints || []).entries()) {
      await tx.roundCheckpoint.create({
        data: {
          id: randomUUID(),
          companyId: user.companyId,
          versionId: version.id,
          pointeauId: checkpoint.pointeau_id || null,
          name: checkpoint.name || `Point ${index + 1}`,
          required: checkpoint.required !== false,
          sequence: checkpoint.sequence || index + 1,
          rules: checkpoint.rules || {},
        },
      });
    }
    await tx.roundTemplate.update({ where: { id: template.id }, data: { currentVersion: versionNumber } });
    return { templateId: template.id, version: versionNumber };
  });
}

export async function scheduleRound(user, body = {}) {
  if (!STAFF.has(user.role)) throw new RoundError('planning_interdit', 'Planification réservée aux responsables.', 403);
  const template = await prisma.roundTemplate.findUnique({ where: { id: String(body.template_id) } });
  if (!template || template.companyId !== user.companyId) throw new RoundError('introuvable', 'Modèle introuvable.', 404);
  const siteId = String(body.site_id || template.siteId);
  if (siteId !== template.siteId) throw new RoundError('site_incompatible', 'Le modèle n’appartient pas à ce site.', 409);
  const now = new Date();
  const startsAt = body.starts_at ? new Date(body.starts_at) : now;
  const status = startsAt > now ? 'planifiee' : 'disponible';
  return prisma.roundSchedule.create({
    data: {
      id: randomUUID(),
      companyId: user.companyId,
      templateId: template.id,
      siteId,
      kind: body.kind || 'planifiee',
      startsAt,
      endsAt: body.ends_at ? new Date(body.ends_at) : null,
      recurrence: body.recurrence || null,
      status,
    },
  });
}

export async function listSchedules(user) {
  const rows = await prisma.roundSchedule.findMany({
    where: { companyId: user.companyId },
    orderBy: { startsAt: 'asc' },
    take: 200,
  });
  const now = new Date();
  return rows.map((row) => ({
    ...row,
    status: row.endsAt && row.endsAt < now ? 'expiree' : (row.startsAt && row.startsAt > now ? 'planifiee' : 'disponible'),
  }));
}

export async function assignRound(user, body = {}) {
  if (!STAFF.has(user.role)) throw new RoundError('affectation_interdite', 'Affectation réservée aux responsables.', 403);
  const template = await prisma.roundTemplate.findUnique({ where: { id: String(body.template_id) } });
  if (!template || template.companyId !== user.companyId) throw new RoundError('introuvable', 'Modèle introuvable.', 404);
  const agent = await prisma.agent.findUnique({ where: { id: String(body.agent_id) } });
  if (!agent || agent.companyId !== user.companyId) throw new RoundError('agent_autre_societe', 'Agent introuvable dans cette société.', 403);
  return prisma.roundAssignment.create({
    data: {
      id: randomUUID(),
      companyId: user.companyId,
      scheduleId: body.schedule_id || null,
      templateId: template.id,
      agentId: agent.id,
      assignedBy: user.sub,
    },
  });
}

async function loadTemplateSnapshot(companyId, templateId) {
  const template = await prisma.roundTemplate.findUnique({ where: { id: templateId } });
  if (!template || template.companyId !== companyId) throw new RoundError('introuvable', 'Modèle introuvable.', 404);
  const version = await prisma.roundTemplateVersion.findUnique({
    where: { templateId_version: { templateId: template.id, version: template.currentVersion } },
  });
  const checkpoints = await prisma.roundCheckpoint.findMany({
    where: { versionId: version.id },
    orderBy: { sequence: 'asc' },
  });
  return { template, version, checkpoints, rules: version.rules };
}

export async function startRound(user, body = {}) {
  const agent = await resolveLinkedAgent(user);
  const key = body.idempotency_key;
  return prisma.$transaction(async (tx) => {
    const replay = await replayOrStore(tx, {
      companyId: user.companyId,
      actorId: user.sub,
      operation: 'start',
      key,
      runId: null,
      response: {},
    });
    if (replay) return { ...replay, replayed: true };

    let snapshot;
    if (body.free === true || body.type === 'libre') {
      snapshot = {
        template: null,
        version: null,
        checkpoints: [],
        rules: normalizeRules({ free: true, require_service: body.require_service, site_id: body.site_id }),
      };
    } else {
      snapshot = await loadTemplateSnapshot(user.companyId, String(body.template_id));
    }
    const rules = snapshot.rules;
    if (rules.requireService !== false) {
      const session = await tx.serviceSession.findFirst({
        where: { companyId: user.companyId, agentId: agent.id, status: { in: ['open', 'paused'] } },
      });
      if (!session) throw new RoundError('service_requis', 'Une ronde exige un service actif.', 409);
      body.session_id = session.id;
      body.site_id = body.site_id || session.siteId;
    }
    if (body.site_id && snapshot.template && snapshot.template.siteId !== body.site_id) {
      throw new RoundError('site_incompatible', 'Le modèle n’appartient pas à ce site.', 409);
    }
    if (rules.planned || rules.mandatory) {
      const assignment = await tx.roundAssignment.findFirst({
        where: { companyId: user.companyId, templateId: snapshot.template.id, agentId: agent.id },
      });
      if (!assignment) throw new RoundError('affectation_requise', 'Cette ronde n’est pas affectée à cet agent.', 403);
    }
    const now = new Date();
    if (rules.startsAt && now < new Date(rules.startsAt)) throw new RoundError('trop_tot', 'Ronde pas encore disponible.', 409);
    if (rules.endsAt && now > new Date(rules.endsAt)) throw new RoundError('trop_tard', 'Fenêtre de ronde expirée.', 409);

    const run = await tx.roundRun.create({
      data: {
        id: randomUUID(),
        companyId: user.companyId,
        templateId: snapshot.template?.id || null,
        templateVersion: snapshot.version?.version || null,
        scheduleId: body.schedule_id || null,
        assignmentId: body.assignment_id || null,
        sessionId: body.session_id || null,
        agentId: agent.id,
        siteId: body.site_id || snapshot.template?.siteId || null,
        postId: snapshot.template?.postId || null,
        status: 'en_cours',
        rulesSnapshot: { ...rules, checkpoints: snapshot.checkpoints },
        startedAt: now,
      },
    });
    await projectExecution(tx, run, 'en_cours');
    await recordAutomaticEvent(tx, user, {
      sourceKey: `round:${run.id}:start`,
      category: 'debut_ronde',
      description: 'Début de ronde',
      agentId: agent.id,
      siteId: run.siteId,
      sessionId: run.sessionId,
      sourceType: 'RoundRun',
      sourceId: run.id,
    });
    await audit(tx, user, 'round_start', run);
    const response = publicRun(run);
    await tx.roundIdempotency.update({
      where: { companyId_actorId_operation_idempotencyKey: { companyId: user.companyId, actorId: user.sub, operation: 'start', idempotencyKey: key } },
      data: { runId: run.id, response },
    });
    return response;
  }).catch((err) => {
    if (err?.code === 'P2002') throw new RoundError('ronde_deja_active', 'Une ronde est déjà en cours pour cet agent.', 409);
    throw err;
  });
}

async function loadRunForAgent(user, runId) {
  const run = await prisma.roundRun.findUnique({ where: { id: runId } });
  if (!run || run.companyId !== user.companyId) throw new RoundError('introuvable', 'Ronde introuvable.', 404);
  if (isAgent(user)) {
    const agent = await resolveLinkedAgent(user);
    if (run.agentId !== agent.id) throw new RoundError('acces_refuse', 'Cette ronde n’appartient pas à cet agent.', 403);
  }
  return run;
}

async function verifyCheckpointProofs({ companyId, site, checkpoint, rules, proofs }) {
  const pointRules = { ...rules, ...(checkpoint.rules || {}) };
  if (proofs.nfc_source === 'manual') throw new RoundError('preuve_nfc_manuelle', 'La saisie manuelle NFC n’est pas un scan.', 403);
  if (checkpoint.pointeauId) {
    const pointeau = await prisma.pointeau.findUnique({ where: { id: checkpoint.pointeauId } });
    if (!pointeau || pointeau.companyId !== companyId) throw new RoundError('pointeau_autre_societe', 'Pointeau d’une autre société.', 403);
    if (pointeau.status !== 'actif') throw new RoundError('pointeau_revoque', 'Pointeau désactivé ou révoqué.', 403);
    if (site && pointeau.siteId !== site.id) throw new RoundError('pointeau_autre_site', 'Pointeau d’un autre site.', 403);
    if (pointRules.nfcRequired || pointeau.tagKey) {
      if (!proofs.nfc_tag_id || !nfcTagsMatch(pointeau.tagKey, proofs.nfc_tag_id)) {
        throw new RoundError('preuve_nfc_invalide', 'Badge NFC incorrect.', 403);
      }
    }
  } else if (pointRules.nfcRequired) {
    const nfc = await verifyNfcProof({ companyId, site, postId: null, proofs, moment: 'start' });
    if (!nfc.ok) throw new RoundError(nfc.code, nfc.reason, 403);
  }
  if (pointRules.qrRequired) {
    const qr = await verifyQrProof({ companyId, siteId: site.id, postId: null, token: proofs.qr_code });
    if (!qr.ok) throw new RoundError(qr.code, qr.reason, 403);
  }
  if (pointRules.gpsRequired) {
    const gps = verifyGpsProof({
      policy: { gpsRequired: true, geofenceRequired: true, blockOutsideGeofence: true, gpsMaxAgeSeconds: 120, gpsMaxAccuracyM: 50, requireFreshProof: true, gpsRadiusM: pointRules.gpsRadiusM || 50 },
      site,
      proofs,
    });
    if (!gps.ok) throw new RoundError(gps.code, gps.reason, 403);
  }
  if (pointRules.photoRequired) {
    if (!proofs.photo_file) throw new RoundError('preuve_photo_absente', 'Photo obligatoire absente.', 403);
    const inspected = inspectPhotoFile(proofs.photo_file);
    if (!inspected.ok) throw new RoundError(inspected.code, inspected.reason, 403);
    const reused = await prisma.serviceProof.findFirst({ where: { companyId, sha256: inspected.sha256 } });
    const reusedScan = await prisma.roundScan.findFirst({ where: { companyId, proofs: { path: ['sha256'], equals: inspected.sha256 } } });
    if ((reused || reusedScan) && pointRules.allowProofReuse !== true) {
      throw new RoundError('preuve_rejouee', 'Cette preuve a déjà été utilisée.', 403);
    }
    proofs.sha256 = inspected.sha256;
  }
}

export async function scanCheckpoint(user, runId, body = {}) {
  const run = await loadRunForAgent(user, runId);
  const rules = run.rulesSnapshot || {};
  const checkpoints = rules.checkpoints || [];
  const checkpoint = checkpoints.find((item) => item.id === body.checkpoint_id || item.pointeauId === body.pointeau_id);
  const replayed = await readIdempotent(
    user.companyId,
    user.sub,
    `scan:${run.id}:${checkpoint?.id || 'libre'}`,
    body.idempotency_key,
  );
  if (replayed) return { ...replayed, replayed: true };
  if (run.status !== 'en_cours') throw new RoundError('transition_interdite', 'La ronde n’est pas en cours.', 409);
  if (!checkpoint && !rules.free) throw new RoundError('pointeau_hors_ronde', 'Pointeau hors de cette ronde.', 403);

  if (body.skip === true) {
    if (!rules.allowSkip) throw new RoundError('saut_interdit', 'Le saut de pointeau n’est pas autorisé.', 403);
    if (!String(body.skip_reason || '').trim()) throw new RoundError('motif_requis', 'Un saut exige un motif.', 400);
  }

  const existingScans = await prisma.roundScan.findMany({ where: { companyId: run.companyId, runId: run.id } });
  if (rules.directed && checkpoint) {
    const sequence = rules.direction === 'reverse' ? [...checkpoints].reverse() : checkpoints;
    const remaining = sequence.find((item) => !existingScans.some((scan) => scan.checkpointId === item.id));
    if (remaining && remaining.id !== checkpoint.id) throw new RoundError('sens_impose', 'Le sens de passage est imposé.', 409);
  }
  if (rules.ordered && checkpoint) {
    const next = checkpoints.find((item) => !existingScans.some((scan) => scan.checkpointId === item.id));
    if (next && next.id !== checkpoint.id) throw new RoundError('ordre_impose', 'L’ordre des pointeaux est imposé.', 409);
  }

  const siteRow = run.siteId ? await prisma.site.findUnique({ where: { id: run.siteId } }) : null;
  const site = siteRow ? toApiRecord(siteRow) : null;
  if (body.skip !== true) {
    await verifyCheckpointProofs({
      companyId: run.companyId,
      site: site || {},
      checkpoint: checkpoint || {},
      rules,
      proofs: body,
    });
  }

  const key = body.idempotency_key;
  return prisma.$transaction(async (tx) => {
    const replay = await replayOrStore(tx, {
      companyId: user.companyId,
      actorId: user.sub,
      operation: `scan:${run.id}:${checkpoint?.id || 'libre'}`,
      key,
      runId: run.id,
      response: {},
    });
    if (replay) return { ...replay, replayed: true };
    const scan = await tx.roundScan.create({
      data: {
        id: randomUUID(),
        companyId: run.companyId,
        runId: run.id,
        checkpointId: checkpoint?.id || null,
        pointeauId: checkpoint?.pointeauId || body.pointeau_id || null,
        status: body.skip ? 'saute' : 'valide',
        proofs: {
          nfc_tag_id: body.nfc_tag_id || null,
          qr_code: body.qr_code ? 'present' : null,
          sha256: body.sha256 || null,
          latitude: body.latitude || null,
          longitude: body.longitude || null,
        },
        capturedAt: body.captured_at ? new Date(body.captured_at) : new Date(),
        skipReason: body.skip_reason || null,
      },
    });
    if (body.skip) {
      await recordAutomaticEvent(tx, user, {
        sourceKey: `round:${run.id}:skip:${checkpoint?.id}`,
        category: 'pointeau_non_valide',
        description: body.skip_reason,
        agentId: run.agentId,
        siteId: run.siteId,
        sourceType: 'RoundScan',
        sourceId: scan.id,
      });
    }
    await audit(tx, user, 'round_scan', run, { after: { scan: scan.id, status: scan.status } });
    const response = { id: scan.id, status: scan.status, run_id: run.id };
    await tx.roundIdempotency.update({
      where: {
        companyId_actorId_operation_idempotencyKey: {
          companyId: user.companyId,
          actorId: user.sub,
          operation: `scan:${run.id}:${checkpoint?.id || 'libre'}`,
          idempotencyKey: key,
        },
      },
      data: { response },
    });
    return response;
  }).catch((err) => {
    if (err?.code === 'P2002') throw new RoundError('scan_deja_enregistre', 'Ce pointeau est déjà validé.', 409);
    throw err;
  });
}

export async function declareAnomaly(user, runId, body = {}) {
  const run = await loadRunForAgent(user, runId);
  if (!ACTIVE.includes(run.status)) throw new RoundError('transition_interdite', 'Anomalie impossible dans cet état.', 409);
  if (!String(body.description || '').trim()) throw new RoundError('description_requise', 'Description requise.', 400);
  return prisma.$transaction(async (tx) => {
    const anomaly = await tx.roundAnomaly.create({
      data: {
        id: randomUUID(),
        companyId: run.companyId,
        runId: run.id,
        authorUserId: user.sub,
        description: String(body.description).trim(),
      },
    });
    await recordAutomaticEvent(tx, user, {
      sourceKey: `round:${run.id}:anomaly:${anomaly.id}`,
      category: 'anomalie',
      description: anomaly.description,
      agentId: run.agentId,
      siteId: run.siteId,
      sourceType: 'RoundAnomaly',
      sourceId: anomaly.id,
    });
    await audit(tx, user, 'round_anomaly', run);
    return anomaly;
  });
}

async function transitionRun(user, runId, operation, body, mutator) {
  const run = await loadRunForAgent(user, runId);
  return prisma.$transaction(async (tx) => {
    const replay = await replayOrStore(tx, {
      companyId: user.companyId,
      actorId: user.sub,
      operation,
      key: body.idempotency_key,
      runId: run.id,
      response: {},
    });
    if (replay) return replay;
    const updated = await mutator(tx, run);
    const response = publicRun(updated);
    await tx.roundIdempotency.update({
      where: {
        companyId_actorId_operation_idempotencyKey: {
          companyId: user.companyId,
          actorId: user.sub,
          operation,
          idempotencyKey: body.idempotency_key,
        },
      },
      data: { runId: updated.id, response },
    });
    return response;
  });
}

export async function suspendRound(user, runId, body = {}) {
  return transitionRun(user, runId, 'suspend', body, async (tx, run) => {
    if (run.status !== 'en_cours') throw new RoundError('transition_interdite', 'Seule une ronde en cours peut être suspendue.', 409);
    if (run.rulesSnapshot?.allowSuspend === false) throw new RoundError('suspension_interdite', 'Suspension interdite.', 403);
    const updated = await tx.roundRun.update({ where: { id: run.id }, data: { status: 'suspendue' } });
    await projectExecution(tx, updated, 'suspendue');
    await audit(tx, user, 'round_suspend', updated);
    return updated;
  });
}

export async function resumeRound(user, runId, body = {}) {
  return transitionRun(user, runId, 'resume', body, async (tx, run) => {
    if (run.status !== 'suspendue') throw new RoundError('transition_interdite', 'Aucune suspension en cours.', 409);
    const updated = await tx.roundRun.update({ where: { id: run.id }, data: { status: 'en_cours' } });
    await projectExecution(tx, updated, 'en_cours');
    await audit(tx, user, 'round_resume', updated);
    return updated;
  });
}

export async function finishRound(user, runId, body = {}) {
  return transitionRun(user, runId, 'finish', body, async (tx, run) => {
    if (run.status !== 'en_cours') throw new RoundError('transition_interdite', 'Seule une ronde en cours peut être terminée.', 409);
    const rules = run.rulesSnapshot || {};
    const checkpoints = rules.checkpoints || [];
    const scans = await tx.roundScan.findMany({ where: { runId: run.id } });
    const missing = checkpoints.filter((checkpoint) => checkpoint.required !== false && !scans.some((scan) => scan.checkpointId === checkpoint.id && scan.status === 'valide'));
    const elapsed = (Date.now() - new Date(run.startedAt).getTime()) / 1000;
    if (rules.minDurationSeconds && elapsed < rules.minDurationSeconds) {
      throw new RoundError('ronde_trop_courte', 'Durée minimale non atteinte.', 409);
    }
    let status = 'terminee';
    if (missing.length) status = 'incomplete';
    if (rules.maxDurationSeconds && elapsed > rules.maxDurationSeconds) status = 'incomplete';
    const updated = await tx.roundRun.update({
      where: { id: run.id },
      data: { status, endedAt: new Date() },
    });
    await projectExecution(tx, updated, status === 'terminee' ? 'terminee' : 'incomplete');
    await recordAutomaticEvent(tx, user, {
      sourceKey: `round:${run.id}:end`,
      category: status === 'terminee' ? 'fin_ronde' : 'ronde_incomplete',
      description: status === 'terminee' ? 'Fin de ronde' : 'Ronde incomplète',
      agentId: run.agentId,
      siteId: run.siteId,
      sourceType: 'RoundRun',
      sourceId: run.id,
    });
    await audit(tx, user, 'round_finish', updated, { after: { status, missing: missing.map((item) => item.id) } });
    return updated;
  });
}

export async function abandonRound(user, runId, body = {}) {
  if (!String(body.reason || '').trim()) throw new RoundError('motif_requis', 'Un abandon exige un motif.', 400);
  return transitionRun(user, runId, 'abandon', body, async (tx, run) => {
    if (!ACTIVE.includes(run.status)) throw new RoundError('transition_interdite', 'Cette ronde ne peut plus être abandonnée.', 409);
    const updated = await tx.roundRun.update({
      where: { id: run.id },
      data: { status: 'abandonnee', endedAt: new Date(), abandonReason: String(body.reason).trim() },
    });
    await projectExecution(tx, updated, 'abandonnee');
    await audit(tx, user, 'round_abandon', updated, { reason: body.reason });
    return updated;
  });
}

export async function cancelRound(user, runId, body = {}) {
  if (!STAFF.has(user.role)) throw new RoundError('annulation_interdite', 'Annulation réservée aux responsables.', 403);
  return transitionRun(user, runId, 'cancel', body, async (tx, run) => {
    if (['terminee', 'incomplete', 'abandonnee', 'annulee'].includes(run.status)) {
      throw new RoundError('transition_interdite', 'Une ronde close ne se rouvre pas.', 409);
    }
    const updated = await tx.roundRun.update({
      where: { id: run.id },
      data: { status: 'annulee', endedAt: new Date() },
    });
    await projectExecution(tx, updated, 'annulee');
    await audit(tx, user, 'round_cancel', updated, { reason: body.reason });
    return updated;
  });
}

export async function correctRound(user, runId, body = {}) {
  if (!STAFF.has(user.role)) throw new RoundError('correction_interdite', 'Correction réservée aux responsables.', 403);
  if (!String(body.reason || '').trim()) throw new RoundError('motif_requis', 'Une correction exige un motif.', 400);
  const run = await loadRunForAgent(user, runId);
  await prisma.$transaction(async (tx) => {
    await recordAutomaticEvent(tx, user, {
      sourceKey: `round:${run.id}:correction:${randomUUID()}`,
      category: 'correction',
      description: String(body.reason).trim(),
      agentId: run.agentId,
      siteId: run.siteId,
      sourceType: 'RoundRun',
      sourceId: run.id,
    });
    await audit(tx, user, 'round_correction', run, { reason: body.reason });
  });
  return publicRun(run, { corrected: true });
}

export async function listRuns(user, query = {}) {
  const where = { companyId: user.companyId };
  if (query.status) where.status = String(query.status);
  if (isAgent(user)) {
    const agent = await resolveLinkedAgent(user);
    where.agentId = agent.id;
  }
  const runs = await prisma.roundRun.findMany({
    where,
    include: { scans: true, anomalies: true },
    orderBy: { startedAt: 'desc' },
    take: 200,
  });
  return runs.map((run) => publicRun(run, {
    scans: run.scans,
    anomalies: run.anomalies,
    remaining: (run.rulesSnapshot?.checkpoints || []).filter((checkpoint) => !run.scans.some((scan) => scan.checkpointId === checkpoint.id)).length,
  }));
}

export { LogbookError };
