import { prisma, toApiRecord } from './prisma.js';
import { zonedLocalToUtc } from './clockingTime.js';
import { canConsultGps } from './supervisionCenter.js';

const STAFF = new Set(['admin', 'supervisor', 'superadmin']);
const LIVE = new Set(['en_cours', 'suspendue']);

function requireStaff(user) {
  if (!STAFF.has(user.role)) {
    const error = new Error('Centre de supervision réservé aux responsables.');
    error.status = 403;
    error.code = 'acces_refuse';
    throw error;
  }
}

function parisDate(now = new Date()) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Paris',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}

function nextParisDate(day) {
  const [year, month, date] = day.split('-').map(Number);
  const utc = new Date(Date.UTC(year, month - 1, date + 1));
  return utc.toISOString().slice(0, 10);
}

export function parisDayBounds(now = new Date()) {
  const day = parisDate(now);
  return {
    day,
    start: zonedLocalToUtc(day, '00:00:00'),
    end: zonedLocalToUtc(nextParisDate(day), '00:00:00'),
  };
}

function siteName(site) {
  const data = toApiRecord(site);
  return data.name || data.nom || site.id;
}

function agentName(agent) {
  if (!agent) return null;
  const data = toApiRecord(agent);
  const composed = [data.first_name || data.prenom, data.last_name || data.nom].filter(Boolean).join(' ').trim();
  return composed || data.name || data.email || agent.id;
}

function coord(value) {
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function pointCoords(source, allowGps) {
  if (!allowGps || !source) return { latitude: null, longitude: null };
  return {
    latitude: coord(source.latitude ?? source.lat),
    longitude: coord(source.longitude ?? source.lng),
  };
}

function checkpointTrace(run, scans, pointeaux, allowGps) {
  const checkpoints = Array.isArray(run.rulesSnapshot?.checkpoints) ? run.rulesSnapshot.checkpoints : [];
  return checkpoints.map((checkpoint, index) => {
    const scan = scans.find((row) => row.checkpointId === checkpoint.id);
    const pointeau = checkpoint.pointeauId ? pointeaux.get(checkpoint.pointeauId) : null;
    const planned = pointCoords(pointeau ? toApiRecord(pointeau) : checkpoint, allowGps);
    const scanned = pointCoords(scan?.proofs || {}, allowGps);
    return {
      id: checkpoint.id,
      name: checkpoint.name || `Point ${index + 1}`,
      sequence: checkpoint.sequence || index + 1,
      required: checkpoint.required !== false,
      status: scan ? scan.status : 'en_attente',
      scanned_at: scan?.capturedAt || null,
      skip_reason: scan?.skipReason || null,
      latitude: scanned.latitude ?? planned.latitude,
      longitude: scanned.longitude ?? planned.longitude,
      traced: Boolean(scan),
    };
  });
}

function publicRound(run, { scans, anomalies, agents, sites, templates, pointeaux, allowGps }) {
  const checkpoints = checkpointTrace(run, scans, pointeaux, allowGps);
  const traced = checkpoints.filter((row) => row.traced);
  return {
    id: run.id,
    status: run.status,
    live: LIVE.has(run.status),
    agent_id: run.agentId,
    agent_name: agentName(agents.get(run.agentId)),
    site_id: run.siteId,
    site_name: run.siteId && sites.get(run.siteId) ? siteName(sites.get(run.siteId)) : null,
    template_id: run.templateId,
    template_name: run.templateId && templates.get(run.templateId) ? templates.get(run.templateId).name : (run.rulesSnapshot?.free ? 'Ronde libre' : null),
    started_at: run.startedAt,
    ended_at: run.endedAt,
    checkpoints,
    scanned_count: traced.length,
    remaining_count: checkpoints.filter((row) => row.status === 'en_attente').length,
    anomaly_count: anomalies.length,
    path: traced
      .filter((row) => row.latitude != null && row.longitude != null)
      .map((row) => ({ checkpoint_id: row.id, latitude: row.latitude, longitude: row.longitude, scanned_at: row.scanned_at })),
  };
}

export async function supervisionRounds(user, query = {}) {
  requireStaff(user);
  const companyId = user.companyId;
  if (query.company_id && String(query.company_id) !== companyId) {
    const error = new Error('Filtre société hors périmètre.');
    error.status = 403;
    error.code = 'acces_refuse';
    throw error;
  }
  const allowGps = await canConsultGps(user);
  const bounds = parisDayBounds();
  const siteId = query.site_id ? String(query.site_id) : '';
  const [sites, agents, templates, pointeaux, runs] = await Promise.all([
    prisma.site.findMany({ where: { companyId } }),
    prisma.agent.findMany({ where: { companyId } }),
    prisma.roundTemplate.findMany({ where: { companyId } }),
    prisma.pointeau.findMany({ where: { companyId } }),
    prisma.roundRun.findMany({
      where: {
        companyId,
        ...(siteId ? { siteId } : {}),
        OR: [
          { status: { in: ['en_cours', 'suspendue'] } },
          { startedAt: { gte: bounds.start, lt: bounds.end } },
        ],
      },
      include: { scans: { orderBy: { capturedAt: 'asc' } }, anomalies: true },
      orderBy: { startedAt: 'desc' },
      take: 300,
    }),
  ]);
  const siteMap = new Map(sites.map((row) => [row.id, row]));
  if (siteId && !siteMap.has(siteId)) {
    const error = new Error('Site introuvable dans cette société.');
    error.status = 404;
    error.code = 'introuvable';
    throw error;
  }
  const agentMap = new Map(agents.map((row) => [row.id, row]));
  const templateMap = new Map(templates.map((row) => [row.id, row]));
  const pointeauMap = new Map(pointeaux.map((row) => [row.id, row]));
  const mapped = runs.map((run) => publicRound(run, {
    scans: run.scans,
    anomalies: run.anomalies,
    agents: agentMap,
    sites: siteMap,
    templates: templateMap,
    pointeaux: pointeauMap,
    allowGps,
  }));
  return {
    company_id: companyId,
    day: bounds.day,
    timezone: 'Europe/Paris',
    gps_visible: allowGps,
    sites: sites.map((site) => ({ id: site.id, name: siteName(site) })),
    live: mapped.filter((row) => row.live),
    history: mapped.filter((row) => row.started_at && row.started_at >= bounds.start && row.started_at < bounds.end),
  };
}
