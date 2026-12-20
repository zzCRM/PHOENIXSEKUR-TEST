import { randomUUID } from 'node:crypto';
import { prisma } from './prisma.js';
import { writeAuditEvent } from './auditEvent.js';
import { verifyGpsProof } from './proofGps.js';
import { ClockingError, resolveLinkedAgent } from './clockingService.js';
import { findAgentFiche } from './access.js';
import { resolveEffective } from '../../../shared/rolePermissions.js';
import { toApiRecord } from './prisma.js';
import { recordAutomaticEvent } from './logbookService.js';

async function canConsultGps(user) {
  if (['admin', 'superadmin'].includes(user.role)) return true;
  if (user.role !== 'supervisor') return false;
  const agents = (await prisma.agent.findMany({ where: { companyId: user.companyId } })).map(toApiRecord);
  const fiche = findAgentFiche(user, agents);
  if (!fiche) return false;
  const settings = (await prisma.companySettings.findMany({ where: { companyId: user.companyId } })).map(toApiRecord);
  const rolesRow = settings.find((row) => row.kind === 'roles_acces' || String(row.id || '').startsWith('roles-acces-'));
  return resolveEffective(fiche, rolesRow?.roles || []).grants['gps.consulter'] === true;
}

export async function recordGpsPoint(user, sessionId, body = {}) {
  const agent = await resolveLinkedAgent(user);
  const session = await prisma.serviceSession.findUnique({ where: { id: sessionId } });
  if (!session || session.companyId !== user.companyId) throw new ClockingError('session_introuvable', 'Service introuvable.', 404);
  if (session.agentId !== agent.id) throw new ClockingError('acces_refuse', 'Ce service n’appartient pas à cet agent.', 403);

  const policy = session.policySnapshot || {};
  const capturedAt = body.captured_at ? new Date(body.captured_at) : new Date();
  const receivedAt = new Date();
  const closed = session.status === 'closed';
  const duringService = session.openedAt && capturedAt >= session.openedAt && (!session.closedAt || capturedAt <= session.closedAt);

  if (policy.gpsTrackingEnabled !== true) {
    throw new ClockingError('suivi_non_autorise', 'Le suivi GPS n’est pas activé par la politique de ce service.', 403);
  }
  if (session.status === 'paused' && policy.gpsDuringPause !== true) {
    throw new ClockingError('suivi_pause_interdit', 'Le suivi GPS est suspendu pendant la pause.', 403);
  }
  if (!['open', 'paused', 'closed'].includes(session.status)) {
    throw new ClockingError('suivi_hors_service', 'La collecte GPS n’est autorisée que pendant un service.', 403);
  }
  if (closed && !duringService) {
    throw new ClockingError('suivi_hors_service', 'Position hors période de service refusée.', 403);
  }
  if (!closed && session.status !== 'open' && session.status !== 'paused') {
    throw new ClockingError('suivi_hors_service', 'La collecte GPS n’est autorisée que pendant un service.', 403);
  }

  const site = session.siteId
    ? await prisma.site.findUnique({ where: { id: session.siteId } })
    : null;
  const geofence = session.siteId
    ? await prisma.siteGeofence.findUnique({ where: { companyId_siteId: { companyId: session.companyId, siteId: session.siteId } } })
    : null;
  const previous = await prisma.serviceGpsPoint.findFirst({
    where: { companyId: session.companyId, sessionId: session.id },
    orderBy: { capturedAt: 'desc' },
  });
  const gps = verifyGpsProof({
    policy: { ...policy, geofenceRequired: true, blockOutsideGeofence: false, requireFreshProof: false },
    site: site?.data || {},
    geofence,
    proofs: body,
    previousPoint: previous,
  });
  if (!gps.ok && gps.code === 'preuve_gps_invalide') throw new ClockingError(gps.code, gps.reason, 400);

  const ageSeconds = (receivedAt.getTime() - capturedAt.getTime()) / 1000;
  const stale = ageSeconds > (policy.gpsStaleSeconds || 180);
  const mocked = body.mocked === true || body.mock_location === true;
  const status = mocked ? 'mocked' : (stale ? 'stale' : (gps.status || 'recorded'));

  const point = await prisma.serviceGpsPoint.create({
    data: {
      id: randomUUID(),
      companyId: session.companyId,
      sessionId: session.id,
      agentId: agent.id,
      latitude: Number(body.latitude),
      longitude: Number(body.longitude),
      accuracyM: body.accuracy_m != null ? Number(body.accuracy_m) : null,
      capturedAt,
      receivedAt,
      status: gps.classification?.status === 'outside' ? 'outside' : status,
      delayed: closed,
    },
  });

  if (point.status === 'outside') {
    await prisma.$transaction(async (tx) => {
      await recordAutomaticEvent(tx, user, {
        sourceKey: `gps:${session.id}:exit:${point.id}`,
        category: 'sortie_perimetre',
        description: 'Sortie de périmètre détectée',
        agentId: agent.id,
        siteId: session.siteId,
        sessionId: session.id,
        sourceType: 'ServiceGpsPoint',
        sourceId: point.id,
      });
    });
  }

  return {
    id: point.id,
    status: point.status,
    delayed: point.delayed,
    captured_at: point.capturedAt,
    received_at: point.receivedAt,
    mocked: point.status === 'mocked',
    stale: point.status === 'stale',
    exit: point.status === 'outside',
  };
}

export async function lastKnownPosition(user, sessionId) {
  if (!(await canConsultGps(user)) && user.role !== 'agent') {
    throw new ClockingError('gps_non_autorise', 'Consultation GPS non autorisée.', 403);
  }
  const session = await prisma.serviceSession.findUnique({ where: { id: sessionId } });
  if (!session || session.companyId !== user.companyId) throw new ClockingError('session_introuvable', 'Service introuvable.', 404);
  if (user.role === 'agent') {
    const agent = await resolveLinkedAgent(user);
    if (session.agentId !== agent.id) throw new ClockingError('acces_refuse', 'Ce service n’appartient pas à cet agent.', 403);
  }
  const point = await prisma.serviceGpsPoint.findFirst({
    where: { companyId: session.companyId, sessionId: session.id },
    orderBy: { capturedAt: 'desc' },
  });
  await prisma.$transaction(async (tx) => {
    await writeAuditEvent(tx, {
      companyId: session.companyId,
      actorId: user.sub,
      actorEmail: user.email,
      action: 'gps_position_consulted',
      targetType: 'ServiceSession',
      targetId: session.id,
      after: { sessionId: session.id, hasPoint: Boolean(point) },
    });
  });
  if (!point) return null;
  const stale = (Date.now() - point.capturedAt.getTime()) / 1000 > ((session.policySnapshot || {}).gpsStaleSeconds || 180);
  return {
    latitude: point.latitude,
    longitude: point.longitude,
    accuracy_m: point.accuracyM,
    captured_at: point.capturedAt,
    received_at: point.receivedAt,
    status: stale ? 'stale' : point.status,
    delayed: point.delayed,
  };
}
