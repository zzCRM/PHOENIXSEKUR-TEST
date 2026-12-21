import { prisma, toApiRecord } from './prisma.js';
import { classifyCircle, pointInPolygon } from './geo.js';
import { resolveSupervisionPolicy, policyAllowsNow } from './supervisionPolicy.js';
import { upsertAnomaly, resolveIfCleared } from './alertService.js';
import { enqueueNotification } from './notificationService.js';
import { resolveRecipient } from './onCallService.js';
import { expireDuePendingSessions } from './clockingService.js';

const CONFIRMED = new Set(['open', 'paused']);
const SYSTEM_USER = { sub: 'worker-supervision', email: 'worker@lot6.test', role: 'admin' };

function actorFor(companyId) {
  return { ...SYSTEM_USER, companyId };
}

async function loadPolicies(companyId) {
  return prisma.supervisionPolicy.findMany({ where: { companyId, active: true } });
}

function pickPolicy(rows, { agencyId, siteId, postId, alertType }) {
  const layers = { company: null, agency: null, site: null, post: null };
  for (const row of rows) {
    if (row.alertType !== '*' && row.alertType !== alertType) continue;
    if (!row.agencyId && !row.siteId && !row.postId) layers.company = { ...row.payload, override: row.payload?.override };
    else if (row.agencyId && !row.siteId && !row.postId && row.agencyId === agencyId) layers.agency = row.payload;
    else if (row.siteId && !row.postId && row.siteId === siteId) layers.site = row.payload;
    else if (row.postId && row.postId === postId) layers.post = row.payload;
  }
  return resolveSupervisionPolicy({ ...layers, alertType }).resolved;
}

async function notifyAlert(companyId, alert, policy) {
  const recipient = await resolveRecipient(companyId, { siteId: alert.siteId, agencyId: alert.agencyId });
  if (recipient.missing) {
    await upsertAnomaly(actorFor(companyId), {
      anomalyKey: `no-recipient:${alert.id}`,
      alertType: 'absence_destinataire',
      severity: 'critique',
      title: 'Absence de destinataire pour une alerte',
      siteId: alert.siteId,
      details: { alertId: alert.id, role: recipient.role },
    });
  }
  const target = recipient.user ? `user:${recipient.user.id}` : `interne:${companyId}`;
  for (const channel of policy.channels || ['interne']) {
    await enqueueNotification({
      companyId,
      alertId: alert.id,
      channel,
      recipient: channel === 'interne' ? `interne:${companyId}` : (recipient.user?.email || target),
      payload: { alertId: alert.id, title: alert.title, type: alert.alertType },
      idempotencyKey: `alert:${alert.id}:${channel}:${alert.generation || 1}`,
    });
  }
}

function confirmedSessions(sessions) {
  return sessions.filter((session) => CONFIRMED.has(session.status));
}

function vacationCancelled(vacation) {
  return vacation.status === 'annulee' || Boolean(vacation.cancelledAt);
}

export function gpsPresenceState({ session, point, geofence, policy, now = new Date() }) {
  if (!session || !CONFIRMED.has(session.status)) return { state: 'inconnue', current: false };
  if (!point) return { state: 'inconnue', current: false };
  const age = (now.getTime() - new Date(point.capturedAt).getTime()) / 1000;
  if (age > (policy.gpsStaleSeconds || 180)) {
    return { state: 'obsolete', current: false, captured_at: point.capturedAt };
  }
  if (point.accuracyM != null && point.accuracyM > (policy.gpsMinAccuracyM || 80)) {
    return { state: 'incertaine', current: false, captured_at: point.capturedAt };
  }
  if (point.status === 'mocked') return { state: 'incertaine', current: false, captured_at: point.capturedAt };
  let classification = null;
  if (geofence?.kind === 'polygon' && Array.isArray(geofence.polygon)) {
    classification = pointInPolygon(point.latitude, point.longitude, geofence.polygon) ? 'inside' : 'outside';
  } else if (geofence?.centerLat != null) {
    classification = classifyCircle({
      lat: point.latitude,
      lng: point.longitude,
      accuracyM: point.accuracyM,
      centerLat: geofence.centerLat,
      centerLng: geofence.centerLng,
      radiusM: geofence.radiusM || 200,
    }).status;
  }
  if (classification === 'outside' || point.status === 'outside') {
    return { state: 'hors_zone', current: true, captured_at: point.capturedAt };
  }
  if (classification === 'inside') return { state: 'dans_zone', current: true, captured_at: point.capturedAt };
  return { state: 'incertaine', current: false, captured_at: point.capturedAt };
}

