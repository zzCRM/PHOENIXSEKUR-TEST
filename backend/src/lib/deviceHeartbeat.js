import { randomUUID } from 'node:crypto';
import { prisma } from './prisma.js';

export class HeartbeatError extends Error {
  constructor(code, message, status = 400) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

function inferCause(body = {}) {
  if (body.permission_revoked === true) return 'permission_revoquee';
  if (body.network === 'offline') return 'absence_reseau';
  if (body.app_state === 'stopped') return 'application_arretee';
  if (body.cause) return String(body.cause);
  return 'communication_ok';
}

export async function recordDeviceHeartbeat(user, body = {}) {
  if (!user.sid && !body.device_id) throw new HeartbeatError('appareil_requis', 'Appareil requis.', 400);
  let deviceId = body.device_id;
  if (!deviceId && user.sid) {
    const session = await prisma.mobileSession.findUnique({ where: { id: user.sid } });
    deviceId = session?.deviceId;
  }
  const device = await prisma.mobileDevice.findUnique({ where: { id: String(deviceId) } });
  if (!device || device.companyId !== user.companyId || device.userId !== user.sub || device.revokedAt) {
    throw new HeartbeatError('appareil_introuvable', 'Appareil introuvable ou révoqué.', 404);
  }
  const data = {
    companyId: user.companyId,
    deviceId: device.id,
    userId: user.sub,
    sessionId: body.session_id || null,
    appVersion: body.app_version || null,
    permissions: body.permissions || {},
    gpsTracking: body.gps_tracking || null,
    batteryLevel: body.battery_level != null ? Number(body.battery_level) : null,
    syncState: body.sync_state || null,
    pendingEvents: Number(body.pending_events) || 0,
    lastCommunicationAt: new Date(),
    cause: inferCause(body),
  };
  const existing = await prisma.deviceHeartbeat.findUnique({
    where: { companyId_deviceId: { companyId: user.companyId, deviceId: device.id } },
  });
  if (existing) {
    return prisma.deviceHeartbeat.update({ where: { id: existing.id }, data });
  }
  return prisma.deviceHeartbeat.create({ data: { id: randomUUID(), ...data } });
}

export function publicDeviceState(row, { now = new Date(), lossSeconds = 180 } = {}) {
  if (!row) return { state: 'etat_inconnu', cause: 'etat_inconnu' };
  const age = (now.getTime() - row.lastCommunicationAt.getTime()) / 1000;
  if (age > lossSeconds) {
    return {
      state: 'communication_interrompue',
      cause: row.cause === 'communication_ok' ? 'etat_inconnu' : row.cause,
      last_communication_at: row.lastCommunicationAt,
      distinguished: ['permission_revoquee', 'absence_reseau', 'application_arretee'].includes(row.cause),
    };
  }
  return {
    state: 'communication_ok',
    cause: row.cause,
    last_communication_at: row.lastCommunicationAt,
    app_version: row.appVersion,
    battery_level: row.batteryLevel,
    gps_tracking: row.gpsTracking,
    pending_events: row.pendingEvents,
    sync_state: row.syncState,
  };
}
