const KEY = 'phoenix_journal_offline_queue_v1';

export const QUEUE_STATES = {
  local: 'enregistre_localement',
  pending: 'en_attente_transmission',
  confirmed: 'confirme_serveur',
  refused: 'refuse_serveur',
};

function read() {
  try {
    const parsed = JSON.parse(localStorage.getItem(KEY) || '[]');
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function write(rows) {
  localStorage.setItem(KEY, JSON.stringify(rows));
  return rows;
}

export function readJournalQueue() {
  return read();
}

export function enqueueJournalItem(entry) {
  const rows = read();
  if (rows.some((item) => item.client_event_id === entry.client_event_id)) return rows;
  return write([...rows, {
    ...entry,
    status: QUEUE_STATES.pending,
    captured_at: entry.captured_at || new Date().toISOString(),
    queued_at: new Date().toISOString(),
  }]);
}

export function markJournalItem(clientEventId, status, extra = {}) {
  return write(read().map((item) => (
    item.client_event_id === clientEventId
      ? { ...item, status, received_at: extra.received_at || new Date().toISOString(), error: extra.error || null }
      : item
  )));
}

export async function flushJournalQueue(send) {
  const rows = read();
  for (const item of rows.filter((row) => row.status === QUEUE_STATES.pending || row.status === QUEUE_STATES.local)) {
    try {
      const result = await send(item);
      markJournalItem(item.client_event_id, QUEUE_STATES.confirmed, { received_at: result?.server_at || new Date().toISOString() });
    } catch (error) {
      const retryable = !error?.status || error.status >= 500 || error.status === 401 || error.status === 408;
      markJournalItem(item.client_event_id, retryable ? QUEUE_STATES.pending : QUEUE_STATES.refused, { error: error.message });
      if (retryable) break;
    }
  }
  return read();
}
