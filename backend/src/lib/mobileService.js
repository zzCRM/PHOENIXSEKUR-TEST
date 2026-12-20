import { createHash, randomUUID } from 'node:crypto';
import bcrypt from 'bcryptjs';
import { prisma, toApiRecord } from './prisma.js';
import { signToken } from '../middleware/auth.js';
import { resolveLinkedAgent, currentService, ClockingError } from './clockingService.js';
import { listInstructions } from './instructionService.js';
import { listRuns, listSchedules } from './roundService.js';
import { listCategories, listEvents } from './logbookService.js';
import { listIncidents } from './incidentService.js';
import { isCompanyAccessAllowed } from './platform-settings.js';
import { writeAuditEvent } from './auditEvent.js';

const MOBILE_TTL_MS = 12 * 60 * 60 * 1000;

export class MobileError extends Error {
  constructor(code, message, status = 400) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

function hashToken(token) {
  return createHash('sha256').update(String(token)).digest('hex');
}

function tokenHint(token) {
  const value = String(token || '');
  return value.length <= 8 ? '****' : `${value.slice(0, 4)}…${value.slice(-2)}`;
}

export async function mobileLogin({ email, password, platform, device_label: deviceLabel }) {
  if (!email || !password) throw new MobileError('identifiants_requis', 'Email et mot de passe requis.', 400);
  const user = await prisma.user.findUnique({ where: { email: String(email).trim().toLowerCase() } });
  if (!user || !user.isActive) throw new MobileError('identifiants_incorrects', 'Identifiants incorrects.', 401);
  if (user.role !== 'agent') throw new MobileError('role_mobile_refuse', 'L’application mobile est réservée aux agents.', 403);
  const companyOk = await isCompanyAccessAllowed(user.companyId);
  if (!companyOk) throw new MobileError('acces_suspendu', 'Accès suspendu.', 403);
  const valid = await bcrypt.compare(password, user.passwordHash);
  if (!valid) throw new MobileError('identifiants_incorrects', 'Identifiants incorrects.', 401);

  const agent = await resolveLinkedAgent({ sub: user.id, email: user.email, role: user.role, companyId: user.companyId });
  const device = await prisma.mobileDevice.create({
    data: {
      id: randomUUID(),
      companyId: user.companyId,
      userId: user.id,
      platform: platform || 'unknown',
      label: deviceLabel || null,
    },
  });
  const session = await prisma.mobileSession.create({
    data: {
      id: randomUUID(),
      companyId: user.companyId,
      userId: user.id,
      deviceId: device.id,
      expiresAt: new Date(Date.now() + MOBILE_TTL_MS),
    },
  });
  const token = signToken(user, { sid: session.id, expiresIn: '12h' });
  await prisma.$transaction(async (tx) => {
    await writeAuditEvent(tx, {
      companyId: user.companyId,
      actorId: user.id,
      actorEmail: user.email,
      action: 'mobile_login',
      targetType: 'MobileSession',
      targetId: session.id,
      after: { deviceId: device.id, platform: device.platform },
    });
  });
  return {
    access_token: token,
    expires_at: session.expiresAt,
    session_id: session.id,
    device_id: device.id,
    user: {
      id: user.id,
      email: user.email,
      role: user.role,
      company_id: user.companyId,
      first_name: user.firstName,
      last_name: user.lastName,
    },
    agent: { id: agent.id, name: agent.name || agent.nom || null },
  };
}

export async function mobileRefresh(user) {
  if (!user?.sid) throw new MobileError('session_requise', 'Une session mobile est requise pour le renouvellement.', 401);
  const session = await prisma.mobileSession.findUnique({ where: { id: user.sid } });
  if (!session || session.userId !== user.sub || session.revokedAt) {
    throw new MobileError('session_revoquee', 'Session révoquée.', 401);
  }
  if (session.expiresAt <= new Date()) throw new MobileError('session_expiree', 'Session expirée. Reconnectez-vous.', 401);
  if (session.deviceId) {
    const device = await prisma.mobileDevice.findUnique({ where: { id: session.deviceId } });
    if (!device || device.revokedAt) throw new MobileError('appareil_revoque', 'Appareil révoqué.', 401);
  }
  const account = await prisma.user.findUnique({ where: { id: user.sub } });
  if (!account?.isActive) throw new MobileError('compte_inactif', 'Compte inactif.', 401);
  const expiresAt = new Date(Date.now() + MOBILE_TTL_MS);
  await prisma.mobileSession.update({ where: { id: session.id }, data: { expiresAt, lastSeenAt: new Date() } });
  const token = signToken(account, { sid: session.id, expiresIn: '12h' });
  await prisma.$transaction(async (tx) => {
    await writeAuditEvent(tx, {
      companyId: account.companyId,
      actorId: account.id,
      actorEmail: account.email,
      action: 'mobile_refresh',
      targetType: 'MobileSession',
      targetId: session.id,
      after: { expiresAt },
    });
  });
  return { access_token: token, expires_at: expiresAt, session_id: session.id, device_id: session.deviceId };
}

export async function mobileLogout(user) {
  if (user.sid) {
    await prisma.mobileSession.updateMany({
      where: { id: user.sid, userId: user.sub, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }
  return { success: true, tracking_stopped: true };
}

export async function revokeMobileAccess(actor, { user_id: userId, device_id: deviceId, session_id: sessionId }) {
  if (!['admin', 'supervisor', 'superadmin'].includes(actor.role)) {
    throw new MobileError('acces_refuse', 'Révocation réservée à un responsable.', 403);
  }
  const targetUserId = userId || actor.sub;
  if (deviceId) {
    const device = await prisma.mobileDevice.findUnique({ where: { id: deviceId } });
    if (!device || device.companyId !== actor.companyId) throw new MobileError('appareil_introuvable', 'Appareil introuvable.', 404);
    await prisma.mobileDevice.update({ where: { id: device.id }, data: { revokedAt: new Date() } });
    await prisma.mobileSession.updateMany({
      where: { deviceId: device.id, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    await prisma.pushRegistration.updateMany({
      where: { deviceId: device.id, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }
  if (sessionId) {
    const session = await prisma.mobileSession.findUnique({ where: { id: sessionId } });
    if (!session || session.companyId !== actor.companyId) throw new MobileError('session_introuvable', 'Session introuvable.', 404);
    await prisma.mobileSession.update({ where: { id: session.id }, data: { revokedAt: new Date() } });
  }
  if (userId) {
    const user = await prisma.user.findUnique({ where: { id: userId } });
    if (!user || user.companyId !== actor.companyId) throw new MobileError('utilisateur_introuvable', 'Utilisateur introuvable.', 404);
    await prisma.user.update({ where: { id: user.id }, data: { tokenVersion: { increment: 1 } } });
    await prisma.mobileSession.updateMany({
      where: { userId: user.id, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }
  return { revoked: true, user_id: targetUserId };
}

export async function mobileBootstrap(user) {
  const agent = await resolveLinkedAgent(user);
  const service = await currentService(user);
  const missions = await prisma.mission.findMany({ where: { companyId: user.companyId } });
  const planning = missions
    .map(toApiRecord)
    .filter((mission) => mission.agent_id === agent.id || (mission.agent_ids || []).includes(agent.id));
  const siteId = service?.site_id || (agent.site_ids || [])[0] || planning[0]?.site_id || null;
  const instructions = await listInstructions(user, siteId ? { site_id: siteId } : {});
  const rounds = await listRuns(user, {});
  const { visibleSchedulesForAgent } = await import('./randomRoundPlanner.js');
  const schedules = visibleSchedulesForAgent(await listSchedules(user));
  const templates = await prisma.roundTemplate.findMany({
    where: { companyId: user.companyId, ...(siteId ? { siteId } : {}) },
    orderBy: { name: 'asc' },
    take: 50,
  });
  const events = await listEvents(user, {});
  const incidents = (await listIncidents(user)).filter((row) => !row.siteId || !siteId || row.siteId === siteId);
  const categories = await listCategories(user, siteId ? { site_id: siteId } : {});
  const sitePolicy = siteId
    ? await prisma.sitePolicy.findUnique({ where: { companyId_siteId: { companyId: user.companyId, siteId } } })
    : null;
  const policy = {
    ...(sitePolicy?.payload?.prise_de_service || {}),
  };
  const tracking = service ? {
    session_id: service.id,
    status: service.status,
    enabled: false,
    policy: null,
  } : { session_id: null, status: null, enabled: false };
  if (service?.id) {
    const session = await prisma.serviceSession.findUnique({ where: { id: service.id } });
    const snapshot = session?.policySnapshot || {};
    tracking.enabled = snapshot.gpsTrackingEnabled === true
      && (session.status === 'open' || (session.status === 'paused' && snapshot.gpsDuringPause === true));
    tracking.policy = {
      gpsTrackingEnabled: snapshot.gpsTrackingEnabled === true,
      gpsDuringPause: snapshot.gpsDuringPause === true,
      gpsTrackIntervalSeconds: snapshot.gpsTrackIntervalSeconds || 60,
      gpsStaleSeconds: snapshot.gpsStaleSeconds || 180,
      requireInstructionAck: snapshot.requireInstructionAck === true,
    };
    Object.assign(policy, snapshot);
  }
  const mobileSession = user.sid ? await prisma.mobileSession.findUnique({ where: { id: user.sid } }) : null;
  const lastClosed = await prisma.serviceSession.findFirst({
    where: { companyId: user.companyId, agentId: agent.id, status: 'closed' },
    orderBy: { closedAt: 'desc' },
  });
  return {
    session: mobileSession ? {
      id: mobileSession.id,
      expires_at: mobileSession.expiresAt,
      refresh_before: new Date(mobileSession.expiresAt.getTime() - 60 * 60 * 1000),
    } : null,
    last_closed_service: lastClosed ? {
      id: lastClosed.id,
      closed_at: lastClosed.closedAt,
      closed_administratively: Boolean(lastClosed.refusalReason),
      tracking_stopped: true,
    } : null,
    user: { id: user.sub, email: user.email, role: user.role, company_id: user.companyId },
    agent: { id: agent.id, name: agent.name || agent.nom || null, site_ids: agent.site_ids || [] },
    service,
    planning,
    instructions,
    rounds,
    schedules,
    templates,
    events: events.slice(0, 50),
    incidents: incidents.slice(0, 50),
    categories,
    proofs: {
      gpsRequired: policy.gpsRequired === true,
      nfcRequired: policy.nfcRequired === true,
      qrRequired: policy.qrRequired === true,
      photoRequired: policy.photoRequired === true,
      requireInstructionAck: policy.requireInstructionAck === true,
      derogationAllowed: policy.derogationAllowed !== false,
    },
    tracking,
    server_authority: true,
  };
}

export async function registerPush(user, body = {}) {
  if (!body.device_id || !body.token || !body.platform) {
    throw new MobileError('push_invalide', 'Appareil, plateforme et jeton requis.', 400);
  }
  const device = await prisma.mobileDevice.findUnique({ where: { id: body.device_id } });
  if (!device || device.companyId !== user.companyId || device.userId !== user.sub || device.revokedAt) {
    throw new MobileError('appareil_introuvable', 'Appareil introuvable ou révoqué.', 404);
  }
  const tokenHash = hashToken(body.token);
  const existing = await prisma.pushRegistration.findUnique({
    where: { companyId_deviceId_tokenHash: { companyId: user.companyId, deviceId: device.id, tokenHash } },
  });
  if (existing && !existing.revokedAt) return { id: existing.id, registered: true, replayed: true };
  const row = await prisma.pushRegistration.create({
    data: {
      id: randomUUID(),
      companyId: user.companyId,
      userId: user.sub,
      deviceId: device.id,
      platform: body.platform,
      tokenHash,
      tokenHint: tokenHint(body.token),
    },
  });
  return { id: row.id, registered: true, replayed: false, delivery: 'blocked_without_test_certificates' };
}

export async function revokePush(user, registrationId) {
  const row = await prisma.pushRegistration.findUnique({ where: { id: registrationId } });
  if (!row || row.companyId !== user.companyId || row.userId !== user.sub) {
    throw new MobileError('push_introuvable', 'Enregistrement introuvable.', 404);
  }
  await prisma.pushRegistration.update({ where: { id: row.id }, data: { revokedAt: new Date() } });
  return { id: row.id, revoked: true };
}

export async function recordPushReceipt(user, body = {}) {
  const registration = await prisma.pushRegistration.findUnique({ where: { id: body.registration_id } });
  if (!registration || registration.companyId !== user.companyId || registration.userId !== user.sub) {
    throw new MobileError('push_introuvable', 'Enregistrement introuvable.', 404);
  }
  const receipt = await prisma.pushReceipt.create({
    data: {
      id: randomUUID(),
      companyId: user.companyId,
      userId: user.sub,
      registrationId: registration.id,
      kind: body.kind || 'recue',
      payload: { screen: body.screen || null },
      receivedAt: body.kind === 'recue' || body.kind === 'consultee' ? new Date() : null,
      consultedAt: body.kind === 'consultee' ? new Date() : null,
    },
  });
  return {
    id: receipt.id,
    sent: Boolean(receipt.sentAt),
    received: Boolean(receipt.receivedAt),
    consulted: Boolean(receipt.consultedAt),
  };
}

export { ClockingError };
