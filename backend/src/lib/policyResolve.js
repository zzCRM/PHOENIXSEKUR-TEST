/**
 * Priorité des paramètres : poste, puis site, puis non défini.
 * Le moteur de prise de service n'est pas implémenté dans le lot 1.
 */
const KEYS = [
  'horaires',
  'effectifs',
  'qualifications',
  'consignes',
  'rondes',
  'pointeaux',
  'prise_de_service',
];

export function resolvePostSettings(sitePolicy = {}, postPolicy = {}) {
  const resolved = {};
  const source = {};
  for (const key of KEYS) {
    if (postPolicy[key] !== undefined && postPolicy[key] !== null) {
      resolved[key] = postPolicy[key];
      source[key] = 'post';
    } else if (sitePolicy[key] !== undefined && sitePolicy[key] !== null) {
      resolved[key] = sitePolicy[key];
      source[key] = 'site';
    } else {
      resolved[key] = null;
      source[key] = 'unset';
    }
  }
  return { resolved, source };
}
