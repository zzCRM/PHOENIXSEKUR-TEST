export const PTI_STATUSES = [
  'detectee_localement',
  'pre_alerte',
  'annulee_avant_transmission',
  'attente_transmission',
  'recue_serveur',
  'ouverte',
  'notifiee',
  'acquittee',
  'en_cours',
  'escaladee',
  'intervention',
  'mise_en_securite',
  'cloturee',
  'fausse_alerte',
];

export const TERMINAL_STATUSES = new Set(['cloturee', 'fausse_alerte', 'annulee_avant_transmission']);

export const OPEN_ALERT_STATUSES = [
  'recue_serveur',
  'ouverte',
  'notifiee',
  'acquittee',
  'en_cours',
  'escaladee',
  'intervention',
  'mise_en_securite',
];

export const TRANSITIONS = {
  detectee_localement: ['pre_alerte', 'attente_transmission', 'annulee_avant_transmission'],
  pre_alerte: ['attente_transmission', 'annulee_avant_transmission'],
  attente_transmission: ['recue_serveur'],
  recue_serveur: ['ouverte'],
  ouverte: ['notifiee', 'acquittee', 'en_cours', 'escaladee'],
  notifiee: ['acquittee', 'en_cours', 'escaladee'],
  acquittee: ['en_cours', 'escaladee', 'intervention'],
  en_cours: ['escaladee', 'intervention', 'mise_en_securite'],
  escaladee: ['acquittee', 'en_cours', 'intervention'],
  intervention: ['mise_en_securite', 'escaladee'],
  mise_en_securite: ['cloturee', 'fausse_alerte'],
  cloturee: [],
  fausse_alerte: [],
  annulee_avant_transmission: [],
};

export function canTransition(from, to) {
  return (TRANSITIONS[from] || []).includes(to);
}

export const PROTECTION_STATUSES = [
  'activation_demandee',
  'protection_active',
  'protection_degradee',
  'protection_indisponible',
  'arret_autorise',
  'fin_protection',
];

export const DISTRESS_TYPES = new Set(['sos', 'chute', 'immobilite', 'perte_verticalite', 'controle_periodique']);
export const TECHNICAL_TYPES = new Set([
  'batterie_faible',
  'batterie_critique',
  'perte_communication',
  'permissions_revoquees',
  'capteurs_indisponibles',
  'application_silencieuse',
  'protection_degradee',
  'protection_indisponible',
  'absence_destinataire',
]);
