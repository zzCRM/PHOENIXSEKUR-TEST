/**
 * Interfaces techniques préparées pour le lot 7.
 * Aucune chaîne de secours, aucun appel, aucune activation PTI.
 */

export const PTI_BRIDGE = {
  lot: 7,
  operational: false,
  channels: ['worker', 'notifications', 'astreintes', 'escalades', 'audit', 'supervision'],
};

export function describePtiBridge() {
  return {
    ...PTI_BRIDGE,
    fall_alerts_enabled: false,
    immobility_alerts_enabled: false,
    sos_enabled: false,
    emergency_calls_enabled: false,
    notice: 'Préparation technique uniquement. Le lot 7 exige une autorisation séparée.',
  };
}

export async function publishPtiTechnicalEvent() {
  const error = new Error('Le moteur PTI n’est pas activé.');
  error.code = 'pti_non_active';
  error.status = 403;
  throw error;
}
