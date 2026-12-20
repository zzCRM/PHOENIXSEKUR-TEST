const KEY = 'phoenix_agent_offline_queue_v1';
const MAX_ITEMS = 200;
const MAX_AGE_MS = 24 * 60 * 60 * 1000;

function readRaw() {
  try {
    return JSON.parse(globalThis.localStorage?.getItem(KEY) || '[]');
  } catch {
    return [];
  }
}

function writeRaw(items) {
  globalThis.localStorage?.setItem(KEY, JSON.stringify(items.slice(-MAX_ITEMS)));
}

export function enqueue(item) {
  const items = readRaw();
  const id = item.id || crypto.randomUUID();
  if (items.some((row) => row.id === id)) return items.find((row) => row.id === id);
  const row = {
    id,
    kind: item.kind,
    payload: item.payload || {},
    captured_at: item.captured_at || new Date().toISOString(),
    status: 'enregistre_localement',
    attempts: 0,
    next_attempt_at: Date.now(),
  };
  items.push(row);
  writeRaw(items);
  return row;
}

export function expireStale(now = Date.now()) {
  const items = readRaw().map((row) => {
    const age = now - new Date(row.captured_at).getTime();
    if (age > MAX_AGE_MS && ['enregistre_localement', 'en_attente'].includes(row.status)) {
      return { ...row, status: 'expire', expired_at: new Date(now).toISOString(), reason: 'Événement hors connexion expiré. Non transmis, non confirmé.' };
    }
    return row;
  });
  writeRaw(items);
  return items.filter((row) => row.status === 'expire');
}

export function listQueue() {
  expireStale();
  return readRaw();
}

export function markQueue(id, status, extra = {}) {
  const items = readRaw().map((row) => (row.id === id ? { ...row, status, ...extra } : row));
  writeRaw(items.filter((row) => row.status !== 'confirme' || Date.now() - new Date(row.captured_at).getTime() < 60 * 60 * 1000));
  return items;
}

export function dueItems(now = Date.now()) {
  return listQueue().filter((row) => ['enregistre_localement', 'en_attente'].includes(row.status) && row.next_attempt_at <= now);
}

export function backoff(attempts) {
  return Math.min(60_000, 1000 * (2 ** Math.max(0, attempts)));
}

export const QUEUE_STATES = ['enregistre_localement', 'en_attente', 'confirme', 'refuse', 'conflit', 'expire'];
