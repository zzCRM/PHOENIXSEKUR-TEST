const TOKEN_KEY = 'phoenix_access_token';

function getToken() {
  return localStorage.getItem(TOKEN_KEY) || localStorage.getItem('base44_access_token');
}

async function ptiFetch(path, { method = 'GET', body } = {}) {
  const token = getToken();
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`/api/pti${path}`, {
    method,
    headers,
    credentials: 'include',
    body: method === 'GET' ? undefined : JSON.stringify(body || {}),
  });
  const type = res.headers.get('content-type') || '';
  if (type.includes('pdf')) {
    if (!res.ok) throw new Error('Export refusé');
    return res.blob();
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || 'PTI refusé');
    err.status = res.status;
    err.code = data.code;
    throw err;
  }
  return data;
}

export const ptiApi = {
  overview: () => ptiFetch('/overview'),
  alerts: (tests = false) => ptiFetch(`/alerts${tests ? '?tests=1' : ''}`),
  detail: (id) => ptiFetch(`/alerts/${id}/detail`),
  act: (id, body) => ptiFetch(`/alerts/${id}`, { method: 'POST', body }),
  report: (id) => ptiFetch(`/alerts/${id}/report`),
  health: () => ptiFetch('/health'),
  inventory: () => ptiFetch('/inventory'),
  startTest: () => ptiFetch('/test-sessions', { method: 'POST', body: {} }),
};
