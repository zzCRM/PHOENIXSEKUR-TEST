import { policyForMoment } from './clockingPolicy.js';
import { verifyGpsProof } from './proofGps.js';
import { verifyNfcProof } from './proofNfc.js';
import { verifyQrProof } from './proofQr.js';
import { inspectPhotoFile } from './proofPhoto.js';
import { prisma } from './prisma.js';

function requiredKinds(policy) {
  const kinds = [];
  if (policy.photoRequired) kinds.push('photo');
  if (policy.nfcRequired) kinds.push('nfc');
  if (policy.qrRequired) kinds.push('qr');
  if (policy.gpsRequired || policy.geofenceRequired) kinds.push('gps');
  return kinds;
}

function imperativeKinds(policy) {
  const kinds = [];
  const gpsRequiredNow = policy.gpsRequired === true || policy.geofenceRequired === true;
  const gpsImperative = gpsRequiredNow && (
    policy.geofenceRequired === true
    || policy.mandatory?.gpsRequired === true
    || policy.mandatory?.geofenceRequired === true
    || policy.blockOutsideGeofence !== false
  );
  if (gpsImperative) kinds.push('gps');
  return kinds;
}

function groupSatisfied(group, results) {
  const logic = group.logic === 'OR' ? 'OR' : 'AND';
  const kinds = group.kinds || [];
  if (!kinds.length) return true;
  if (logic === 'OR') return kinds.some((kind) => results[kind]?.ok);
  return kinds.every((kind) => results[kind]?.ok);
}

export async function verifyClockingProofs({
  policy,
  site,
  proofs = {},
  storedFile = null,
  moment = 'start',
  companyId,
  postId,
  geofence = null,
  previousPoint = null,
}) {
  const effective = policyForMoment(policy, moment);
  if (effective.valid === false) {
    return { ok: false, code: 'politique_invalide', reason: (effective.validationErrors || []).join(' '), verified: [] };
  }

  const results = {};
  const verified = [];
  const refuse = (code, reason, extra = {}) => ({ ok: false, code, reason, verified, ...extra });

  if (effective.photoRequired) {
    if (!proofs.photo_url) results.photo = { ok: false, code: 'preuve_photo_absente', reason: 'Photo obligatoire absente.' };
    else if (!storedFile || storedFile.ownerStatus === 'unowned') {
      results.photo = { ok: false, code: 'preuve_photo_non_verifiable', reason: 'Photo obligatoire non vérifiable côté serveur.' };
    } else {
      const inspected = inspectPhotoFile(storedFile);
      if (!inspected.ok) {
        results.photo = inspected;
      } else if (effective.requireFreshProof && storedFile.createdAt
        && ((Date.now() - new Date(storedFile.createdAt).getTime()) / 1000) > (effective.challengeTtlSeconds || 300)) {
        results.photo = { ok: false, code: 'preuve_photo_obsolete', reason: 'Photo trop ancienne pour cette demande.' };
      } else if (effective.photoReuseForbidden !== false) {
        const reused = await prisma.serviceProof.findFirst({
          where: { companyId, sha256: inspected.sha256 },
        });
        results.photo = reused
          ? { ok: false, code: 'preuve_photo_reutilisee', reason: 'Ce fichier a déjà été utilisé comme preuve.' }
          : { ok: true, sha256: inspected.sha256, mime: inspected.mime };
      } else {
        results.photo = { ok: true, sha256: inspected.sha256, mime: inspected.mime };
      }
    }
  }

  if (effective.nfcRequired) {
    results.nfc = await verifyNfcProof({ companyId, site, postId, proofs, moment });
  }
  if (effective.qrRequired) {
    results.qr = await verifyQrProof({ companyId, siteId: site.id, postId, token: proofs.qr_code });
  }
  if (effective.gpsRequired || effective.geofenceRequired) {
    results.gps = verifyGpsProof({ policy: effective, site, geofence, proofs, previousPoint });
  }

  for (const kind of imperativeKinds(effective)) {
    if (!results[kind]?.ok) {
      const failed = results[kind];
      if (failed) return refuse(failed.code, failed.reason, { gps: results.gps || null });
      return refuse('preuve_insuffisante', 'Une preuve impérative ne peut pas être remplacée par une combinaison OR.');
    }
    verified.push({ kind, result: 'verified', details: results[kind] });
  }

  const groups = Array.isArray(effective.proofGroups) && effective.proofGroups.length
    ? effective.proofGroups
    : [{ logic: effective.proofLogic || 'AND', kinds: requiredKinds(effective) }];

  for (const group of groups) {
    if (groupSatisfied(group, results)) {
      for (const kind of group.kinds || []) {
        if (results[kind]?.ok && !verified.some((item) => item.kind === kind)) {
          verified.push({ kind, result: 'verified', details: results[kind] });
        }
      }
      continue;
    }
    const failed = (group.kinds || []).map((kind) => results[kind]).find((item) => item && !item.ok);
    if (failed) return refuse(failed.code, failed.reason, { gps: results.gps || null });
    return refuse('preuve_insuffisante', 'Les preuves exigées par la politique ne sont pas réunies.');
  }

  if (effective.requireNonce && !proofs.challenge_id) {
    return refuse('challenge_requis', 'Un challenge serveur est requis avant la collecte des preuves.');
  }

  return { ok: true, verified, gps: results.gps || null };
}

export { verifyClockingProofs as default };
