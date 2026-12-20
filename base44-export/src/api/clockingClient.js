const TOKEN_KEY = 'phoenix_access_token';

function getToken() {
  return localStorage.getItem(TOKEN_KEY) || localStorage.getItem('base44_access_token');
}

async function clockingFetch(path, { method = 'POST', body } = {}) {
  const token = getToken();
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`/api/clocking${path}`, {
    method,
    headers,
    credentials: 'include',
    body: method === 'GET' ? undefined : JSON.stringify(body || {}),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || 'Pointage refusé');
    err.status = res.status;
    err.code = data.code;
    err.data = data;
    throw err;
  }
  return data;
}

export function clockingKey(scope) {
  const storageKey = `clocking:${scope}`;
  const existing = sessionStorage.getItem(storageKey);
  if (existing) return existing;
  const created = crypto.randomUUID();
  sessionStorage.setItem(storageKey, created);
  return created;
}

export function clearClockingKey(scope) {
  sessionStorage.removeItem(`clocking:${scope}`);
}

export const clockingApi = {
  current() {
    return clockingFetch('/current', { method: 'GET' });
  },
  challenge(body) {
    return clockingFetch('/challenge', { body });
  },
  start(body) {
    return clockingFetch('/start', { body });
  },
  extend(id, body) {
    return clockingFetch(`/${id}/extend`, { body });
  },
  cancel(id, body) {
    return clockingFetch(`/${id}/cancel`, { body });
  },
  position(id, body) {
    return clockingFetch(`/${id}/positions`, { body });
  },
  lastPosition(id) {
    return clockingFetch(`/${id}/positions/last`, { method: 'GET' });
  },
  savePolicy(siteId, body) {
    return clockingFetch(`/sites/${siteId}/policy`, { body });
  },
  saveGeofence(siteId, body) {
    return clockingFetch(`/sites/${siteId}/geofence`, { body });
  },
  issueQr(siteId, body) {
    return clockingFetch(`/sites/${siteId}/qr`, { body });
  },
  revokeQr(id) {
    return clockingFetch(`/qr/${id}/revoke`, { body: {} });
  },
  deactivateQr(id) {
    return clockingFetch(`/qr/${id}/deactivate`, { body: {} });
  },
  posts() {
    return clockingFetch('/posts', { method: 'GET' });
  },
  savePostPolicy(postId, body) {
    return clockingFetch(`/posts/${postId}/policy`, { body });
  },
  pauseStart(id, body) {
    return clockingFetch(`/${id}/pause/start`, { body });
  },
  pauseEnd(id, body) {
    return clockingFetch(`/${id}/pause/end`, { body });
  },
  end(id, body) {
    return clockingFetch(`/${id}/end`, { body });
  },
  derogation(id, body) {
    return clockingFetch(`/${id}/derogation`, { body });
  },
  correction(id, body) {
    return clockingFetch(`/${id}/correction`, { body });
  },
};
