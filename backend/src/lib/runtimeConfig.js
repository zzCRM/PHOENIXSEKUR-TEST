const DEV_SECRETS = new Set([
  'dev-secret-change-me',
  'change-me-in-production',
  'change-me-in-production-use-long-random-string',
  'change-me-jwt-secret-min-32-chars',
  'change-me',
]);

export function isProductionRuntime(env = process.env) {
  if (env.NODE_ENV === 'production' || env.PHOENIX_ENV === 'production') return true;
  const markers = [env.DOMAIN, env.APP_URL, env.COOKIE_DOMAIN, env.VITRINE_URL]
    .filter(Boolean)
    .join(' ');
  return /phoenixsekur\.com/i.test(markers);
}

export function jwtSecretProblem(secret, { production }) {
  const value = typeof secret === 'string' ? secret.trim() : '';
  if (!value) return 'JWT_SECRET absent';
  if (production && DEV_SECRETS.has(value)) return 'JWT_SECRET de développement refusé';
  if (production && value.length < 32) return 'JWT_SECRET trop court pour la production';
  if (production && /^(.)\1+$/.test(value)) return 'JWT_SECRET trop faible pour la production';
  return null;
}

export function getJwtSecret(env = process.env) {
  const production = isProductionRuntime(env);
  const secret = env.JWT_SECRET || (production ? '' : 'dev-secret-change-me');
  const problem = jwtSecretProblem(secret, { production });
  if (problem) {
    const error = new Error(problem);
    error.code = 'JWT_SECRET_INVALID';
    throw error;
  }
  return secret;
}

export function assertRuntimeConfig(env = process.env) {
  getJwtSecret(env);
  return {
    production: isProductionRuntime(env),
    jwtConfigured: true,
  };
}
