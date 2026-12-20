import { nfcTagsMatch } from '../../../shared/pointeaux.js';

function distanceMeters(lat1, lon1, lat2, lon2) {
  if ([lat1, lon1, lat2, lon2].some((value) => value == null || Number.isNaN(Number(value)))) return null;
  const radius = 6371000;
  const toRad = (value) => (Number(value) * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a = Math.sin(dLat / 2) ** 2
    + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return radius * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function expectedStartNfc(site) {
  if (site?.nfc_tag_id) return site.nfc_tag_id;
  const hit = (site?.checkpoints_service || []).find((item) => item.actif !== false && item.role === 'debut' && item.nfc_tag_id);
  return hit?.nfc_tag_id || '';
}

function expectedEndNfc(site) {
  if (site?.nfc_tag_fin_id) return site.nfc_tag_fin_id;
  const hit = (site?.checkpoints_service || []).find((item) => item.actif !== false && item.role === 'fin' && item.nfc_tag_id);
  return hit?.nfc_tag_id || site?.nfc_tag_id || '';
}

export function verifyClockingProofs({ policy, site, proofs = {}, storedFile = null, moment = 'start' }) {
  const verified = [];
  const refuse = (code, reason) => ({ ok: false, code, reason, verified });

  if (policy.photoRequired) {
    if (!proofs.photo_url) return refuse('preuve_photo_absente', 'Photo obligatoire absente.');
    if (!storedFile || storedFile.ownerStatus === 'unowned') {
      return refuse('preuve_photo_non_verifiable', 'Photo obligatoire non vérifiable côté serveur.');
    }
    verified.push({ kind: 'photo', result: 'verified' });
  }

  if (policy.nfcRequired) {
    const expected = moment === 'end' ? expectedEndNfc(site) : expectedStartNfc(site);
    if (!expected) return refuse('preuve_nfc_non_verifiable', 'NFC obligatoire non vérifiable : aucun tag de référence sur le site.');
    if (!proofs.nfc_tag_id) return refuse('preuve_nfc_absente', 'Badge NFC obligatoire absent.');
    if (!nfcTagsMatch(expected, proofs.nfc_tag_id)) return refuse('preuve_nfc_invalide', 'Badge NFC incorrect.');
    verified.push({ kind: 'nfc', result: 'verified' });
  }

  if (policy.qrRequired) {
    if (!site?.qr_secret) return refuse('preuve_qr_non_verifiable', 'QR obligatoire non vérifiable côté serveur.');
    if (!proofs.qr_code) return refuse('preuve_qr_absente', 'QR obligatoire absent.');
    if (String(proofs.qr_code) !== String(site.qr_secret)) return refuse('preuve_qr_invalide', 'QR incorrect.');
    verified.push({ kind: 'qr', result: 'verified' });
  }

  if (policy.gpsRequired || policy.geofenceRequired) {
    if (proofs.latitude == null || proofs.longitude == null) {
      return refuse('preuve_gps_absente', 'Position GPS obligatoire absente.');
    }
    if (policy.geofenceRequired || policy.blockOutsideGeofence) {
      if (site?.latitude == null || site?.longitude == null) {
        return refuse('preuve_gps_non_verifiable', 'GPS obligatoire non vérifiable : périmètre du site non configuré.');
      }
      const distance = distanceMeters(proofs.latitude, proofs.longitude, site.latitude, site.longitude);
      const radius = Number(site.geofence_radius) || 200;
      if (distance == null) return refuse('preuve_gps_non_verifiable', 'GPS obligatoire non vérifiable.');
      if (distance > radius) return refuse('hors_perimetre', `Hors périmètre du site (${radius} m).`);
    }
    verified.push({ kind: 'gps', result: 'verified' });
  }

  if (policy.requireFreshProof || policy.requireNonce || policy.requireAntiReplay) {
    return refuse('preuve_lot3_requise', 'Une preuve avancée exigée par la politique n’est pas encore vérifiable. Lot 3 requis.');
  }

  return { ok: true, verified };
}
