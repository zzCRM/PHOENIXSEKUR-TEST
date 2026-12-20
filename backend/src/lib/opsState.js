export class OpsError extends Error {
  constructor(code, message, status = 400) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

export const HANDOVER_STATES = [
  'brouillon',
  'en_attente_transmission',
  'transmise',
  'en_attente_validation',
  'validee',
  'contestee',
  'incomplete',
  'annulee',
];

export const HANDOVER_TRANSITIONS = {
  brouillon: ['en_attente_transmission', 'annulee'],
  en_attente_transmission: ['transmise', 'incomplete', 'annulee'],
  transmise: ['en_attente_validation', 'contestee', 'annulee'],
  en_attente_validation: ['validee', 'contestee', 'incomplete', 'annulee'],
  validee: [],
  contestee: ['en_attente_validation', 'annulee'],
  incomplete: ['en_attente_transmission', 'annulee'],
  annulee: [],
};

export const INTERVENTION_TRANSITIONS = {
  demandee: ['affectee', 'annulee', 'refusee'],
  affectee: ['acceptee', 'refusee', 'affectee', 'annulee'],
  acceptee: ['en_deplacement', 'annulee'],
  en_deplacement: ['sur_site', 'annulee'],
  sur_site: ['en_cours', 'annulee'],
  en_cours: ['terminee', 'annulee'],
  terminee: ['cloturee'],
  cloturee: [],
  annulee: [],
  refusee: ['affectee', 'annulee'],
};

export function assertTransition(map, from, to) {
  const allowed = map[from] || [];
  if (!allowed.includes(to)) {
    throw new OpsError('transition_interdite', `Transition ${from} → ${to} interdite.`, 409);
  }
}

export function scoreQuality(criteria, answers) {
  let weighted = 0;
  let max = 0;
  let criticalFail = false;
  for (const criterion of criteria || []) {
    const answer = (answers || []).find((row) => row.criterionId === criterion.id || row.criterion_id === criterion.id);
    if (!answer) continue;
    if (answer.notApplicable || answer.not_applicable) continue;
    const coefficient = Number(criterion.coefficient || 1);
    const maxScore = Number(criterion.maxScore || criterion.max_score || 1);
    const raw = answer.value;
    let score = 0;
    if (typeof raw === 'number') score = raw;
    else if (raw && typeof raw === 'object' && raw.score != null) score = Number(raw.score);
    else if (raw === true || raw === 'oui' || raw?.yes === true) score = maxScore;
    else if (raw === false || raw === 'non' || raw?.yes === false) score = 0;
    weighted += coefficient * score;
    max += coefficient * maxScore;
    const failing = score < maxScore || raw === false || raw === 'non' || raw?.yes === false;
    if (criterion.critical && failing) criticalFail = true;
  }
  return {
    score: max > 0 ? Number((weighted / max).toFixed(4)) : null,
    criticalFail,
    applicableWeight: max,
  };
}
