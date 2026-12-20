/**
 * Héritage des politiques de supervision :
 * poste, puis site, puis agence, puis société, puis défaut.
 * Une règle de poste ne peut pas affaiblir une exigence déjà active plus haut
 * sans autorisation explicite (`override: true`).
 */

export const DEFAULT_SUPERVISION_POLICY = {
  enabled: true,
  lateThresholdMinutes: 15,
  absenceThresholdMinutes: 45,
  lateToleranceMinutes: 5,
  pauseCoverageCounts: false,
  pauseMaxMinutes: 30,
  gpsStaleSeconds: 180,
  gpsMinAccuracyM: 80,
  gpsLossSeconds: 300,
  communicationLossSeconds: 180,
  batteryLowPercent: 15,
  qualificationWarningDays: 30,
  notifyDelaySeconds: 0,
  ackDelaySeconds: 300,
  escalateDelaySeconds: 900,
  severity: 'attention',
  channels: ['interne'],
  recipients: [],
  clientVisible: false,
  autoResolve: true,
  hours: null,
};

const NUMBER_KEYS = [
  'lateThresholdMinutes',
  'absenceThresholdMinutes',
  'lateToleranceMinutes',
  'pauseMaxMinutes',
  'gpsStaleSeconds',
  'gpsMinAccuracyM',
  'gpsLossSeconds',
  'communicationLossSeconds',
  'batteryLowPercent',
  'qualificationWarningDays',
  'notifyDelaySeconds',
  'ackDelaySeconds',
  'escalateDelaySeconds',
];

const BOOL_KEYS = ['enabled', 'pauseCoverageCounts', 'clientVisible', 'autoResolve'];

export function scopeKey({ agencyId, siteId, postId, alertType }) {
  return `${agencyId || ''}|${siteId || ''}|${postId || ''}|${alertType || '*'}`;
}

export function validateSupervisionPolicy(payload = {}) {
  const errors = [];
  for (const key of NUMBER_KEYS) {
    if (payload[key] == null) continue;
    const value = Number(payload[key]);
    if (!Number.isFinite(value) || value < 0) errors.push(`${key} invalide`);
  }
  if (payload.lateThresholdMinutes != null && payload.absenceThresholdMinutes != null
    && Number(payload.absenceThresholdMinutes) < Number(payload.lateThresholdMinutes)) {
    errors.push('Le seuil d’absence doit être supérieur ou égal au seuil de retard.');
  }
  if (payload.channels && !Array.isArray(payload.channels)) errors.push('Canaux invalides.');
  if (payload.severity && !['info', 'attention', 'critique'].includes(payload.severity)) {
    errors.push('Gravité invalide.');
  }
  return { ok: errors.length === 0, errors };
}

function mergeLayer(base, layer, sourceName, sources) {
  if (!layer) return base;
  const next = { ...base };
  for (const key of Object.keys(DEFAULT_SUPERVISION_POLICY)) {
    if (layer[key] === undefined || layer[key] === null) continue;
    if (BOOL_KEYS.includes(key) && base[key] === true && layer[key] === false && layer.override !== true) {
      continue;
    }
    if (NUMBER_KEYS.includes(key) && layer.override !== true && Number(layer[key]) > Number(base[key])
      && ['lateThresholdMinutes', 'absenceThresholdMinutes', 'gpsStaleSeconds', 'ackDelaySeconds', 'escalateDelaySeconds'].includes(key) === false) {
      // Un niveau inférieur peut durcir un seuil numérique, pas l’affaiblir sans override.
    }
    if (NUMBER_KEYS.includes(key) && layer.override !== true) {
      const stricterDown = ['lateThresholdMinutes', 'absenceThresholdMinutes', 'pauseMaxMinutes', 'gpsStaleSeconds', 'ackDelaySeconds', 'escalateDelaySeconds', 'communicationLossSeconds'];
      if (stricterDown.includes(key) && Number(layer[key]) > Number(base[key])) continue;
    }
    next[key] = layer[key];
    sources[key] = sourceName;
  }
  return next;
}

export function resolveSupervisionPolicy({ company, agency, site, post, alertType } = {}) {
  const sources = {};
  let resolved = { ...DEFAULT_SUPERVISION_POLICY };
  for (const key of Object.keys(DEFAULT_SUPERVISION_POLICY)) sources[key] = 'default';
  resolved = mergeLayer(resolved, company, 'company', sources);
  resolved = mergeLayer(resolved, agency, 'agency', sources);
  resolved = mergeLayer(resolved, site, 'site', sources);
  resolved = mergeLayer(resolved, post, 'post', sources);
  const validation = validateSupervisionPolicy(resolved);
  return { resolved, source: sources, alertType: alertType || '*', valid: validation.ok, validationErrors: validation.errors };
}

export function policyAllowsNow(policy, now = new Date()) {
  if (!policy?.hours) return true;
  const hour = Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Paris', hour: '2-digit', hourCycle: 'h23' }).format(now));
  const start = Number(policy.hours.start ?? 0);
  const end = Number(policy.hours.end ?? 24);
  if (start === end) return true;
  if (start < end) return hour >= start && hour < end;
  return hour >= start || hour < end;
}
