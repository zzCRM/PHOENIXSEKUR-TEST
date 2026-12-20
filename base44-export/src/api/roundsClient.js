const TOKEN_KEY = 'phoenix_access_token';

function getToken() {
  return localStorage.getItem(TOKEN_KEY) || localStorage.getItem('base44_access_token');
}

async function roundsFetch(path, { method = 'GET', body } = {}) {
  const token = getToken();
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`/api/rounds${path}`, {
    method,
    headers,
    credentials: 'include',
    body: method === 'GET' ? undefined : JSON.stringify(body || {}),
  });
  const type = res.headers.get('content-type') || '';
  if (type.includes('sheet')) {
    if (!res.ok) throw new Error('Export refusé');
    return res.blob();
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || 'Ronde refusée');
    err.status = res.status;
    err.code = data.code;
    throw err;
  }
  return data;
}

export function roundKey(scope) {
  const storageKey = `round:${scope}`;
  const existing = sessionStorage.getItem(storageKey);
  if (existing) return existing;
  const created = crypto.randomUUID();
  sessionStorage.setItem(storageKey, created);
  return created;
}

export const roundsApi = {
  templates() {
    return roundsFetch('/templates');
  },
  schedules() {
    return roundsFetch('/schedules');
  },
  createTemplate(body) {
    return roundsFetch('/templates', { method: 'POST', body });
  },
  runs(query = '') {
    return roundsFetch(`/runs${query}`);
  },
  start(body) {
    return roundsFetch('/runs/start', { method: 'POST', body });
  },
  scan(id, body) {
    return roundsFetch(`/runs/${id}/scan`, { method: 'POST', body });
  },
  anomaly(id, body) {
    return roundsFetch(`/runs/${id}/anomaly`, { method: 'POST', body });
  },
  finish(id, body) {
    return roundsFetch(`/runs/${id}/finish`, { method: 'POST', body });
  },
  abandon(id, body) {
    return roundsFetch(`/runs/${id}/abandon`, { method: 'POST', body });
  },
  exportXlsx() {
    return roundsFetch('/export.xlsx');
  },
};
