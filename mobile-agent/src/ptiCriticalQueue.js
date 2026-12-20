const KEY = 'phoenix_pti_critical_queue_v1';

function readRaw() {
  try {
    return JSON.parse(globalThis.localStorage?.getItem(KEY) || '[]');
  } catch {
    return [];
  }
}

function writeRaw(items) {
  globalThis.localStorage?.setItem(KEY, JSON.stringify(items));
}

export function enqueueCritical(item) {
  const items = readRaw();
  const id = item.id || item.client_event_id;
  if (!id) throw new Error('Identifiant d’événement requis');
  const existing = items.find((row) => row.id === id);
  if (existing) return existing;
  const row = {
    id,
    payload: item.payload || {},
    captured_at: item.captured_at || new Date().toISOString(),
    status: 'enregistre_localement',
    attempts: 0,
    received_by_server: false,
  };
  items.push(row);
  writeRaw(items);
  return row;
}

export function listCriticalQueue() {
  return readRaw();
}

export function markCritical(id, status, extra = {}) {
  const items = readRaw().map((row) => (row.id === id ? { ...row, status, ...extra } : row));
  writeRaw(items);
  return items.find((row) => row.id === id);
}

export function pendingCritical() {
  return readRaw().filter((row) => row.received_by_server !== true && row.status !== 'refuse');
}
