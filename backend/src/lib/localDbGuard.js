const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '::1']);
const ALLOWED_DBS = new Set([
  'phoenix_lot0',
  'phoenix_lot0_restore',
  'phoenix_lot1',
  'phoenix_lot1_from_lot0',
  'phoenix_lot2',
  'phoenix_lot2_from_lot1',
  'phoenix_lot3',
  'phoenix_lot3_from_lot2',
  'phoenix_lot4',
  'phoenix_lot4_from_lot3',
  'phoenix_lot5',
  'phoenix_lot5_from_lot4',
  'phoenix_lot6',
  'phoenix_lot6_from_lot5',
  'phoenix_lot7',
  'phoenix_lot7_from_lot6',
  'phoenix_lot8',
  'phoenix_lot8_from_lot7',
  'phoenix_lot9',
  'phoenix_lot9_from_lot8',
  'phoenix_ci',
  'phoenix_test',
]);

export function parseDatabaseUrl(url = process.env.DATABASE_URL) {
  if (!url) {
    const error = new Error('DATABASE_URL absent');
    error.code = 'DB_URL_MISSING';
    throw error;
  }
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    const error = new Error('DATABASE_URL illisible');
    error.code = 'DB_URL_INVALID';
    throw error;
  }
  return {
    host: parsed.hostname,
    port: parsed.port || '5432',
    database: decodeURIComponent((parsed.pathname || '').replace(/^\//, '')),
    user: decodeURIComponent(parsed.username || ''),
  };
}

export function assertLocalTestDatabase(url = process.env.DATABASE_URL) {
  const info = parseDatabaseUrl(url);
  const host = String(info.host || '').toLowerCase();
  const database = String(info.database || '');
  if (!LOCAL_HOSTS.has(host)) {
    const error = new Error(`Arrêt : hôte de base non local (${host || 'inconnu'})`);
    error.code = 'DB_NOT_LOCAL';
    throw error;
  }
  if (database === 'phoenixsekur' || /prod/i.test(database)) {
    const error = new Error('Arrêt : nom de base réservé ou ambigu');
    error.code = 'DB_PRODUCTION_NAME';
    throw error;
  }
  if (!ALLOWED_DBS.has(database)) {
    const error = new Error(`Arrêt : base locale non autorisée pour ce lot (${database || 'inconnue'})`);
    error.code = 'DB_NOT_ALLOWED';
    throw error;
  }
  return info;
}
