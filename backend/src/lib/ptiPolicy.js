const DEFAULTS = {
  enabled: false,
  sosManual: true,
  fallDetection: false,
  immobility: false,
  verticality: false,
  periodicCheck: false,
  preAlert: true,
  responseDelaySeconds: 20,
  escalateDelaySeconds: 60,
  onCallRequired: true,
  batteryLowPercent: 20,
  batteryCriticalPercent: 10,
  communicationLossSeconds: 180,
  locationRequired: false,
  pauseProtection: true,
  endProcedure: 'arret_autorise_sans_cloture_alerte',
  checkInIntervalSeconds: 1800,
  checkInResponseSeconds: 60,
  immobilitySeconds: 90,
  immobilityPostProfile: 'travailleur_isole',
  verticalitySeconds: 25,
  fallConfirmSeconds: 8,
  testThresholdsOnly: true,
};

function num(value, fallback, min, max) {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

export function defaultPtiPolicy() {
  return { ...DEFAULTS };
}

export function sanitizePtiPolicy(input = {}) {
  const src = input && typeof input === 'object' ? input : {};
  const next = {
    ...DEFAULTS,
    enabled: src.enabled === true,
    sosManual: src.sosManual !== false,
    fallDetection: src.fallDetection === true,
    immobility: src.immobility === true,
    verticality: src.verticality === true,
    periodicCheck: src.periodicCheck === true,
    preAlert: src.preAlert !== false,
    responseDelaySeconds: num(src.responseDelaySeconds, DEFAULTS.responseDelaySeconds, 5, 180),
    escalateDelaySeconds: num(src.escalateDelaySeconds, DEFAULTS.escalateDelaySeconds, 10, 900),
    onCallRequired: src.onCallRequired !== false,
    batteryLowPercent: num(src.batteryLowPercent, DEFAULTS.batteryLowPercent, 5, 60),
    batteryCriticalPercent: num(src.batteryCriticalPercent, DEFAULTS.batteryCriticalPercent, 1, 40),
    communicationLossSeconds: num(src.communicationLossSeconds, DEFAULTS.communicationLossSeconds, 30, 3600),
    locationRequired: src.locationRequired === true,
    pauseProtection: src.pauseProtection !== false,
    endProcedure: String(src.endProcedure || DEFAULTS.endProcedure),
    checkInIntervalSeconds: num(src.checkInIntervalSeconds, DEFAULTS.checkInIntervalSeconds, 60, 14400),
    checkInResponseSeconds: num(src.checkInResponseSeconds, DEFAULTS.checkInResponseSeconds, 15, 600),
    immobilitySeconds: num(src.immobilitySeconds, DEFAULTS.immobilitySeconds, 15, 3600),
    immobilityPostProfile: String(src.immobilityPostProfile || DEFAULTS.immobilityPostProfile),
    verticalitySeconds: num(src.verticalitySeconds, DEFAULTS.verticalitySeconds, 5, 300),
    fallConfirmSeconds: num(src.fallConfirmSeconds, DEFAULTS.fallConfirmSeconds, 3, 60),
    testThresholdsOnly: true,
    override: src.override === true,
  };
  return next;
}

export function validatePtiPolicy(policy) {
  const errors = [];
  if (policy.batteryCriticalPercent >= policy.batteryLowPercent) {
    errors.push('Le seuil de batterie critique doit être inférieur au seuil de batterie faible.');
  }
  if (policy.escalateDelaySeconds < policy.responseDelaySeconds) {
    errors.push('Le délai d’escalade ne peut pas être plus court que le délai de réponse.');
  }
  if (policy.immobility && policy.immobilityPostProfile === 'poste_fixe' && policy.immobilitySeconds < 300) {
    errors.push('Un poste fixe ne peut pas assimiler une immobilité courte à une détresse.');
  }
  if (policy.locationRequired && policy.sosManual === false) {
    errors.push('Une exigence de localisation ne peut pas désactiver le SOS manuel.');
  }
  if (policy.enabled && policy.sosManual !== true) {
    errors.push('Une protection activée doit conserver le SOS manuel.');
  }
  return { ok: errors.length === 0, errors };
}

export function resolvePtiPolicy(layers = {}) {
  const order = ['company', 'agency', 'site', 'post'];
  let resolved = defaultPtiPolicy();
  const sources = {};
  for (const key of order) {
    const layer = layers[key];
    if (!layer) continue;
    const clean = sanitizePtiPolicy({ ...resolved, ...layer });
    if (layer.override !== true) {
      if (resolved.enabled && clean.enabled === false) clean.enabled = true;
      if (resolved.sosManual && clean.sosManual === false) clean.sosManual = true;
      if (clean.responseDelaySeconds > resolved.responseDelaySeconds && resolved.enabled) {
        clean.responseDelaySeconds = resolved.responseDelaySeconds;
      }
      if (clean.escalateDelaySeconds > resolved.escalateDelaySeconds && resolved.enabled) {
        clean.escalateDelaySeconds = resolved.escalateDelaySeconds;
      }
    }
    resolved = clean;
    sources[key] = true;
  }
  const validation = validatePtiPolicy(resolved);
  return { resolved, sources, valid: validation.ok, validationErrors: validation.errors };
}

export function scopeKey({ agencyId, siteId, postId }) {
  if (postId) return `post:${postId}`;
  if (siteId) return `site:${siteId}`;
  if (agencyId) return `agency:${agencyId}`;
  return 'company';
}
