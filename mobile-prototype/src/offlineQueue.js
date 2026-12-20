const KEY = 'phoenix_mobile_offline_queue_v1';

export const QUEUE_STATES = {
  local: 'enregistre_localement',
  pending: 'en_attente_transmission',
  confirmed: 'confirme_serveur',
  refused: 'refuse_serveur',
};

function storage() {
  return globalThis.localStorage;
}

export function readQueue() {
  try {
    const parsed = JSON.parse(storage().getItem(KEY) || '[]');
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function write(rows) {
  storage().setItem(KEY, JSON.stringify(rows));
  return rows;
}

export function enqueue(item) {
  const rows = readQueue();
  if (rows.some((row) => row.id === item.id)) return rows;
  return write([...rows, {
    ...item,
    status: QUEUE_STATES.pending,
    captured_at: item.captured_at || new Date().toISOString(),
  }]);
}

export function mark(id, status, extra = {}) {
  return write(readQueue().map((row) => (
    row.id === id ? { ...row, status, received_at: extra.received_at || new Date().toISOString(), error: extra.error || null } : row
  )));
}

export async function flush(send) {
  for (const item of readQueue().filter((row) => row.status === QUEUE_STATES.pending)) {
    try {
      const result = await send(item);
      mark(item.id, QUEUE_STATES.confirmed, { received_at: result?.server_at });
    } catch (error) {
      const retryable = !error?.status || error.status >= 500;
      mark(item.id, retryable ? QUEUE_STATES.pending : QUEUE_STATES.refused, { error: error.message });
      if (retryable) break;
    }
  }
  return readQueue();
}
