/**
 * Héritage des politiques de prise de service.
 * Le poste peut durcir une règle du site. Il ne peut pas affaiblir
 * une exigence obligatoire du site sans autorisation explicite.
 */

const BOOL_KEYS = [
  'vacationRequired',
  'freeMode',
  'gpsRequired',
  'geofenceRequired',
  'nfcRequired',
  'qrRequired',
  'photoRequired',
  'derogationAllowed',
  'offlinePendingAllowed',
  'pauseAllowed',
  'blockOutsideGeofence',
  'requireFreshProof',
  'requireNonce',
  'requireAntiReplay',
  'gpsTrackingEnabled',
  'gpsDuringPause',
  'exitAlertEnabled',
  'photoReuseForbidden',
  'endGpsRequired',
  'endNfcRequired',
  'endQrRequired',
  'endPhotoRequired',
  'requireInstructionAck',
];

const NUMBER_KEYS = [
  'earlyToleranceMinutes',
  'lateThresholdMinutes',
  'gpsRadiusM',
  'gpsMaxAccuracyM',
  'gpsMaxAgeSeconds',
  'gpsTrackIntervalSeconds',
  'gpsStaleSeconds',
  'pendingTtlMinutes',
  'challengeTtlSeconds',
];

export const DEFAULT_CLOCKING_POLICY = {
  vacationRequired: true,
  freeMode: false,
  earlyToleranceMinutes: 0,
  lateThresholdMinutes: 15,
  pauseAllowed: true,
  qualifications: [],
  gpsRequired: false,
  geofenceRequired: false,
  nfcRequired: false,
  qrRequired: false,
  photoRequired: false,
  derogationAllowed: true,
  offlinePendingAllowed: false,
  blockOutsideGeofence: true,
  requireFreshProof: false,
  requireNonce: false,
  requireAntiReplay: false,
  gpsTrackingEnabled: false,
  gpsDuringPause: false,
  exitAlertEnabled: false,
  photoReuseForbidden: true,
  endGpsRequired: false,
  endNfcRequired: false,
  endQrRequired: false,
  endPhotoRequired: false,
  requireInstructionAck: false,
  gpsRadiusM: 200,
  gpsMaxAccuracyM: 50,
  gpsMaxAgeSeconds: 60,
  gpsTrackIntervalSeconds: 60,
  gpsStaleSeconds: 180,
  pendingTtlMinutes: 30,
  challengeTtlSeconds: 300,
  proofLogic: 'AND',
  proofGroups: [],
  mandatory: {},
  version: 'default',
};

function asObject(value) {
  return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
}

function siteCompatibility(site = {}) {
  const mapped = {};
  if (site.prise_service_mode === 'nfc' || site.pointage_arrivee) mapped.nfcRequired = true;
  if (site.prise_service_mode === 'geolocalisation') {
    mapped.gpsRequired = true;
    mapped.geofenceRequired = true;
  }
  if (site.prise_service_photo === true) mapped.photoRequired = true;
  if (Number.isFinite(Number(site.geofence_radius))) mapped.gpsRadiusM = Number(site.geofence_radius);
  return mapped;
}

function readLayer(payload = {}) {
  const source = asObject(payload.prise_de_service || payload);
  const layer = {};
  for (const key of BOOL_KEYS) {
    if (typeof source[key] === 'boolean') layer[key] = source[key];
  }
  for (const key of NUMBER_KEYS) {
    if (Number.isFinite(Number(source[key]))) layer[key] = Number(source[key]);
  }
  if (Array.isArray(source.qualifications)) layer.qualifications = source.qualifications.map(String);
  if (source.mandatory && typeof source.mandatory === 'object') layer.mandatory = { ...source.mandatory };
  if (source.version) layer.version = String(source.version);
  if (source.allowPostRelaxation === true) layer.allowPostRelaxation = true;
  if (source.proofLogic === 'AND' || source.proofLogic === 'OR') layer.proofLogic = source.proofLogic;
  if (Array.isArray(source.proofGroups)) layer.proofGroups = source.proofGroups;
  if (source.geofencePolygon) layer.geofencePolygon = source.geofencePolygon;
  return layer;
}

function applyLayer(base, layer, { relaxAllowed }) {
  const next = { ...base, mandatory: { ...(base.mandatory || {}) } };
  for (const key of BOOL_KEYS) {
    if (layer[key] === undefined) continue;
    const mandatory = base.mandatory?.[key] === true || layer.mandatory?.[key] === true;
    if (mandatory && base[key] === true && layer[key] === false && !relaxAllowed) {
      next[key] = true;
    } else {
      next[key] = layer[key];
    }
    if (layer.mandatory?.[key] === true) next.mandatory[key] = true;
  }
  for (const key of NUMBER_KEYS) {
    if (layer[key] !== undefined) next[key] = layer[key];
  }
  if (layer.qualifications) {
    next.qualifications = [...new Set([...(base.qualifications || []), ...layer.qualifications])];
  }
  if (layer.proofLogic) next.proofLogic = layer.proofLogic;
  if (layer.proofGroups) next.proofGroups = layer.proofGroups;
  if (layer.geofencePolygon) next.geofencePolygon = layer.geofencePolygon;
  if (layer.version) next.version = layer.version;
  return next;
}

