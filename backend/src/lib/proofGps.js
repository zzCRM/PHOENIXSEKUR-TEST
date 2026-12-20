import {
  classifyCircle,
  classifyPolygon,
  haversineMeters,
  isValidLatitude,
  isValidLongitude,
  validatePolygon,
} from './geo.js';

export function verifyGpsProof({ policy, site, geofence, proofs, previousPoint = null }) {
  if (proofs.latitude == null || proofs.longitude == null) {
    return { ok: false, code: 'preuve_gps_absente', reason: 'Position GPS obligatoire absente.', status: 'unavailable' };
  }
  if (!isValidLatitude(proofs.latitude) || !isValidLongitude(proofs.longitude)) {
    return { ok: false, code: 'preuve_gps_invalide', reason: 'Coordonnées GPS invalides.', status: 'unavailable' };
  }

  const capturedAt = proofs.captured_at ? new Date(proofs.captured_at) : new Date();
  if (Number.isNaN(capturedAt.getTime())) {
    return { ok: false, code: 'preuve_gps_invalide', reason: 'Heure de capture GPS invalide.', status: 'unavailable' };
  }
  const ageSeconds = (Date.now() - capturedAt.getTime()) / 1000;
  if (policy.requireFreshProof && ageSeconds > (policy.gpsMaxAgeSeconds || 60)) {
    return { ok: false, code: 'preuve_gps_obsolete', reason: 'Position GPS obsolète.', status: 'stale' };
  }

  const accuracy = proofs.accuracy_m ?? proofs.accuracy ?? null;
  if (accuracy != null && Number(accuracy) > (policy.gpsMaxAccuracyM || 50)) {
    return { ok: false, code: 'preuve_gps_imprecise', reason: 'Précision GPS incompatible avec la politique.', status: 'uncertain' };
  }

  const polygon = geofence?.kind === 'polygon' ? geofence.polygon : policy.geofencePolygon;
  const needsFence = policy.geofenceRequired || policy.blockOutsideGeofence;
  let classification = { status: 'inside', distance: null };

  if (needsFence) {
    if (polygon) {
      const valid = validatePolygon(polygon);
      if (!valid.ok) return { ok: false, code: valid.code, reason: valid.reason, status: 'unavailable' };
      classification = classifyPolygon({
        lat: Number(proofs.latitude),
        lng: Number(proofs.longitude),
        accuracyM: accuracy,
        points: valid.points,
      });
    } else {
      const centerLat = geofence?.centerLat ?? site?.latitude;
      const centerLng = geofence?.centerLng ?? site?.longitude;
      const radius = geofence?.radiusM ?? policy.gpsRadiusM ?? site?.geofence_radius;
      if (centerLat == null || centerLng == null || !radius) {
        return { ok: false, code: 'preuve_gps_non_verifiable', reason: 'GPS obligatoire non vérifiable : périmètre du site non configuré.', status: 'unavailable' };
      }
      classification = classifyCircle({
        lat: Number(proofs.latitude),
        lng: Number(proofs.longitude),
        accuracyM: accuracy,
        centerLat: Number(centerLat),
        centerLng: Number(centerLng),
        radiusM: Number(radius),
      });
    }
  }

  const flags = [];
  if (proofs.mocked === true) flags.push('localisation_simulee_declaree');
  if (previousPoint) {
    const dt = Math.max(1, (capturedAt.getTime() - new Date(previousPoint.capturedAt).getTime()) / 1000);
    const jump = haversineMeters(
      Number(proofs.latitude),
      Number(proofs.longitude),
      Number(previousPoint.latitude),
      Number(previousPoint.longitude),
    );
    if (jump != null && dt < 5 && jump > 2000) flags.push('deplacement_incoherent');
    if (
      Number(previousPoint.latitude) === Number(proofs.latitude)
      && Number(previousPoint.longitude) === Number(proofs.longitude)
      && dt < 1
    ) {
      flags.push('coordonnees_repetees');
    }
  }

  if (classification.status === 'outside' && policy.blockOutsideGeofence) {
    return { ok: false, code: 'hors_perimetre', reason: 'Position hors périmètre.', status: 'outside', classification, flags };
  }
  if ((classification.status === 'uncertain' || classification.status === 'boundary') && policy.blockOutsideGeofence) {
    return {
      ok: false,
      code: 'preuve_gps_incertaine',
      reason: 'L’incertitude GPS empêche de confirmer une présence intérieure. Nouvelle acquisition ou dérogation requise.',
      status: classification.status,
      classification,
      flags,
    };
  }

  return {
    ok: true,
    status: classification.status,
    classification,
    flags,
    note: 'Une coordonnée fournie par le navigateur n’est pas une preuve infalsifiable.',
  };
}
