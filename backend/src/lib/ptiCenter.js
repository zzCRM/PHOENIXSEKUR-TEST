import { prisma } from './prisma.js';
import { criticalQueueHealth } from './ptiCriticalQueue.js';
import { inventoryLegacyPti, loadResolvedPolicy } from './ptiEngine.js';
import { OPEN_ALERT_STATUSES, TECHNICAL_TYPES } from './ptiState.js';

const STAFF = new Set(['admin', 'supervisor', 'superadmin']);

function requireStaff(user) {
  if (!STAFF.has(user.role)) {
    const error = new Error('Centre PTI réservé aux responsables.');
    error.status = 403;
    throw error;
  }
}

export async function ptiOverview(user) {
  requireStaff(user);
  const companyId = user.companyId;
  const [protections, alerts, devices, queue, worker] = await Promise.all([
    prisma.ptiProtectionSession.findMany({
      where: { companyId, status: { in: ['protection_active', 'protection_degradee', 'protection_indisponible'] } },
    }),
    prisma.ptiAlert.findMany({
      where: { companyId, status: { in: OPEN_ALERT_STATUSES } },
      orderBy: { receivedAt: 'desc' },
      take: 200,
    }),
    prisma.ptiDeviceState.findMany({ where: { companyId } }),
    criticalQueueHealth(),
    prisma.workerHeartbeat.findMany({ orderBy: { lastSeenAt: 'desc' }, take: 5 }),
  ]);
  const distress = alerts.filter((row) => !TECHNICAL_TYPES.has(row.alertType));
  const technical = alerts.filter((row) => TECHNICAL_TYPES.has(row.alertType));
  return {
    test_mode_banner: true,
    certified: false,
    notice: 'Simulation locale. Ce n’est pas un dispositif de protection validé.',
    agents_protection_active: protections.filter((row) => row.status === 'protection_active').length,
    agents_protection_degradee: protections.filter((row) => row.status === 'protection_degradee').length,
    agents_protection_indisponible: protections.filter((row) => row.status === 'protection_indisponible').length,
    open_distress: distress.length,
    unacked_distress: distress.filter((row) => !row.acknowledgedAt).length,
    escalated_distress: distress.filter((row) => row.status === 'escaladee').length,
    interventions: distress.filter((row) => row.status === 'intervention').length,
    technical_alerts: technical.length,
    devices: devices.map((row) => ({
      device_id: row.deviceId,
      agent_id: row.agentId,
      battery_level: row.batteryLevel,
      communication_state: row.communicationState,
      last_communication_at: row.lastCommunicationAt,
      location_state: row.locationState,
      last_latitude: row.locationState === 'inconnue' ? null : row.lastLatitude,
      last_longitude: row.locationState === 'inconnue' ? null : row.lastLongitude,
      cause: row.cause || 'etat_inconnu',
    })),
    distress_alerts: distress,
    technical_alerts_list: technical,
    protections,
    queue,
    worker,
    sound_supported: 'configurable_navigateur',
  };
}

export async function ptiAlertDetail(user, id) {
  requireStaff(user);
  const alert = await prisma.ptiAlert.findUnique({ where: { id } });
  if (!alert || alert.companyId !== user.companyId) {
    const error = new Error('Alerte introuvable.');
    error.status = 404;
    throw error;
  }
  const [events, acks, escalations, interventions, deliveries] = await Promise.all([
    prisma.ptiAlertEvent.findMany({ where: { alertId: id }, orderBy: { createdAt: 'asc' } }),
    prisma.ptiAcknowledgement.findMany({ where: { alertId: id } }),
    prisma.ptiEscalation.findMany({ where: { alertId: id } }),
    prisma.ptiIntervention.findMany({ where: { alertId: id } }),
    prisma.ptiDelivery.findMany({ where: { alertId: id } }),
  ]);
  return {
    alert,
    events,
    acknowledgements: acks,
    escalations,
    interventions,
    deliveries,
    notification_is_not_intervention: true,
    acknowledgement_is_not_resolution: true,
  };
}

export async function ptiHealth() {
  const queue = await criticalQueueHealth();
  return {
    ...queue,
    health_route_is_not_operational_monitoring: true,
    single_points_of_failure: ['api', 'postgresql', 'worker', 'notification_provider', 'reseau_mobile'],
    availability_not_measured: true,
  };
}

export async function ptiInventory(user) {
  requireStaff(user);
  const policy = await loadResolvedPolicy(user.companyId);
  const legacy = await inventoryLegacyPti(user.companyId);
  return { policy, legacy };
}
