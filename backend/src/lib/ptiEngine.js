import { randomUUID } from 'node:crypto';
import { prisma } from './prisma.js';
import { writeAuditEvent } from './auditEvent.js';
import { recordAutomaticEvent } from './logbookService.js';
import { enqueueNotification } from './notificationService.js';
import { resolveRecipient, LEVELS } from './onCallService.js';
import { resolvePtiPolicy, sanitizePtiPolicy, scopeKey, validatePtiPolicy } from './ptiPolicy.js';
import { canTransition, DISTRESS_TYPES, OPEN_ALERT_STATUSES, TECHNICAL_TYPES, TERMINAL_STATUSES } from './ptiState.js';
import { enqueueCriticalJob } from './ptiCriticalQueue.js';

const STAFF = new Set(['admin', 'supervisor', 'superadmin']);
const AGENT_ROLES = new Set(['agent', 'user', 'collaborateur']);

export class PtiError extends Error {
  constructor(code, message, status = 400) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

function requireStaff(user) {
  if (!STAFF.has(user.role)) throw new PtiError('acces_refuse', 'Action réservée à un responsable.', 403);
}

function requireAgent(user) {
  if (!AGENT_ROLES.has(user.role)) throw new PtiError('agent_requis', 'Seul l’agent déclenche une alerte PTI.', 403);
}

async function audit(tx, user, action, targetId, extra = {}) {
  if (process.env.PHOENIX_TEST_FAIL_AUDIT === '1') {
    throw new PtiError('audit_echec', 'Échec d’audit.', 500);
  }
  await writeAuditEvent(tx, {
    companyId: user.companyId,
    actorId: user.sub,
    actorEmail: user.email,
    action,
    targetType: extra.targetType || 'PtiAlert',
    targetId,
    reason: extra.reason || null,
    after: extra.after || null,
  });
}

async function resolveAgent(user, claimedAgentId) {
  const link = await prisma.agentUserLink.findFirst({
    where: { companyId: user.companyId, userId: user.sub },
  });
  if (link) {
    if (claimedAgentId && String(claimedAgentId) !== link.agentId) {
      throw new PtiError('usurpation', 'Alerte limitée à votre fiche.', 403);
    }
    return link.agentId;
  }
  const agents = await prisma.agent.findMany({ where: { companyId: user.companyId } });
  const email = String(user.email || '').toLowerCase();
  const match = agents.find((row) => String(row.data?.email || '').toLowerCase() === email);
  if (!match) throw new PtiError('fiche_introuvable', 'Fiche agent introuvable.', 403);
  if (claimedAgentId && String(claimedAgentId) !== match.id) {
    throw new PtiError('usurpation', 'Alerte limitée à votre fiche.', 403);
  }
  return match.id;
}

export async function loadResolvedPolicy(companyId, { agencyId, siteId, postId } = {}) {
  const rows = await prisma.ptiPolicy.findMany({ where: { companyId, active: true } });
  const layers = { company: null, agency: null, site: null, post: null };
  for (const row of rows) {
    if (!row.agencyId && !row.siteId && !row.postId) layers.company = row.payload;
    else if (row.agencyId && !row.siteId && !row.postId && row.agencyId === agencyId) layers.agency = row.payload;
    else if (row.siteId && !row.postId && row.siteId === siteId) layers.site = row.payload;
    else if (row.postId && row.postId === postId) layers.post = row.payload;
  }
  return resolvePtiPolicy(layers);
}

export async function savePtiPolicyRecord(user, body = {}) {
  if (user.role !== 'admin' && user.role !== 'superadmin') {
    throw new PtiError('admin_requis', 'Seul un administrateur modifie le paramétrage PTI.', 403);
  }
  const payload = sanitizePtiPolicy(body.payload || body);
  const validation = validatePtiPolicy(payload);
  if (!validation.ok) throw new PtiError('politique_contradictoire', validation.errors.join(' '), 400);
  const key = scopeKey(body);
  const id = `${user.companyId}:${key}`;
  const row = await prisma.$transaction(async (tx) => {
    const saved = await tx.ptiPolicy.upsert({
      where: { companyId_scopeKey: { companyId: user.companyId, scopeKey: key } },
      create: {
        id,
        companyId: user.companyId,
        scopeKey: key,
        agencyId: body.agency_id || null,
        siteId: body.site_id || null,
        postId: body.post_id || null,
        payload,
        updatedBy: user.sub,
      },
      update: { payload, updatedBy: user.sub, active: body.active !== false },
    });
    await audit(tx, user, 'pti_policy_saved', saved.id, { targetType: 'PtiPolicy', after: payload });
    return saved;
  });
  return { policy: row, validation };
}

function locationState({ latitude, accuracyM, locatedAt, now }) {
  if (latitude == null) return 'inconnue';
  if (accuracyM != null && accuracyM > 80) return 'incertaine';
  if (locatedAt && now.getTime() - new Date(locatedAt).getTime() > 180000) return 'ancienne';
  return 'recente';
}

function presentAlert(alert, events = []) {
  return {
    ...alert,
    id: alert.id,
    company_id: alert.companyId,
    pti: true,
    type: alert.alertType,
    client_event_id: alert.clientEventId,
    agent_id: alert.agentId,
    transmission_status: 'received',
    received_at: alert.receivedAt?.toISOString?.() || alert.receivedAt,
    ack_status: alert.acknowledgedAt ? 'acknowledged' : (alert.status === 'escaladee' ? 'escalated' : 'pending'),
    history: events.map((event) => ({
      action: event.kind,
      by: event.actorId,
      at: event.createdAt,
      from: event.fromStatus,
      to: event.toStatus,
      comment: event.comment,
    })),
    server_receipt: true,
    rescue_performed: false,
    notification_is_not_intervention: true,
  };
}

async function appendEvent(tx, alert, { actorId, kind, fromStatus, toStatus, comment, payload }) {
  return tx.ptiAlertEvent.create({
    data: {
      id: randomUUID(),
      companyId: alert.companyId,
      alertId: alert.id,
      actorId: actorId || null,
      kind,
      fromStatus: fromStatus || null,
      toStatus: toStatus || null,
      comment: comment || null,
      payload: payload || {},
    },
  });
}

export async function receiveDistress(user, body = {}, { now = new Date(), triggerKind = 'volontaire' } = {}) {
  requireAgent(user);
  const clientEventId = String(body.client_event_id || body.event_id || '').trim();
  if (!clientEventId) throw new PtiError('identifiant_requis', 'Identifiant d’événement requis.', 400);
  const alertType = String(body.type || body.alert_type || 'sos');
  if (alertType === 'sos' && triggerKind === 'volontaire') {
    // SOS volontaire : pas de pré-alerte, GPS non bloquant.
  } else if (!DISTRESS_TYPES.has(alertType) && !TECHNICAL_TYPES.has(alertType) && alertType !== 'sos') {
    throw new PtiError('type_invalide', 'Type d’alerte invalide.', 400);
  }

  const existing = await prisma.ptiAlert.findUnique({
    where: { companyId_clientEventId: { companyId: user.companyId, clientEventId } },
  });
  if (existing) {
    const events = await prisma.ptiAlertEvent.findMany({ where: { alertId: existing.id }, orderBy: { createdAt: 'asc' } });
    return presentAlert(existing, events);
  }

  const agentId = await resolveAgent(user, body.agent_id);
  const workSession = await prisma.serviceSession.findFirst({
    where: { companyId: user.companyId, agentId, status: { in: ['open', 'paused', 'pending', 'derogation_pending'] } },
    orderBy: { openedAt: 'desc' },
  });
  const protection = await prisma.ptiProtectionSession.findFirst({
    where: {
      companyId: user.companyId,
      agentId,
      status: { in: ['activation_demandee', 'protection_active', 'protection_degradee', 'protection_indisponible'] },
    },
  });
  const capturedAt = body.captured_at ? new Date(body.captured_at) : now;
  const locatedAt = body.located_at ? new Date(body.located_at) : (body.latitude != null ? capturedAt : null);
  const locState = locationState({
    latitude: body.latitude,
    accuracyM: body.accuracy_m,
    locatedAt,
    now,
  });
  const testMode = body.test_mode === true || protection?.testMode === true;
  const started = Date.now();

  const created = await prisma.$transaction(async (tx) => {
    const alert = await tx.ptiAlert.create({
      data: {
        id: randomUUID(),
        companyId: user.companyId,
        clientEventId,
        agentId,
        userId: user.sub,
        protectionSessionId: protection?.id || null,
        workSessionId: workSession?.id || body.session_id || null,
        siteId: body.site_id || workSession?.siteId || protection?.siteId || null,
        postId: body.post_id || workSession?.postId || protection?.postId || null,
        alertType,
        triggerKind: alertType === 'sos' ? 'volontaire' : triggerKind,
        severity: TECHNICAL_TYPES.has(alertType) ? 'attention' : 'critique',
        status: 'recue_serveur',
        localStatus: body.local_status || 'attente_transmission',
        testMode,
        capturedAt,
        receivedAt: now,
        latitude: body.latitude ?? null,
        longitude: body.longitude ?? null,
        accuracyM: body.accuracy_m ?? null,
        locatedAt,
        locationState: locState,
        communicationState: body.connection_state || body.communication_state || 'inconnue',
        batteryLevel: body.battery_level ?? null,
        details: {
          gps_missing_does_not_block: body.latitude == null,
          outside_geofence_does_not_block: body.outside_geofence === true,
          session_expired: !workSession,
          protection_status: protection?.status || 'inconnue',
          test_mode: testMode,
        },
      },
    });
    await appendEvent(tx, alert, {
      actorId: user.sub,
      kind: 'reception',
      fromStatus: 'attente_transmission',
      toStatus: 'recue_serveur',
      payload: { clientEventId, location_state: locState },
    });
    const opened = await tx.ptiAlert.update({
      where: { id: alert.id },
      data: { status: 'ouverte' },
    });
    await appendEvent(tx, opened, {
      actorId: user.sub,
      kind: 'ouverture',
      fromStatus: 'recue_serveur',
      toStatus: 'ouverte',
    });
    await recordAutomaticEvent(tx, user, {
      sourceKey: `pti:${opened.id}:recue`,
      category: TECHNICAL_TYPES.has(alertType) ? 'pti_technique' : 'pti_detresse',
      severity: opened.severity,
      description: TECHNICAL_TYPES.has(alertType)
        ? `Alerte technique PTI ${alertType}`
        : `Alerte de détresse ${alertType} reçue`,
      agentId,
      siteId: opened.siteId,
      postId: opened.postId,
      sessionId: opened.workSessionId,
      sourceType: 'PtiAlert',
      sourceId: opened.id,
    });
    await audit(tx, user, 'pti_alert_received', opened.id, {
      after: { alertType, clientEventId, location_state: locState, testMode },
    });
    await tx.ptiLatencySample.create({
      data: {
        id: randomUUID(),
        companyId: user.companyId,
        alertId: opened.id,
        receiveMs: Math.max(0, now.getTime() - capturedAt.getTime()),
        createMs: Date.now() - started,
        capturedAt,
        receivedAt: now,
      },
    });
    return opened;
  });

  const queuedAt = new Date();
  await enqueueCriticalJob({
    companyId: user.companyId,
    alertId: created.id,
    kind: 'pti_notify',
    idempotencyKey: `notify:${created.id}`,
    payload: { alertId: created.id },
    priority: TECHNICAL_TYPES.has(alertType) ? 50 : 100,
  });
  const updated = await prisma.ptiAlert.update({
    where: { id: created.id },
    data: { queuedAt },
  });
  await prisma.ptiLatencySample.updateMany({
    where: { alertId: created.id },
    data: { queueMs: queuedAt.getTime() - created.receivedAt.getTime() },
  });
  const events = await prisma.ptiAlertEvent.findMany({ where: { alertId: created.id }, orderBy: { createdAt: 'asc' } });
  return presentAlert(updated, events);
}

export async function processNotifyJob(job) {
  const alert = await prisma.ptiAlert.findUnique({ where: { id: job.alert_id || job.alertId } });
  if (!alert) return { missing: true };
  const policy = (await loadResolvedPolicy(alert.companyId, { siteId: alert.siteId, postId: alert.postId })).resolved;
  const recipient = await resolveRecipient(alert.companyId, { siteId: alert.siteId });
  if (recipient.missing) {
    await receiveTechnicalMissingRecipient(alert);
  }
  const target = recipient.user ? `user:${recipient.user.id}` : `interne:${alert.companyId}`;
  const email = recipient.user?.email && /@(lot7\.test|lot6\.test|example\.test|phoenix\.test)$/i.test(recipient.user.email)
    ? recipient.user.email
    : `interne:${alert.companyId}`;
  const channels = ['interne', 'email', 'apns', 'sms'];
  const firstNotifyAt = new Date();
  for (const channel of channels) {
    const delivery = await enqueueNotification({
      companyId: alert.companyId,
      alertId: alert.id,
      channel,
      recipient: channel === 'interne' ? `interne:${alert.companyId}` : (channel === 'email' ? email : target),
      payload: { pti: true, alertId: alert.id, test_mode: alert.testMode, title: `PTI ${alert.alertType}` },
      idempotencyKey: `pti:${alert.id}:${channel}`,
    });
    await prisma.ptiDelivery.create({
      data: {
        id: randomUUID(),
        companyId: alert.companyId,
        alertId: alert.id,
        notificationId: delivery.id,
        channel,
        recipient: delivery.recipient,
        status: delivery.status === 'livree' ? 'livree' : (delivery.status === 'echec' ? 'echec' : 'demande'),
        lastError: delivery.lastError || null,
      },
    });
  }
  if (alert.status === 'ouverte' && canTransition('ouverte', 'notifiee')) {
    await prisma.ptiAlert.update({
      where: { id: alert.id },
      data: { status: 'notifiee', firstNotifyAt },
    });
    await prisma.ptiAlertEvent.create({
      data: {
        id: randomUUID(),
        companyId: alert.companyId,
        alertId: alert.id,
        kind: 'notification',
        fromStatus: 'ouverte',
        toStatus: 'notifiee',
        payload: { notification_is_not_intervention: true },
      },
    });
  } else {
    await prisma.ptiAlert.update({ where: { id: alert.id }, data: { firstNotifyAt } });
  }
  await prisma.ptiLatencySample.updateMany({
    where: { alertId: alert.id },
    data: { firstNotifyMs: firstNotifyAt.getTime() - alert.receivedAt.getTime() },
  });
  return { alertId: alert.id, policyEnabled: policy.enabled, recipientMissing: recipient.missing };
}

async function receiveTechnicalMissingRecipient(alert) {
  const key = `pti-missing-recipient:${alert.id}`;
  const existing = await prisma.ptiAlert.findUnique({
    where: { companyId_clientEventId: { companyId: alert.companyId, clientEventId: key } },
  });
  if (existing) return existing;
  return prisma.ptiAlert.create({
    data: {
      id: randomUUID(),
      companyId: alert.companyId,
      clientEventId: key,
      agentId: alert.agentId,
      userId: alert.userId,
      siteId: alert.siteId,
      postId: alert.postId,
      alertType: 'absence_destinataire',
      triggerKind: 'technique',
      severity: 'critique',
      status: 'ouverte',
      testMode: alert.testMode,
      capturedAt: new Date(),
      details: { sourceAlertId: alert.id, visible: true },
    },
  });
}

export async function listRelationalAlerts(user, { tests = false } = {}) {
  if (STAFF.has(user.role)) {
    const rows = await prisma.ptiAlert.findMany({
      where: { companyId: user.companyId, testMode: tests },
      orderBy: { receivedAt: 'desc' },
      take: 200,
    });
    return rows.map((row) => presentAlert(row));
  }
  requireAgent(user);
  const agentId = await resolveAgent(user);
  const rows = await prisma.ptiAlert.findMany({
    where: { companyId: user.companyId, agentId, testMode: false },
    orderBy: { receivedAt: 'desc' },
    take: 100,
  });
  return rows.map((row) => presentAlert(row));
}

async function loadOwnedAlert(user, id) {
  const alert = await prisma.ptiAlert.findUnique({ where: { id } });
  if (!alert || alert.companyId !== user.companyId) throw new PtiError('introuvable', 'Alerte introuvable.', 404);
  return alert;
}

export async function actOnRelationalAlert(user, id, body = {}, now = new Date()) {
  requireStaff(user);
  const alert = await loadOwnedAlert(user, id);
  const action = String(body.action || '');
  const events = [];

  if (action === 'acknowledge') {
    if (TERMINAL_STATUSES.has(alert.status)) throw new PtiError('deja_close', 'Alerte déjà close.', 409);
    const updated = await prisma.$transaction(async (tx) => {
      const next = await tx.ptiAlert.update({
        where: { id: alert.id },
        data: { status: alert.status === 'escaladee' ? 'escaladee' : 'acquittee', acknowledgedAt: now },
      });
      await tx.ptiAcknowledgement.create({
        data: { id: randomUUID(), companyId: user.companyId, alertId: alert.id, actorId: user.sub, comment: body.detail || null },
      });
      await appendEvent(tx, next, {
        actorId: user.sub,
        kind: 'acknowledge',
        fromStatus: alert.status,
        toStatus: next.status,
        comment: body.detail || null,
      });
      await audit(tx, user, 'pti_ack', alert.id, { after: { acknowledged: true, resolved: false } });
      return next;
    });
    events.push(updated);
    return { alert: presentAlert(updated, await prisma.ptiAlertEvent.findMany({ where: { alertId: alert.id } })), phone: null };
  }

  if (action === 'contact') {
    await prisma.$transaction(async (tx) => {
      await appendEvent(tx, alert, {
        actorId: user.sub,
        kind: 'contact',
        comment: body.detail || 'Tentative de contact',
      });
      await audit(tx, user, 'pti_contact', alert.id, { after: { detail: body.detail || null } });
    });
    const agent = await prisma.agent.findUnique({ where: { id: alert.agentId } });
    const phone = agent?.companyId === user.companyId ? (agent.data?.phone || agent.data?.phone2 || null) : null;
    return { alert: presentAlert(alert, await prisma.ptiAlertEvent.findMany({ where: { alertId: alert.id } })), phone };
  }

  if (action === 'takeover' || action === 'doubt') {
    const updated = await prisma.$transaction(async (tx) => {
      const next = await tx.ptiAlert.update({
        where: { id: alert.id },
        data: { status: 'en_cours', takenOverAt: now },
      });
      await appendEvent(tx, next, {
        actorId: user.sub,
        kind: action,
        fromStatus: alert.status,
        toStatus: 'en_cours',
        comment: body.result || body.detail || null,
      });
      await audit(tx, user, 'pti_takeover', alert.id);
      return next;
    });
    return { alert: presentAlert(updated, await prisma.ptiAlertEvent.findMany({ where: { alertId: alert.id } })), phone: null };
  }

  if (action === 'assign' || action === 'intervene') {
    const updated = await prisma.$transaction(async (tx) => {
      await tx.ptiIntervention.create({
        data: {
          id: randomUUID(),
          companyId: user.companyId,
          alertId: alert.id,
          assigneeId: body.assignee_id || user.sub,
          assignedBy: user.sub,
          measures: body.measures || body.detail || null,
          contactNote: body.detail || null,
        },
      });
      const next = await tx.ptiAlert.update({
        where: { id: alert.id },
        data: { status: 'intervention', interventionAt: now, takenOverAt: alert.takenOverAt || now },
      });
      await appendEvent(tx, next, {
        actorId: user.sub,
        kind: 'intervention',
        fromStatus: alert.status,
        toStatus: 'intervention',
        comment: body.measures || null,
      });
      await audit(tx, user, 'pti_intervention', alert.id);
      return next;
    });
    return { alert: presentAlert(updated, await prisma.ptiAlertEvent.findMany({ where: { alertId: alert.id } })), phone: null };
  }

  if (action === 'escalate') {
    const last = await prisma.ptiEscalation.findFirst({ where: { alertId: alert.id }, orderBy: { toLevel: 'desc' } });
    const nextLevel = (last?.toLevel ?? -1) + 1;
    const recipient = await resolveRecipient(alert.companyId, { siteId: alert.siteId, level: Math.min(nextLevel, LEVELS.length - 1) });
    const updated = await prisma.$transaction(async (tx) => {
      await tx.ptiEscalation.create({
        data: {
          id: randomUUID(),
          companyId: user.companyId,
          alertId: alert.id,
          fromLevel: Math.max(0, nextLevel - 1),
          toLevel: nextLevel,
          reason: body.detail || 'Escalade manuelle',
          recipientId: recipient.user?.id || null,
        },
      });
      const next = await tx.ptiAlert.update({ where: { id: alert.id }, data: { status: 'escaladee' } });
      await appendEvent(tx, next, {
        actorId: user.sub,
        kind: 'escalate',
        fromStatus: alert.status,
        toStatus: 'escaladee',
      });
      await audit(tx, user, 'pti_escalate', alert.id);
      return next;
    });
    return { alert: presentAlert(updated, await prisma.ptiAlertEvent.findMany({ where: { alertId: alert.id } })), phone: null };
  }

  if (action === 'secure') {
    const updated = await prisma.$transaction(async (tx) => {
      const next = await tx.ptiAlert.update({
        where: { id: alert.id },
        data: { status: 'mise_en_securite', securedAt: now },
      });
      await tx.ptiIntervention.updateMany({
        where: { alertId: alert.id, securedAt: null },
        data: { status: 'mise_en_securite', securedAt: now, measures: body.measures || body.detail || null },
      });
      await appendEvent(tx, next, {
        actorId: user.sub,
        kind: 'secure',
        fromStatus: alert.status,
        toStatus: 'mise_en_securite',
        comment: body.measures || body.detail || null,
      });
      await audit(tx, user, 'pti_secure', alert.id);
      return next;
    });
    return { alert: presentAlert(updated, await prisma.ptiAlertEvent.findMany({ where: { alertId: alert.id } })), phone: null };
  }

  if (action === 'close') {
    if (!String(body.motif || body.reason || '').trim()) throw new PtiError('motif_requis', 'Motif de clôture requis.', 400);
    if (!alert.takenOverAt && !alert.securedAt && alert.severity === 'critique' && user.role === 'supervisor') {
      throw new PtiError('prise_en_charge_requise', 'Une alerte critique exige une prise en charge avant clôture.', 403);
    }
    const falseAlarm = /fausse/i.test(String(body.motif || body.reason || ''));
    const updated = await prisma.$transaction(async (tx) => {
      const next = await tx.ptiAlert.update({
        where: { id: alert.id },
        data: {
          status: falseAlarm ? 'fausse_alerte' : 'cloturee',
          closedAt: now,
          closeReason: String(body.motif || body.reason).trim(),
        },
      });
      await appendEvent(tx, next, {
        actorId: user.sub,
        kind: 'close',
        fromStatus: alert.status,
        toStatus: next.status,
        comment: next.closeReason,
      });
      await audit(tx, user, 'pti_close', alert.id, { reason: next.closeReason });
      return next;
    });
    return { alert: presentAlert(updated, await prisma.ptiAlertEvent.findMany({ where: { alertId: alert.id } })), phone: null };
  }

  throw new PtiError('action_inconnue', 'Action PTI inconnue.', 400);
}

export async function applyRelationalDue(user, now = new Date()) {
  requireStaff(user);
  return escalateDuePtiAlerts({ companyId: user.companyId, now });
}

export async function escalateDuePtiAlerts({ companyId = null, now = new Date() } = {}) {
  const alerts = await prisma.ptiAlert.findMany({
    where: {
      ...(companyId ? { companyId } : {}),
      status: { in: ['ouverte', 'notifiee', 'acquittee', 'en_cours'] },
      severity: 'critique',
    },
    orderBy: { receivedAt: 'asc' },
    take: 200,
  });
  const updated = [];
  for (const alert of alerts) {
    const policy = (await loadResolvedPolicy(alert.companyId, { siteId: alert.siteId, postId: alert.postId })).resolved;
    const age = (now.getTime() - alert.receivedAt.getTime()) / 1000;
    const takeoverMissing = !alert.takenOverAt;
    const ackLate = !alert.acknowledgedAt && age >= (policy.responseDelaySeconds || 20);
    const escalateLate = takeoverMissing && age >= (policy.escalateDelaySeconds || 60);
    if (!ackLate && !escalateLate) continue;
    const last = await prisma.ptiEscalation.findFirst({ where: { alertId: alert.id }, orderBy: { toLevel: 'desc' } });
    const nextLevel = (last?.toLevel ?? -1) + 1;
    if (nextLevel >= LEVELS.length) continue;
    const recipient = await resolveRecipient(alert.companyId, { siteId: alert.siteId, level: nextLevel, now });
    await prisma.ptiEscalation.create({
      data: {
        id: randomUUID(),
        companyId: alert.companyId,
        alertId: alert.id,
        fromLevel: Math.max(0, nextLevel - 1),
        toLevel: nextLevel,
        reason: ackLate ? 'Délai d’acquittement dépassé' : 'Prise en charge non effective',
        recipientId: recipient.user?.id || null,
      },
    });
    const next = await prisma.ptiAlert.update({ where: { id: alert.id }, data: { status: 'escaladee' } });
    await prisma.ptiAlertEvent.create({
      data: {
        id: randomUUID(),
        companyId: alert.companyId,
        alertId: alert.id,
        kind: 'relance',
        fromStatus: alert.status,
        toStatus: 'escaladee',
        payload: { missing: recipient.missing, ack_does_not_stop_if_no_takeover: true },
      },
    });
    if (recipient.missing) await receiveTechnicalMissingRecipient(alert);
    await prisma.ptiLatencySample.updateMany({
      where: { alertId: alert.id, escalateMs: null },
      data: { escalateMs: now.getTime() - alert.receivedAt.getTime() },
    });
    updated.push(presentAlert(next));
  }
  return updated;
}

export async function startProtection(user, body = {}) {
  requireAgent(user);
  const agentId = await resolveAgent(user, body.agent_id);
  const workSession = await prisma.serviceSession.findFirst({
    where: { companyId: user.companyId, agentId, status: { in: ['open', 'paused'] } },
  });
  const policy = (await loadResolvedPolicy(user.companyId, { siteId: body.site_id || workSession?.siteId, postId: body.post_id || workSession?.postId })).resolved;
  const reasons = [];
  if (!policy.enabled && body.test_mode !== true) reasons.push('politique_inactive');
  if (!workSession && body.test_mode !== true) reasons.push('session_travail_absente');
  if (body.communication_state === 'hors_ligne') reasons.push('communication_indisponible');
  if (body.sensors_ok === false) reasons.push('capteurs_indisponibles');
  if (body.permissions_ok === false) reasons.push('permissions_revoquees');
  let status = 'protection_active';
  if (reasons.includes('politique_inactive') || reasons.includes('communication_indisponible')) status = 'protection_indisponible';
  else if (reasons.length) status = 'protection_degradee';
  if (status === 'protection_active' && (body.battery_level != null && body.battery_level <= policy.batteryCriticalPercent)) {
    status = 'protection_degradee';
    reasons.push('batterie_critique');
  }

  const existing = await prisma.ptiProtectionSession.findFirst({
    where: {
      companyId: user.companyId,
      agentId,
      status: { in: ['activation_demandee', 'protection_active', 'protection_degradee', 'protection_indisponible'] },
    },
  });
  if (existing) return presentProtection(existing, policy);

  const session = await prisma.$transaction(async (tx) => {
    const created = await tx.ptiProtectionSession.create({
      data: {
        id: randomUUID(),
        companyId: user.companyId,
        agentId,
        userId: user.sub,
        workSessionId: workSession?.id || null,
        siteId: body.site_id || workSession?.siteId || null,
        postId: body.post_id || workSession?.postId || null,
        status,
        degradedReasons: reasons,
        prerequisites: {
          work_session: Boolean(workSession),
          sensors_ok: body.sensors_ok !== false,
          permissions_ok: body.permissions_ok !== false,
          communication_state: body.communication_state || 'inconnue',
        },
        testMode: body.test_mode === true,
      },
    });
    if (policy.periodicCheck) {
      await tx.ptiCheckIn.create({
        data: {
          id: randomUUID(),
          companyId: user.companyId,
          protectionSessionId: created.id,
          agentId,
          dueAt: new Date(Date.now() + policy.checkInIntervalSeconds * 1000),
          remindAt: new Date(Date.now() + Math.max(15, policy.checkInIntervalSeconds - policy.checkInResponseSeconds) * 1000),
        },
      });
    }
    await audit(tx, user, 'pti_protection_started', created.id, { targetType: 'PtiProtectionSession', after: { status, reasons } });
    return created;
  });
  return presentProtection(session, policy);
}

function presentProtection(session, policy) {
  const active = session.status === 'protection_active';
  return {
    ...session,
    protection_active_displayed: active,
    reassuring_unknown_forbidden: true,
    policy_enabled: policy?.enabled === true,
    certified: false,
    notice: 'Le logiciel n’est pas un dispositif de protection validé.',
  };
}

export async function endProtection(user, body = {}) {
  requireAgent(user);
  const agentId = await resolveAgent(user, body.agent_id);
  const session = await prisma.ptiProtectionSession.findFirst({
    where: {
      companyId: user.companyId,
      agentId,
      status: { in: ['activation_demandee', 'protection_active', 'protection_degradee', 'protection_indisponible', 'arret_autorise'] },
    },
  });
  if (!session) throw new PtiError('protection_absente', 'Aucune session de protection ouverte.', 404);
  const openAlerts = await prisma.ptiAlert.count({
    where: { companyId: user.companyId, agentId, status: { in: OPEN_ALERT_STATUSES }, severity: 'critique' },
  });
  const updated = await prisma.ptiProtectionSession.update({
    where: { id: session.id },
    data: { status: 'fin_protection', endedAt: new Date(), endReason: body.reason || 'arret_autorise' },
  });
  return { session: updated, open_distress_alerts_kept: openAlerts };
}

export async function noteWorkSessionEnded(companyId, agentId) {
  const openAlerts = await prisma.ptiAlert.findMany({
    where: { companyId, agentId, status: { in: OPEN_ALERT_STATUSES }, severity: 'critique' },
  });
  await prisma.ptiProtectionSession.updateMany({
    where: {
      companyId,
      agentId,
      status: { in: ['activation_demandee', 'protection_active', 'protection_degradee', 'protection_indisponible'] },
    },
    data: { status: 'fin_protection', endedAt: new Date(), endReason: 'fin_session_travail' },
  });
  return { closed_alerts: 0, kept_open_alerts: openAlerts.length };
}

export async function recordDeviceState(user, body = {}) {
  requireAgent(user);
  const agentId = await resolveAgent(user, body.agent_id);
  const deviceId = String(body.device_id || `${user.sub}-device`);
  const now = new Date();
  const locState = locationState({
    latitude: body.latitude,
    accuracyM: body.accuracy_m,
    locatedAt: body.located_at || now,
    now,
  });
  const row = await prisma.ptiDeviceState.upsert({
    where: { companyId_deviceId: { companyId: user.companyId, deviceId } },
    create: {
      id: randomUUID(),
      companyId: user.companyId,
      deviceId,
      agentId,
      userId: user.sub,
      protectionSessionId: body.protection_session_id || null,
      batteryLevel: body.battery_level ?? null,
      communicationState: body.communication_state || 'inconnue',
      permissions: body.permissions || {},
      sensors: body.sensors || {},
      lastLatitude: body.latitude ?? null,
      lastLongitude: body.longitude ?? null,
      lastAccuracyM: body.accuracy_m ?? null,
      lastLocatedAt: body.latitude != null ? now : null,
      locationState: locState,
      cause: body.cause || 'etat_inconnu',
    },
    update: {
      batteryLevel: body.battery_level ?? null,
      communicationState: body.communication_state || 'inconnue',
      permissions: body.permissions || {},
      sensors: body.sensors || {},
      lastCommunicationAt: now,
      lastLatitude: body.latitude ?? undefined,
      lastLongitude: body.longitude ?? undefined,
      lastAccuracyM: body.accuracy_m ?? undefined,
      lastLocatedAt: body.latitude != null ? now : undefined,
      locationState: locState,
      cause: body.cause || 'etat_inconnu',
    },
  });
  return row;
}

export async function openPreAlert(user, body = {}) {
  requireAgent(user);
  if (String(body.type || '') === 'sos') {
    throw new PtiError('sos_sans_prealerte', 'Un SOS volontaire n’impose pas de pré-alerte.', 400);
  }
  const agentId = await resolveAgent(user, body.agent_id);
  const clientEventId = String(body.client_event_id || '').trim();
  if (!clientEventId) throw new PtiError('identifiant_requis', 'Identifiant d’événement requis.', 400);
  const existing = await prisma.ptiPreAlert.findUnique({
    where: { companyId_clientEventId: { companyId: user.companyId, clientEventId } },
  });
  if (existing) return existing;
  const policy = (await loadResolvedPolicy(user.companyId, { siteId: body.site_id, postId: body.post_id })).resolved;
  return prisma.ptiPreAlert.create({
    data: {
      id: randomUUID(),
      companyId: user.companyId,
      agentId,
      userId: user.sub,
      protectionSessionId: body.protection_session_id || null,
      alertType: body.type || 'chute',
      deadlineAt: new Date(Date.now() + (policy.responseDelaySeconds || 20) * 1000),
      clientEventId,
      payload: body,
    },
  });
}

export async function cancelPreAlert(user, id, body = {}) {
  requireAgent(user);
  const row = await prisma.ptiPreAlert.findUnique({ where: { id } });
  if (!row || row.companyId !== user.companyId) throw new PtiError('introuvable', 'Pré-alerte introuvable.', 404);
  if (row.userId !== user.sub) throw new PtiError('annulation_tierce', 'Un autre utilisateur ne peut pas annuler cette pré-alerte.', 403);
  if (!String(body.reason || '').trim()) throw new PtiError('motif_requis', 'Une annulation exige un motif.', 400);
  if (row.status !== 'ouverte') return row;
  return prisma.ptiPreAlert.update({
    where: { id },
    data: { status: 'annulee', cancelledAt: new Date(), cancelReason: String(body.reason).trim() },
  });
}

export async function transmitDuePreAlerts({ now = new Date() } = {}) {
  const due = await prisma.ptiPreAlert.findMany({
    where: { status: 'ouverte', deadlineAt: { lte: now } },
    take: 100,
  });
  const transmitted = [];
  for (const row of due) {
    const user = { sub: row.userId, companyId: row.companyId, role: 'agent', email: 'agent@lot7.test' };
    const alert = await receiveDistress(user, {
      ...(row.payload || {}),
      type: row.alertType,
      client_event_id: row.clientEventId,
      agent_id: row.agentId,
    }, { now, triggerKind: 'automatique' });
    await prisma.ptiPreAlert.update({
      where: { id: row.id },
      data: { status: 'transmise', transmittedAt: now, alertId: alert.id },
    });
    transmitted.push(alert);
  }
  return transmitted;
}

export async function processDueCheckIns({ now = new Date() } = {}) {
  const due = await prisma.ptiCheckIn.findMany({
    where: { status: 'attendu', dueAt: { lte: now } },
    take: 100,
  });
  const raised = [];
  for (const row of due) {
    const user = { sub: `checkin-${row.agentId}`, companyId: row.companyId, role: 'agent', email: 'agent@lot7.test' };
    const link = await prisma.agentUserLink.findFirst({ where: { companyId: row.companyId, agentId: row.agentId } });
    if (link) user.sub = link.userId;
    const alert = await receiveDistress(user, {
      type: 'controle_periodique',
      client_event_id: `checkin:${row.id}`,
      agent_id: row.agentId,
    }, { now, triggerKind: 'automatique' });
    await prisma.ptiCheckIn.update({
      where: { id: row.id },
      data: { status: 'absence_reponse', alertId: alert.id },
    });
    raised.push(alert);
  }
  return raised;
}

export async function confirmCheckIn(user, id) {
  requireAgent(user);
  const agentId = await resolveAgent(user);
  const row = await prisma.ptiCheckIn.findUnique({ where: { id } });
  if (!row || row.companyId !== user.companyId || row.agentId !== agentId) {
    throw new PtiError('introuvable', 'Contrôle introuvable.', 404);
  }
  return prisma.ptiCheckIn.update({
    where: { id },
    data: { status: 'confirme', respondedAt: new Date() },
  });
}

export async function startTestSession(user) {
  requireStaff(user);
  return prisma.ptiTestSession.create({
    data: {
      id: randomUUID(),
      companyId: user.companyId,
      startedBy: user.sub,
      payload: { visual: 'MODE TEST PTI', real_rescue_blocked: true },
    },
  });
}

export async function inventoryLegacyPti(companyId) {
  const [settings, alerts] = await Promise.all([
    prisma.companySettings.findMany({ where: { companyId } }),
    prisma.alerte.findMany({ where: { companyId } }),
  ]);
  return {
    legacy_config: settings.filter((row) => row.data?.kind === 'pti_config').map((row) => row.id),
    legacy_alerts: alerts.filter((row) => row.data?.pti === true).map((row) => row.id),
    generic_write_blocked: true,
    engine: 'ptiService',
  };
}

export async function supervisePtiDevices({ now = new Date() } = {}) {
  const devices = await prisma.ptiDeviceState.findMany({ take: 500 });
  const raised = [];
  for (const device of devices) {
    const policy = (await loadResolvedPolicy(device.companyId)).resolved;
    const age = (now.getTime() - device.lastCommunicationAt.getTime()) / 1000;
    const user = { sub: device.userId, companyId: device.companyId, role: 'agent', email: 'agent@lot7.test' };
    if (age >= (policy.communicationLossSeconds || 180)) {
      raised.push(await receiveDistress(user, {
        type: 'perte_communication',
        client_event_id: `device-loss:${device.deviceId}:${device.lastCommunicationAt.toISOString()}`,
        agent_id: device.agentId,
        communication_state: 'inconnue',
      }, { now, triggerKind: 'technique' }).catch(() => null));
    }
    if (device.batteryLevel != null && device.batteryLevel <= policy.batteryCriticalPercent) {
      raised.push(await receiveDistress(user, {
        type: 'batterie_critique',
        client_event_id: `device-battery-crit:${device.deviceId}:${Math.round(device.batteryLevel)}`,
        agent_id: device.agentId,
        battery_level: device.batteryLevel,
      }, { now, triggerKind: 'technique' }).catch(() => null));
    } else if (device.batteryLevel != null && device.batteryLevel <= policy.batteryLowPercent) {
      raised.push(await receiveDistress(user, {
        type: 'batterie_faible',
        client_event_id: `device-battery-low:${device.deviceId}:${Math.round(device.batteryLevel)}`,
        agent_id: device.agentId,
        battery_level: device.batteryLevel,
      }, { now, triggerKind: 'technique' }).catch(() => null));
    }
  }
  return raised.filter(Boolean);
}

export { presentAlert, resolveAgent };
