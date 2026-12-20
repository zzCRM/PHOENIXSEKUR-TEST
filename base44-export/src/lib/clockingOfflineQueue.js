const KEY = 'phoenix_clocking_offline_queue';

export function readOfflineQueue() {
  try {
    return JSON.parse(localStorage.getItem(KEY) || '[]');
  } catch {
    return [];
  }
}

export function enqueueOfflineRequest(entry) {
  const queue = readOfflineQueue();
  if (queue.some((item) => item.client_event_id === entry.client_event_id)) return queue;
  const next = [...queue, { ...entry, status: 'pending', queued_at: new Date().toISOString() }];
  localStorage.setItem(KEY, JSON.stringify(next));
  return next;
}

export function markOfflineSynced(clientEventId, serverStatus) {
  const next = readOfflineQueue().map((item) => (
    item.client_event_id === clientEventId ? { ...item, status: serverStatus || 'pending' } : item
  ));
  localStorage.setItem(KEY, JSON.stringify(next));
  return next;
}
