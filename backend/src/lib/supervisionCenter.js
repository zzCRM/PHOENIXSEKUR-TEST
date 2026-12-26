import { prisma, toApiRecord } from './prisma.js';
import { gpsPresenceState } from './supervisionDetect.js';
import { resolveSupervisionPolicy } from './supervisionPolicy.js';
import { publicDeviceState } from './deviceHeartbeat.js';
import { workerHealth } from './workerEngine.js';
import { writeAuditEvent } from './auditEvent.js';
import { findAgentFiche } from './access.js';
import { resolveEffective } from '../../../shared/rolePermissions.js';

const STAFF = new Set(['admin', 'supervisor', 'superadmin']);

function requireStaff(user) {
  if (!STAFF.has(user.role)) {
    const error = new Error('Centre de supervision réservé aux responsables.');
    error.status = 403;
    error.code = 'acces_refuse';
    throw error;
  }
}

export async function canConsultGps(user) {
  if (['admin', 'superadmin'].includes(user.role)) return true;
  if (user.role !== 'supervisor') return false;
  const agents = (await prisma.agent.findMany({ where: { companyId: user.companyId } })).map(toApiRecord);
  const fiche = findAgentFiche(user, agents);
  if (!fiche) return false;
  const settings = (await prisma.companySettings.findMany({ where: { companyId: user.companyId } })).map(toApiRecord);
  const rolesRow = settings.find((row) => row.kind === 'roles_acces' || String(row.id || '').startsWith('roles-acces-'));
  return resolveEffective(fiche, rolesRow?.roles || []).grants['gps.consulter'] === true;
}

function matchesPeriod(date, query) {
  if (!date) return true;
  const value = new Date(date).getTime();
  if (query.from && value < new Date(query.from).getTime()) return false;
  if (query.to && value > new Date(query.to).getTime()) return false;
  return true;
}

export async function supervisionOverview(user, query = {}) {
  requireStaff(user);
  const companyId = user.companyId;
  if (query.company_id && String(query.company_id) !== companyId) {
    const error = new Error('Filtre société hors périmètre.');
    error.status = 403;
    error.code = 'acces_refuse';
    throw error;
  }
  const now = new Date();
  const siteFilter = query.site_id ? { siteId: String(query.site_id) } : {};
  const [vacations, sessions, runs, alerts, incidents, sites, posts, devices] = await Promise.all([
    prisma.vacation.findMany({ where: { companyId, ...siteFilter }, include: { assignments: true } }),
    prisma.serviceSession.findMany({ where: { companyId, ...siteFilter } }),
    prisma.roundRun.findMany({ where: { companyId, ...siteFilter } }),
    prisma.operationalAlert.findMany({ where: { companyId, status: { notIn: ['resolue', 'cloturee', 'annulee'] } } }),
    prisma.incidentCase.findMany({ where: { companyId, status: { not: 'cloture' } } }),
    prisma.site.findMany({ where: { companyId } }),
    prisma.securityPost.findMany({ where: { companyId, ...(query.site_id ? { siteId: String(query.site_id) } : {}) } }),
    prisma.deviceHeartbeat.findMany({ where: { companyId } }),
  ]);
  const siteIds = new Set(sites.filter((site) => {
    const data = toApiRecord(site);
    if (query.client_id && String(data.client_id || data.clientId || '') !== String(query.client_id)) return false;
    if (query.agency_id && String(data.agency_id || data.agencyId || '') !== String(query.agency_id)) return false;
    if (query.site_id && site.id !== String(query.site_id)) return false;
    return true;
  }).map((site) => site.id));
  const filteredVacations = vacations.filter((row) => siteIds.has(row.siteId) && (!query.post_id || row.postId === String(query.post_id)));
  const filteredSessions = sessions.filter((row) => (!row.siteId || siteIds.has(row.siteId))
    && (!query.post_id || row.postId === String(query.post_id))
    && (!query.agent_id || row.agentId === String(query.agent_id))
    && (!query.agency_id || row.agencyId === String(query.agency_id)));
  const filteredRuns = runs.filter((row) => (!row.siteId || siteIds.has(row.siteId))
    && (!query.agent_id || row.agentId === String(query.agent_id)));
  const filteredAlerts = alerts.filter((row) => (!row.siteId || siteIds.has(row.siteId))
    && (!query.post_id || row.postId === String(query.post_id))
    && (!query.agent_id || row.agentId === String(query.agent_id))
    && (!query.agency_id || row.agencyId === String(query.agency_id))
    && (!query.client_id || row.clientId === String(query.client_id))
    && (!query.alert_type || row.alertType === String(query.alert_type))
    && (!query.severity || row.severity === String(query.severity))
    && (!query.status || row.status === String(query.status))
    && matchesPeriod(row.openedAt, query));
  const filteredPosts = posts.filter((row) => siteIds.has(row.siteId) && (!query.post_id || row.id === String(query.post_id)));
  const expectedAgents = new Set();
  for (const vacation of filteredVacations) {
    if (vacation.status === 'annulee' || vacation.cancelledAt) continue;
    if (vacation.startsAt <= now && vacation.endsAt > now) {
      for (const assignment of vacation.assignments) {
        if (!query.agent_id || assignment.agentId === String(query.agent_id)) expectedAgents.add(assignment.agentId);
      }
    }
  }
  const inService = filteredSessions.filter((row) => row.status === 'open');
  const paused = filteredSessions.filter((row) => row.status === 'paused');
  const confirmedIds = new Set([...inService, ...paused].map((row) => row.agentId));
  const late = filteredAlerts.filter((row) => row.alertType === 'retard');
  const absent = filteredAlerts.filter((row) => row.alertType === 'absence');
  const uncovered = filteredAlerts.filter((row) => ['poste_decouvert', 'sous_effectif'].includes(row.alertType));
  const health = await workerHealth();
  return {
    company_id: companyId,
    expected_agents: expectedAgents.size,
    agents_in_service: inService.length,
    agents_paused: paused.length,
    agents_absent: absent.length,
    agents_late: late.length,
    active_sites: new Set([...inService, ...paused].map((row) => row.siteId).filter(Boolean)).size,
    covered_posts: filteredPosts.filter((post) => [...inService].some((session) => session.postId === post.id)).length,
    uncovered_posts: uncovered.length,
    rounds_planned: await prisma.roundSchedule.count({ where: { companyId, ...(query.site_id ? { siteId: String(query.site_id) } : {}) } }),
    rounds_in_progress: filteredRuns.filter((row) => row.status === 'en_cours').length,
    rounds_incomplete: filteredAlerts.filter((row) => row.alertType === 'ronde_incomplete').length,
    open_alerts: filteredAlerts.length,
    critical_alerts: filteredAlerts.filter((row) => row.severity === 'critique').length,
    unacked_alerts: filteredAlerts.filter((row) => !row.acknowledgedAt).length,
    open_incidents: incidents.filter((row) => !query.site_id || row.siteId === String(query.site_id)).length,
    worker: health,
    devices: devices.map((row) => publicDeviceState(row)),
    pending_is_not_presence: filteredSessions.filter((row) => ['pending', 'derogation_pending'].includes(row.status)).length,
    confirmed_agent_ids: [...confirmedIds],
    sites: siteIds.size,
  };
}