export function validateClockingPolicy(policy) {
  const errors = [];
  if (policy.gpsRequired && policy.geofenceRequired && !(policy.gpsRadiusM > 0) && !policy.geofencePolygon) {
    errors.push('Un périmètre GPS exige un rayon ou un polygone.');
  }
  if (policy.gpsMaxAccuracyM != null && policy.gpsMaxAccuracyM <= 0) {
    errors.push('L’incertitude GPS maximale doit être positive.');
  }
  if (policy.proofLogic && !['AND', 'OR'].includes(policy.proofLogic)) {
    errors.push('La combinaison de preuves doit être AND ou OR.');
  }
  if (policy.freeMode && policy.mandatory?.gpsRequired && policy.gpsRequired === false) {
    errors.push('Le mode libre ne peut pas retirer une preuve GPS obligatoire.');
  }
  if (policy.gpsTrackingEnabled && !(policy.gpsTrackIntervalSeconds > 0)) {
    errors.push('Le suivi GPS exige une fréquence de remontée positive.');
  }
  if (Array.isArray(policy.proofGroups)) {
    for (const group of policy.proofGroups) {
      if (!group || !['AND', 'OR'].includes(group.logic) || !Array.isArray(group.kinds) || !group.kinds.length) {
        errors.push('Chaque combinaison de preuves doit définir AND ou OR et au moins une preuve.');
      }
    }
  }
  return { ok: errors.length === 0, errors };
}

export function resolveClockingPolicy({ site = {}, sitePolicy = {}, postPolicy = {} } = {}) {
  let resolved = { ...DEFAULT_CLOCKING_POLICY, mandatory: {} };
  resolved = applyLayer(resolved, siteCompatibility(site), { relaxAllowed: false });
  if (site.prise_de_service_policy) {
    resolved = applyLayer(resolved, readLayer(site.prise_de_service_policy), { relaxAllowed: false });
  }
  if (Array.isArray(site.geofence_polygon) && site.geofence_polygon.length >= 3) {
    resolved.geofencePolygon = site.geofence_polygon;
  }
  const siteLayer = readLayer(sitePolicy);
  resolved = applyLayer(resolved, siteLayer, { relaxAllowed: false });
  for (const key of BOOL_KEYS) {
    if (resolved[key] === true) resolved.mandatory[key] = siteLayer.mandatory?.[key] !== false;
  }
  const postLayer = readLayer(postPolicy);
  const relaxAllowed = siteLayer.allowPostRelaxation === true && postLayer.relaxAuthorized === true;
  resolved = applyLayer(resolved, postLayer, { relaxAllowed });
  if (resolved.freeMode) {
    resolved.vacationRequired = resolved.mandatory.vacationRequired === true ? true : resolved.vacationRequired && !resolved.freeMode;
  }
  if (resolved.mandatory.nfcRequired) resolved.nfcRequired = true;
  if (resolved.mandatory.gpsRequired) resolved.gpsRequired = true;
  if (resolved.mandatory.geofenceRequired) resolved.geofenceRequired = true;
  if (resolved.mandatory.photoRequired) resolved.photoRequired = true;
  if (resolved.mandatory.qrRequired) resolved.qrRequired = true;
  if (resolved.mandatory.requireFreshProof) resolved.requireFreshProof = true;
  if (resolved.mandatory.requireNonce) resolved.requireNonce = true;
  if (resolved.mandatory.requireAntiReplay) resolved.requireAntiReplay = true;
  if (resolved.gpsRequired || resolved.nfcRequired || resolved.qrRequired || resolved.photoRequired) {
    resolved.requireNonce = true;
    resolved.requireAntiReplay = true;
    resolved.requireFreshProof = true;
  }
  const validity = validateClockingPolicy(resolved);
  resolved.valid = validity.ok;
  resolved.validationErrors = validity.errors;
  return resolved;
}

export function policyForMoment(policy, moment = 'start') {
  if (moment !== 'end') return policy;
  const endProofRequired = policy.endGpsRequired === true
    || policy.endNfcRequired === true
    || policy.endQrRequired === true
    || policy.endPhotoRequired === true;
  return {
    ...policy,
    gpsRequired: policy.endGpsRequired === true,
    nfcRequired: policy.endNfcRequired === true,
    qrRequired: policy.endQrRequired === true,
    photoRequired: policy.endPhotoRequired === true,
    geofenceRequired: policy.endGpsRequired === true && policy.geofenceRequired === true,
    requireNonce: endProofRequired,
    requireAntiReplay: endProofRequired,
    requireFreshProof: endProofRequired,
    proofGroups: [],
    proofLogic: 'AND',
  };
}
