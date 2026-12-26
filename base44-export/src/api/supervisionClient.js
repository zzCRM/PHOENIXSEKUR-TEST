const TOKEN_KEY = 'phoenix_access_token';

function getToken() {
  return localStorage.getItem(TOKEN_KEY) || localStorage.getItem('base44_access_token');
}

async function supervisionFetch(path, { method = 'GET', body } = {}) {
  const token = getToken();
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`/api/supervision${path}`, {
    method,
    headers,
    credentials: 'include',
    body: method === 'GET' ? undefined : JSON.stringify(body || {}),
  });
  const type = res.headers.get('content-type') || '';
  if (type.includes('sheet') || type.includes('pdf')) {
    if (!res.ok) throw new Error('Export refusé');
    return res.blob();
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || 'Supervision refusée');
    err.status = res.status;
    err.code = data.code;
    throw err;
  }
  return data;
}

export const supervisionApi = {
  overview: (query = '') => supervisionFetch(`/overview${query}`),
  map: (query = '') => supervisionFetch(`/map${query}`),
  rounds: (query = '') => supervisionFetch(`/rounds${query}`),
  alerts: (query = '') => supervisionFetch(`/alerts${query}`),
  alert: (id) => supervisionFetch(`/alerts/${id}`),
  ack: (id, body) => supervisionFetch(`/alerts/${id}/ack`, { method: 'POST', body }),
  assign: (id, body) => supervisionFetch(`/alerts/${id}/assign`, { method: 'POST', body }),
  comment: (id, body) => supervisionFetch(`/alerts/${id}/comment`, { method: 'POST', body }),
  progress: (id, body) => supervisionFetch(`/alerts/${id}/progress`, { method: 'POST', body }),
  escalate: (id, body) => supervisionFetch(`/alerts/${id}/escalate`, { method: 'POST', body }),
  resolve: (id, body) => supervisionFetch(`/alerts/${id}/resolve`, { method: 'POST', body }),
  close: (id, body) => supervisionFetch(`/alerts/${id}/close`, { method: 'POST', body }),
  cancel: (id, body) => supervisionFetch(`/alerts/${id}/cancel`, { method: 'POST', body }),
  worker: () => supervisionFetch('/worker'),
  report: (kind, format = 'xlsx') => supervisionFetch(`/reports/${kind}?format=${format}`),
};