export async function supervisionMap(user, query = {}) {
  requireStaff(user);
  if (!(await canConsultGps(user))) {
    const error = new Error('Consultation GPS non autorisée.');
    error.status = 403;
    error.code = 'gps_non_autorise';
    throw error;
  }
  const companyId = user.companyId;
  const now = new Date();
  const sessions = await prisma.serviceSession.findMany({
    where: { companyId, status: { in: ['open', 'paused'] }, ...(query.site_id ? { siteId: String(query.site_id) } : {}) },
  });
  const sites = await prisma.site.findMany({ where: { companyId } });
  const geofences = await prisma.siteGeofence.findMany({ where: { companyId } });
  const policy = resolveSupervisionPolicy({}).resolved;
  const markers = [];
  for (const session of sessions) {
    if (session.status === 'paused' && session.policySnapshot?.gpsDuringPause !== true) continue;
    if (session.policySnapshot?.gpsTrackingEnabled !== true) continue;
    const point = await prisma.serviceGpsPoint.findFirst({
      where: { companyId, sessionId: session.id },
      orderBy: { capturedAt: 'desc' },
    });
    const geofence = geofences.find((row) => row.siteId === session.siteId);
    const presence = gpsPresenceState({ session, point, geofence, policy, now });
    markers.push({
      session_id: session.id,
      site_id: session.siteId,
      agent_ref: session.agentId ? `agent:${session.agentId.slice(-4)}` : null,
      presence: presence.state,
      current: presence.current === true,
      captured_at: point?.capturedAt || null,
      received_at: point?.receivedAt || null,
      accuracy_m: point?.accuracyM || null,
      latitude: presence.current ? point?.latitude : null,
      longitude: presence.current ? point?.longitude : null,
      last_known_latitude: point?.latitude || null,
      last_known_longitude: point?.longitude || null,
      stale: presence.state === 'obsolete',
    });
  }
  await prisma.$transaction(async (tx) => {
    await writeAuditEvent(tx, {
      companyId,
      actorId: user.sub,
      actorEmail: user.email,
      action: 'supervision_map_consulted',
      targetType: 'OperationalSnapshot',
      targetId: companyId,
      after: { markers: markers.length },
    });
  });
  return {
    sites: sites.map((site) => {
      const data = toApiRecord(site);
      const geofence = geofences.find((row) => row.siteId === site.id);
      return {
        id: site.id,
        name: data.name || data.nom || site.id,
        latitude: data.latitude || data.lat || null,
        longitude: data.longitude || data.lng || null,
        geofence: geofence || null,
      };
    }),
    agents: markers,
    client_portal_auto_share: false,
  };
}

export async function saveSupervisionPolicy(user, body = {}) {
  requireStaff(user);
  const { scopeKey, validateSupervisionPolicy } = await import('./supervisionPolicy.js');
  const validation = validateSupervisionPolicy(body.payload || {});
  if (!validation.ok) {
    const error = new Error(validation.errors.join(' '));
    error.status = 400;
    error.code = 'politique_invalide';
    throw error;
  }
  const key = scopeKey(body);
  const existing = await prisma.supervisionPolicy.findUnique({
    where: { companyId_scopeKey: { companyId: user.companyId, scopeKey: key } },
  });
  const data = {
    companyId: user.companyId,
    scopeKey: key,
    agencyId: body.agencyId || body.agency_id || null,
    siteId: body.siteId || body.site_id || null,
    postId: body.postId || body.post_id || null,
    alertType: body.alertType || body.alert_type || '*',
    payload: body.payload || {},
    active: body.active !== false,
    updatedBy: user.sub,
  };
  if (existing) return prisma.supervisionPolicy.update({ where: { id: existing.id }, data });
  const { randomUUID } = await import('node:crypto');
  return prisma.supervisionPolicy.create({ data: { id: randomUUID(), ...data } });
}
