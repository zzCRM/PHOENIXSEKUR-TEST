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
];

const NUMBER_KEYS = ['earlyToleranceMinutes', 'lateThresholdMinutes'];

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
  if (layer.version) next.version = layer.version;
  return next;
}

export function resolveClockingPolicy({ site = {}, sitePolicy = {}, postPolicy = {} } = {}) {
  let resolved = { ...DEFAULT_CLOCKING_POLICY, mandatory: {} };
  resolved = applyLayer(resolved, siteCompatibility(site), { relaxAllowed: false });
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
  return resolved;
}