export async function detectCompany(companyId, { now = new Date() } = {}) {
  const user = actorFor(companyId);
  await expireDuePendingSessions(companyId);
  const policies = await loadPolicies(companyId);
  const [vacations, sessions, pauses, gpsPoints, geofences, runs, schedules, instructions, qualifications, agentQualifs, devices, posts, sitePolicies, postPolicies, extensions] = await Promise.all([
    prisma.vacation.findMany({ where: { companyId }, include: { assignments: true } }),
    prisma.serviceSession.findMany({ where: { companyId } }),
    prisma.servicePause.findMany({ where: { companyId, endedAt: null } }),
    prisma.serviceGpsPoint.findMany({ where: { companyId }, orderBy: { capturedAt: 'desc' } }),
    prisma.siteGeofence.findMany({ where: { companyId } }),
    prisma.roundRun.findMany({ where: { companyId }, include: { scans: true, anomalies: true } }),
    prisma.roundSchedule.findMany({ where: { companyId } }),
    prisma.instruction.findMany({ where: { companyId }, include: { versions: { include: { acknowledgements: true } } } }),
    prisma.qualification.findMany({ where: { companyId } }),
    prisma.agentQualification.findMany({ where: { companyId } }),
    prisma.deviceHeartbeat.findMany({ where: { companyId } }),
    prisma.securityPost.findMany({ where: { companyId } }),
    prisma.sitePolicy.findMany({ where: { companyId } }),
    prisma.postPolicy.findMany({ where: { companyId } }),
    prisma.serviceExtension.findMany({ where: { companyId }, orderBy: { createdAt: 'desc' } }),
  ]);

  const lastGpsBySession = new Map();
  for (const point of gpsPoints) {
    if (!lastGpsBySession.has(point.sessionId)) lastGpsBySession.set(point.sessionId, point);
  }
  const geofenceBySite = new Map(geofences.map((row) => [row.siteId, row]));
  const pauseBySession = new Map(pauses.map((row) => [row.sessionId, row]));
  const openAnomalies = new Set();

  async function raise(anomaly, policy) {
    if (!policyAllowsNow(policy, now) && policy.enabled !== false) {
      // Hors plage : on détecte quand même les anomalies critiques de couverture.
      if (anomaly.severity !== 'critique') return null;
    }
    if (policy.enabled === false) return null;
    const result = await upsertAnomaly(user, anomaly);
    openAnomalies.add(anomaly.anomalyKey);
    if (result.created) await notifyAlert(companyId, result.alert, policy);
    return result;
  }

  for (const vacation of vacations) {
    const policy = pickPolicy(policies, { siteId: vacation.siteId, postId: vacation.postId, alertType: 'retard' });
    if (vacationCancelled(vacation)) {
      await resolveIfCleared(user, `late:${vacation.id}`, 'Vacation annulée.');
      await resolveIfCleared(user, `absence:${vacation.id}`, 'Vacation annulée.');
      continue;
    }
    const windowStart = vacation.startsAt;
    const windowEnd = vacation.endsAt;
    if (now < windowStart) continue;
    const assigned = vacation.assignments || [];
    const related = sessions.filter((session) => session.vacationId === vacation.id || (
      session.siteId === vacation.siteId && session.postId === vacation.postId
      && assigned.some((row) => row.agentId === session.agentId)
    ));
    const confirmed = confirmedSessions(related);
    const pendingOnly = related.filter((session) => ['pending', 'derogation_pending'].includes(session.status));
    const lateMs = (policy.lateThresholdMinutes + policy.lateToleranceMinutes) * 60 * 1000;
    const absenceMs = policy.absenceThresholdMinutes * 60 * 1000;

    for (const assignment of assigned) {
      const agentConfirmed = confirmed.find((session) => session.agentId === assignment.agentId);
      const agentPending = pendingOnly.find((session) => session.agentId === assignment.agentId);
      const lateKey = `late:${vacation.id}:${assignment.agentId}`;
      const absenceKey = `absence:${vacation.id}:${assignment.agentId}`;
      if (agentConfirmed) {
        await resolveIfCleared(user, lateKey, 'Présence confirmée.');
        await resolveIfCleared(user, absenceKey, 'Présence confirmée.');
        continue;
      }
      if (now.getTime() - windowStart.getTime() >= absenceMs || now >= windowEnd) {
        await raise({
          anomalyKey: lateKey,
          alertType: 'absence',
          severity: 'critique',
          title: 'Absence détectée',
          siteId: vacation.siteId,
          postId: vacation.postId,
          agentId: assignment.agentId,
          vacationId: vacation.id,
          details: {
            pending_is_not_presence: Boolean(agentPending),
            timezone: vacation.timezone,
            starts_at: vacation.startsAt,
            ends_at: vacation.endsAt,
          },
          logbookCategory: 'absence',
        }, pickPolicy(policies, { siteId: vacation.siteId, postId: vacation.postId, alertType: 'absence' }));
      } else if (now.getTime() - windowStart.getTime() >= lateMs) {
        await raise({
          anomalyKey: lateKey,
          alertType: 'retard',
          severity: policy.severity,
          title: 'Retard détecté',
          siteId: vacation.siteId,
          postId: vacation.postId,
          agentId: assignment.agentId,
          vacationId: vacation.id,
          details: { pending_is_not_presence: Boolean(agentPending), timezone: vacation.timezone },
          logbookCategory: 'retard',
        }, policy);
      }
    }

    const coveragePolicy = pickPolicy(policies, { siteId: vacation.siteId, postId: vacation.postId, alertType: 'couverture' });
    const postPolicy = postPolicies.find((row) => row.postId === vacation.postId)?.payload || {};
    const sitePolicy = sitePolicies.find((row) => row.siteId === vacation.siteId)?.payload || {};
    const requiredQualifications = [...new Set([
      ...(sitePolicy.prise_de_service?.qualifications || sitePolicy.qualifications || []),
      ...(postPolicy.prise_de_service?.qualifications || postPolicy.qualifications || []),
    ].map(String))];
    const covering = confirmed.filter((session) => {
      if (session.postId && session.postId !== vacation.postId) return false;
      if (session.status === 'paused' && coveragePolicy.pauseCoverageCounts !== true) return false;
      if (assigned.length && !assigned.some((row) => row.agentId === session.agentId)) return false;
      if (requiredQualifications.length) {
        const qualified = requiredQualifications.every((qualificationId) => {
          const held = agentQualifs.find((row) => row.agentId === session.agentId && row.qualificationId === qualificationId);
          if (!held) return false;
          if (held.expiresAt && held.expiresAt < now) return false;
          return true;
        });
        if (!qualified) return false;
      }
      return true;
    });
    const expected = vacation.requiredHeadcount || assigned.length || 1;
    const coverageKey = `coverage:${vacation.id}`;
    if (now >= windowStart && now < windowEnd) {
      if (covering.length === 0) {
        await raise({
          anomalyKey: coverageKey,
          alertType: 'poste_decouvert',
          severity: 'critique',
          title: 'Poste totalement découvert',
          siteId: vacation.siteId,
          postId: vacation.postId,
          vacationId: vacation.id,
          details: { expected, present: 0, planned: assigned.length },
          logbookCategory: 'poste_non_couvert',
        }, coveragePolicy);
      } else if (covering.length < expected) {
        await raise({
          anomalyKey: coverageKey,
          alertType: 'sous_effectif',
          severity: 'attention',
          title: 'Sous-effectif',
          siteId: vacation.siteId,
          postId: vacation.postId,
          vacationId: vacation.id,
          details: { expected, present: covering.length, planned: assigned.length },
          logbookCategory: 'poste_non_couvert',
        }, coveragePolicy);
      } else {
        await resolveIfCleared(user, coverageKey, 'Couverture rétablie.');
      }
    }

    if (vacation.replacementOfId) {
      const replaced = confirmedSessions(sessions.filter((session) => session.vacationId === vacation.replacementOfId));
      if (replaced.length === 0 && covering.length === 0 && now >= windowStart) {
        await raise({
          anomalyKey: `relief:${vacation.id}`,
          alertType: 'releve_manquante',
          severity: 'critique',
          title: 'Relève manquante',
          siteId: vacation.siteId,
          postId: vacation.postId,
          vacationId: vacation.id,
          details: { replacementOfId: vacation.replacementOfId },
        }, coveragePolicy);
      }
    }
  }

  for (const session of sessions) {
    const policy = pickPolicy(policies, { siteId: session.siteId, postId: session.postId, alertType: 'service' });
    if (['pending', 'derogation_pending'].includes(session.status) && session.pendingExpiresAt && session.pendingExpiresAt <= now) {
      await raise({
        anomalyKey: `pending-expired:${session.id}`,
        alertType: session.status === 'derogation_pending' ? 'derogation_expiree' : 'pending_expire',
        severity: 'attention',
        title: 'Demande expirée',
        siteId: session.siteId,
        agentId: session.agentId,
        sessionId: session.id,
        details: { status: session.status },
      }, policy);
    }
    if (CONFIRMED.has(session.status) && session.plannedEndAt && session.plannedEndAt < now) {
      const extension = extensions.find((row) => row.sessionId === session.id);
      if (extension && extension.plannedEndAt > now) {
        await resolveIfCleared(user, `end-missing:${session.id}`, 'Prolongation encore valide.');
      } else {
        const extensionExpired = Boolean(extension && extension.plannedEndAt <= now);
        await raise({
          anomalyKey: `end-missing:${session.id}`,
          alertType: extensionExpired ? 'prolongation_depassee' : 'fin_service_manquante',
          severity: 'attention',
          title: extensionExpired ? 'Prolongation dépassée' : 'Fin de service non effectuée',
          siteId: session.siteId,
          agentId: session.agentId,
          sessionId: session.id,
          details: { planned_end_at: session.plannedEndAt, extension_end_at: extension?.plannedEndAt || null, auto_closed: false },
        }, policy);
      }
    }
    if (CONFIRMED.has(session.status) && session.closedAt) {
      await raise({
        anomalyKey: `session-inconsistent:${session.id}`,
        alertType: 'session_incoherente',
        severity: 'attention',
        title: 'Session active incohérente',
        siteId: session.siteId,
        agentId: session.agentId,
        sessionId: session.id,
        details: { status: session.status, closed_at: session.closedAt },
      }, policy);
    }
    const pause = pauseBySession.get(session.id);
    if (pause) {
      const minutes = (now.getTime() - pause.startedAt.getTime()) / 60000;
      if (minutes > (policy.pauseMaxMinutes || 30)) {
        await raise({
          anomalyKey: `pause:${session.id}`,
          alertType: 'pause_excessive',
          severity: 'attention',
          title: 'Pause excessive',
          siteId: session.siteId,
          agentId: session.agentId,
          sessionId: session.id,
          details: { minutes },
        }, policy);
      }
    }
    if (CONFIRMED.has(session.status) && session.policySnapshot?.gpsTrackingEnabled === true) {
      const gpsPolicy = pickPolicy(policies, { siteId: session.siteId, postId: session.postId, alertType: 'gps' });
      const point = lastGpsBySession.get(session.id);
      const presence = gpsPresenceState({
        session,
        point,
        geofence: geofenceBySite.get(session.siteId),
        policy: gpsPolicy,
        now,
      });
      if (presence.state === 'hors_zone') {
        await raise({
          anomalyKey: `gps-exit:${session.id}`,
          alertType: 'sortie_perimetre',
          severity: 'critique',
          title: 'Sortie de périmètre selon la dernière position valide',
          siteId: session.siteId,
          agentId: session.agentId,
          sessionId: session.id,
          details: { presence, not_proof_of_absence: false },
          logbookCategory: 'sortie_perimetre',
        }, gpsPolicy);
      } else {
        await resolveIfCleared(user, `gps-exit:${session.id}`, 'Retour en zone ou position non concluante.');
      }
      if (presence.state === 'obsolete') {
        await raise({
          anomalyKey: `gps-stale:${session.id}`,
          alertType: 'gps_obsolete',
          severity: 'attention',
          title: 'Dernière position obsolète',
          siteId: session.siteId,
          agentId: session.agentId,
          sessionId: session.id,
          details: { presence, presented_as_current: false },
        }, gpsPolicy);
      }
      if (!point || presence.state === 'inconnue') {
        await raise({
          anomalyKey: `gps-missing:${session.id}`,
          alertType: 'gps_indisponible',
          severity: 'attention',
          title: 'Position indisponible',
          siteId: session.siteId,
          agentId: session.agentId,
          sessionId: session.id,
          details: { not_proof_of_physical_absence: true },
        }, gpsPolicy);
      }
      if (point && point.accuracyM != null && point.accuracyM > (gpsPolicy.gpsMinAccuracyM || 80)) {
        await raise({
          anomalyKey: `gps-accuracy:${session.id}`,
          alertType: 'gps_imprecis',
          severity: 'info',
          title: 'Précision GPS insuffisante',
          siteId: session.siteId,
          agentId: session.agentId,
          sessionId: session.id,
          details: { accuracy_m: point.accuracyM },
        }, gpsPolicy);
      }
    }
  }

  for (const schedule of schedules) {
    const policy = pickPolicy(policies, { siteId: schedule.siteId, alertType: 'ronde' });
    const related = runs.filter((run) => run.scheduleId === schedule.id);
    const started = related.find((run) => run.startedAt);
    if (schedule.startsAt && schedule.startsAt < now && !started && schedule.status !== 'annulee') {
      await raise({
        anomalyKey: `round-missed:${schedule.id}`,
        alertType: 'ronde_manquee',
        severity: 'attention',
        title: 'Ronde obligatoire non commencée',
        siteId: schedule.siteId,
        details: { scheduleId: schedule.id, kind: schedule.kind },
        logbookCategory: 'ronde_manquee',
      }, policy);
    }
  }

  for (const run of runs) {
    const policy = pickPolicy(policies, { siteId: run.siteId, postId: run.postId, alertType: 'ronde' });
    const required = (run.rulesSnapshot?.checkpoints || []).filter((checkpoint) => checkpoint.required !== false);
    const scanned = new Set(run.scans.filter((scan) => scan.status === 'ok' || scan.status === 'valide').map((scan) => scan.checkpointId));
    if (['en_cours', 'incomplete', 'terminee'].includes(run.status) && required.some((checkpoint) => !scanned.has(checkpoint.id))) {
      await raise({
        anomalyKey: `round-incomplete:${run.id}`,
        alertType: 'ronde_incomplete',
        severity: 'attention',
        title: 'Ronde incomplète',
        siteId: run.siteId,
        agentId: run.agentId,
        runId: run.id,
        details: { missing: required.filter((checkpoint) => !scanned.has(checkpoint.id)).map((checkpoint) => checkpoint.id) },
        logbookCategory: 'ronde_incomplete',
      }, policy);
    }
    const maxMinutes = run.rulesSnapshot?.maxDurationMinutes;
    if (run.startedAt && !run.endedAt && maxMinutes && (now - run.startedAt) / 60000 > maxMinutes) {
      await raise({
        anomalyKey: `round-overtime:${run.id}`,
        alertType: 'ronde_duree_depassee',
        severity: 'attention',
        title: 'Ronde dépassant sa durée maximale',
        siteId: run.siteId,
        runId: run.id,
      }, policy);
    }
    if (run.status === 'abandonnee') {
      await raise({
        anomalyKey: `round-abandon:${run.id}`,
        alertType: 'ronde_abandonnee',
        severity: 'attention',
        title: 'Ronde abandonnée',
        siteId: run.siteId,
        runId: run.id,
      }, policy);
    }
    if (run.anomalies?.length) {
      await raise({
        anomalyKey: `round-anomaly:${run.id}`,
        alertType: 'ronde_anomalie',
        severity: 'attention',
        title: 'Anomalie déclarée pendant une ronde',
        siteId: run.siteId,
        runId: run.id,
      }, policy);
    }
  }

  const agents = (await prisma.agent.findMany({ where: { companyId } })).map(toApiRecord);
  for (const instruction of instructions) {
    const version = instruction.versions.find((row) => row.version === instruction.currentVersion);
    if (!version) continue;
    const policy = pickPolicy(policies, { siteId: instruction.siteId, postId: instruction.postId, alertType: 'consigne' });
    for (const session of confirmedSessions(sessions).filter((row) => !instruction.siteId || row.siteId === instruction.siteId)) {
      const acked = version.acknowledgements.some((ack) => ack.agentId === session.agentId);
      if (!acked && (instruction.ackRequired || instruction.urgent)) {
        await raise({
          anomalyKey: `instruction:${instruction.id}:${session.agentId}`,
          alertType: instruction.urgent ? 'consigne_urgente' : 'consigne_non_lue',
          severity: instruction.urgent ? 'critique' : 'attention',
          title: instruction.urgent ? 'Consigne urgente non acquittée' : 'Consigne obligatoire non consultée',
          siteId: instruction.siteId,
          agentId: session.agentId,
          sessionId: session.id,
        }, policy);
      }
    }
  }

  for (const session of confirmedSessions(sessions)) {
    const postPolicy = postPolicies.find((row) => row.postId === session.postId)?.payload || {};
    const sitePolicy = sitePolicies.find((row) => row.siteId === session.siteId)?.payload || {};
    const required = [
      ...(sitePolicy.prise_de_service?.qualifications || sitePolicy.qualifications || []),
      ...(postPolicy.prise_de_service?.qualifications || postPolicy.qualifications || []),
    ].map(String);
    for (const qualificationId of [...new Set(required)]) {
      const held = agentQualifs.find((row) => row.agentId === session.agentId && row.qualificationId === qualificationId);
      if (!held) {
        await raise({
          anomalyKey: `qual-missing:${session.agentId}:${qualificationId}`,
          alertType: 'qualification_manquante',
          severity: 'attention',
          title: 'Qualification manquante dans Phoenix',
          siteId: session.siteId,
          postId: session.postId,
          agentId: session.agentId,
          sessionId: session.id,
          details: { official_external_check: false, qualification_id: qualificationId },
        }, pickPolicy(policies, { siteId: session.siteId, postId: session.postId, alertType: 'qualification' }));
      }
    }
  }

  const warningDays = pickPolicy(policies, { alertType: 'qualification' }).qualificationWarningDays || 30;
  for (const held of agentQualifs) {
    if (!held.expiresAt) continue;
    const policy = pickPolicy(policies, { alertType: 'qualification' });
    if (held.expiresAt < now) {
      await raise({
        anomalyKey: `qual-expired:${held.agentId}:${held.qualificationId}`,
        alertType: 'qualification_expiree',
        severity: 'attention',
        title: 'Qualification expirée dans Phoenix',
        agentId: held.agentId,
        details: { official_external_check: false, expires_at: held.expiresAt },
      }, policy);
    } else if ((held.expiresAt.getTime() - now.getTime()) / 86400000 <= warningDays) {
      await raise({
        anomalyKey: `qual-soon:${held.agentId}:${held.qualificationId}`,
        alertType: 'qualification_echeance',
        severity: 'info',
        title: 'Échéance de qualification proche',
        agentId: held.agentId,
        details: { official_external_check: false, expires_at: held.expiresAt },
      }, policy);
    }
  }

  for (const device of devices) {
    const policy = pickPolicy(policies, { alertType: 'appareil' });
    const age = (now.getTime() - device.lastCommunicationAt.getTime()) / 1000;
    if (age > (policy.communicationLossSeconds || 180)) {
      await raise({
        anomalyKey: `device-loss:${device.deviceId}`,
        alertType: 'perte_communication',
        severity: 'attention',
        title: 'Communication interrompue',
        details: {
          cause: device.cause || 'etat_inconnu',
          distinguished: false,
          last_communication_at: device.lastCommunicationAt,
        },
      }, policy);
    } else {
      await resolveIfCleared(user, `device-loss:${device.deviceId}`, 'Communication rétablie.');
    }
    if (device.batteryLevel != null && device.batteryLevel <= (policy.batteryLowPercent || 15)) {
      await raise({
        anomalyKey: `device-battery:${device.deviceId}`,
        alertType: 'batterie_faible',
        severity: 'attention',
        title: 'Batterie faible',
        details: { battery_level: device.batteryLevel },
      }, policy);
    }
  }

  const historical = await prisma.priseDeService.findMany({ where: { companyId } });
  for (const row of historical) {
    const record = toApiRecord(row);
    const open = !record.heure_fin && !record.ended_at && record.status !== 'termine' && record.clocking_status !== 'closed';
    if (open && record.legacy_open === true) {
      await raise({
        anomalyKey: `historical:${row.id}`,
        alertType: 'service_historique_bloquant',
        severity: 'attention',
        title: 'Ancien service historique bloquant',
        details: { prise_id: row.id },
      }, pickPolicy(policies, { alertType: 'service' }));
    }
  }

  const { detectOpsCompany } = await import('./opsDetect.js');
  const ops = await detectOpsCompany(companyId, { now });
  const { detectHrCompany } = await import('./hrDetect.js');
  const hr = await detectHrCompany(companyId, { now });

  return {
    companyId,
    detected: openAnomalies.size,
    agents: agents.length,
    posts: posts.length,
    qualifications: qualifications.length,
    ops: ops.raised,
    hr: hr.raised,
  };
}

export async function detectAllCompanies(options = {}) {
  const companies = await prisma.company.findMany({ select: { id: true } });
  const results = [];
  for (const company of companies) {
    results.push(await detectCompany(company.id, options));
  }
  return results;
}
