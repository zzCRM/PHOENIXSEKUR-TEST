/**
 * Moteur expérimental. Aucun seuil n’est présenté comme réglementaire.
 * L’algorithme n’est pas validé sans essais physiques contrôlés.
 */

export function magnitude(x, y, z) {
  return Math.sqrt((Number(x) || 0) ** 2 + (Number(y) || 0) ** 2 + (Number(z) || 0) ** 2);
}

export function tiltFromVertical(x, y, z) {
  const mag = magnitude(x, y, z);
  if (mag < 4) return 0;
  const cos = Math.min(1, Math.abs(Number(y) || 0) / mag);
  return (Math.acos(cos) * 180) / Math.PI;
}

export function detectFall(samples, { impactG = 22, flatMin = 58 } = {}) {
  if (!Array.isArray(samples) || samples.length < 5) {
    return { detected: false, reason: 'echantillons_insuffisants' };
  }
  const last = samples[samples.length - 1];
  const recent = samples.filter((sample) => last.t - sample.t <= 900);
  const impact = recent.some((sample) => Number(sample.mag) >= impactG);
  const flat = Number(last.tilt) >= flatMin;
  if (impact && flat) return { detected: true, reason: 'choc_puis_position_anormale', experimental: true };
  return { detected: false, reason: impact ? 'choc_sans_confirmation' : 'aucun_choc', experimental: true };
}

export function detectImmobility(samples, { threshold = 0.35, durationMs = 90000 } = {}) {
  if (!Array.isArray(samples) || samples.length < 3) {
    return { detected: false, reason: 'echantillons_insuffisants', phone_only: true };
  }
  const last = samples[samples.length - 1];
  const window = samples.filter((sample) => last.t - sample.t <= durationMs);
  if (window.length < 3) return { detected: false, reason: 'fenetre_incomplete', phone_only: true };
  const still = window.every((sample) => Number(sample.delta || 0) <= threshold);
  return {
    detected: still,
    reason: still ? 'telephone_immobile' : 'mouvement_reprise',
    phone_only: true,
    person_immobile_not_assumed: true,
  };
}

export function detectVerticalityLoss(samples, { tiltMin = 60, durationMs = 25000 } = {}) {
  if (!Array.isArray(samples) || samples.length < 3) {
    return { detected: false, reason: 'echantillons_insuffisants', body_position_not_assumed: true };
  }
  const last = samples[samples.length - 1];
  const window = samples.filter((sample) => last.t - sample.t <= durationMs);
  const abnormal = window.length >= 3 && window.every((sample) => Number(sample.tilt) >= tiltMin);
  return {
    detected: abnormal,
    reason: abnormal ? 'orientation_telephone_anormale' : 'orientation_non_confirmee',
    body_position_not_assumed: true,
  };
}

export const SENSOR_LIMITS = {
  fall: 'Faux positifs possibles : téléphone tombé, posé brusquement, poche. Faux négatifs possibles : téléphone sur table, application tuée, capteur indisponible.',
  immobility: 'L’immobilité du téléphone n’est pas l’immobilité de la personne. Un poste de vidéosurveillance exige une politique adaptée.',
  verticality: 'L’orientation du téléphone n’est pas la position corporelle de l’agent.',
  background: 'Téléphone verrouillé ou application en arrière-plan : détection non garantie.',
  battery: 'La surveillance des capteurs consomme de l’énergie. Aucune autonomie n’est garantie sans essai physique.',
};
