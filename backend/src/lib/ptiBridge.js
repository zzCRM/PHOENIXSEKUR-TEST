/**
 * Pont lot 6 conservé. Le moteur lot 7 est ptiService / ptiEngine.
 * Aucune chaîne de secours réelle, aucun appel, aucune certification.
 */

export const PTI_BRIDGE = {
  lot: 7,
  operational: false,
  local_engine: true,
  channels: ['worker', 'notifications', 'astreintes', 'escalades', 'audit', 'supervision'],
};

export function describePtiBridge() {
  return {
    ...PTI_BRIDGE,
    fall_alerts_enabled: false,
    immobility_alerts_enabled: false,
    sos_enabled: false,
    emergency_calls_enabled: false,
    certified: false,
    notice: 'Moteur local de développement uniquement. Aucune activation PTI réelle. Aucune chaîne de secours.',
  };
}

export async function publishPtiTechnicalEvent() {
  const error = new Error('La chaîne de secours réelle n’est pas activée.');
  error.code = 'pti_non_active';
  error.status = 403;
  throw error;
}
